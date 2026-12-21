(() => {
  const ENDPOINT = "/.netlify/functions/lead";
  const SUCCESS_URL = "/merci.html";
  // Seules les pages de confirmation du site sont acceptées comme destination (la réponse du serveur est la source).
  const SUCCESS_PATTERN = /^\/merci(?:-rappel)?\.html(?:\?s=[0-9]{2,8})?$/;
  const REQUEST_TIMEOUT_MS = 15000;
  // Photos facultatives d'un devis : réduites dans le navigateur avant l'envoi.
  const MAX_PHOTOS = 5;
  const PHOTO_MAX_CHARS = 900000;
  const PHOTO_SIZES = [[1600, 0.75], [1280, 0.65], [960, 0.6]];
  const PHOTO_TIMEOUT_MS = 60000; // un envoi de photos peut être long sur un réseau mobile
  const PHOTOS_LOST_KEY = "styledeco-photos-perdues";
  const HELD_KEY = "styledeco-demande-retenue"; // lu par audience.js : une demande retenue en quarantaine n'est pas comptée comme envoyée
  const HELD_DURATION_MS = 10 * 60 * 1000;
  const PHONE_TEXT = "06 50 75 62 42";
  const PHONE_HREF = "tel:+33650756242";
  const ERROR_MESSAGE =
    "Votre demande n’a pas pu être envoyée. Réessayez dans quelques minutes ou appelez le 06 50 75 62 42.";

  // Protection anti-robot (Cloudflare Turnstile, version gratuite) : chargée seulement quand le visiteur commence à remplir un formulaire,
  // invisible sauf si une vérification est nécessaire. La vérification qui compte se fait côté serveur (voir netlify/lib/lead-turnstile.mjs).
  const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  const TURNSTILE_PROD_SITEKEY = "0x4AAAAAAGc6CWdmCuIQQw8Y"; // clé publique du widget de production
  const TURNSTILE_TEST_SITEKEY = "1x00000000000000000000AA"; // clé de test publiée par Cloudflare : réussit toujours (aperçus Netlify)
  const TURNSTILE_ACTION = "formulaire-site";
  const TURNSTILE_WAIT_MS = 8000;
  const ROBOT_MESSAGE =
    "Nous n’avons pas pu vérifier votre demande automatiquement. Appelez le 06 50 75 62 42 ou écrivez à style.deco66@gmail.com.";
  const GEO_MESSAGE =
    "Les demandes en ligne sont réservées à la France et à l’Espagne. Appelez le 06 50 75 62 42 ou écrivez à style.deco66@gmail.com.";
  const EMAIL_MESSAGE = "Indiquez un e-mail valide, sans accent ni espace, par exemple nom@exemple.fr. Vérifiez aussi les points.";
  const REJECTED = { invalid_email: EMAIL_MESSAGE, robot_check_missing: ROBOT_MESSAGE, robot_check_failed: ROBOT_MESSAGE, geo_blocked: GEO_MESSAGE };

  const turnstileSiteKey = (hostname) => {
    if (/^deploy-preview-\d+--[a-z0-9-]+\.netlify\.app$/.test(hostname)) return TURNSTILE_TEST_SITEKEY;
    if (hostname === "styleetdeco.fr" || hostname === "www.styleetdeco.fr") return TURNSTILE_PROD_SITEKEY;
    return "";
  };

  let turnstileLoading = null;
  const loadTurnstile = () => {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!turnstileLoading) {
      turnstileLoading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = TURNSTILE_SCRIPT;
        script.async = true;
        script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
        script.onerror = () => reject(new Error("turnstile"));
        document.head.append(script);
      }).catch((error) => { turnstileLoading = null; throw error; });
    }
    return turnstileLoading;
  };

  // Garde d'un formulaire : token() rend le jeton courant (ou "" si le service est inaccessible : le serveur décide), refresh() en obtient un
  // nouveau (un jeton ne sert qu'une fois). Sans clé de site (production tant que le widget n'est pas créé, ou autre domaine) : inactif.
  const createGuard = (form) => {
    const key = typeof window !== "undefined" && window.location && window.location.hostname ? turnstileSiteKey(window.location.hostname) : "";
    if (!key) return { active: false, token: async () => "", refresh: async () => "", reset: () => {} };
    let widgetId = null;
    let lastToken = "";
    let starting = null;
    let loadFailed = false;
    const waiters = [];
    const settle = (value) => { lastToken = value; waiters.splice(0).forEach((resolve) => resolve(value)); };
    const start = () => {
      if (!starting) {
        starting = loadTurnstile().then((api) => {
          const slot = document.createElement("div");
          slot.className = "turnstile-slot";
          const submit = form.querySelector('[type="submit"]');
          if (submit && submit.parentNode) submit.parentNode.insertBefore(slot, submit); else form.append(slot);
          widgetId = api.render(slot, {
            sitekey: key,
            // Action déclarée à Cloudflare, vérifiée par le serveur. Une seule valeur pour tous les formulaires : le visiteur peut passer du
            // mode rappel au mode devis après l'affichage du contrôle, l'action ne doit donc pas dépendre du mode.
            action: TURNSTILE_ACTION,
            "response-field": false, // La valeur est déjà transmise explicitement par token().
            appearance: "interaction-only",
            language: "fr",
            callback: (value) => settle(value),
            "expired-callback": () => { lastToken = ""; },
            "error-callback": () => settle(""),
          });
        }).catch(() => { starting = null; loadFailed = true; settle(""); });
      }
      return starting;
    };
    form.addEventListener("focusin", start, { once: true });
    const wait = (ms) => new Promise((resolve) => {
      waiters.push(resolve);
      setTimeout(() => resolve(""), ms);
    });
    return {
      active: true,
      token: async () => {
        if (lastToken) return lastToken;
        // Un seul budget d'attente (TURNSTILE_WAIT_MS) pour le chargement du script ET la réponse du contrôle : un script qui n'aboutit
        // ni en succès ni en erreur (connexion mobile bloquée) ne doit jamais laisser le bouton d'envoi bloqué. La saisie reste intacte.
        let timer;
        const expired = new Promise((resolve) => { timer = setTimeout(() => resolve(""), TURNSTILE_WAIT_MS); });
        try {
          if (!loadFailed) {
            const loaded = await Promise.race([start().then(() => true), expired.then(() => false)]);
            if (!loaded) return ""; // le script n'a pas répondu à temps : le serveur décide (comme pour une erreur de chargement)
          }
          if (loadFailed) return ""; // service inaccessible : on n'attend pas, le serveur décide
          return lastToken || (await Promise.race([new Promise((resolve) => waiters.push(resolve)), expired]));
        } finally {
          clearTimeout(timer);
        }
      },
      reset: () => {
        lastToken = "";
        if (widgetId !== null && window.turnstile) { try { window.turnstile.reset(widgetId); } catch (error) { /* widget déjà retiré */ } }
      },
      refresh: async function () { this.reset(); return wait(TURNSTILE_WAIT_MS); },
    };
  };

  const newSubmissionId = () => {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  };

  const readFields = (form) => {
    const fields = {};
    for (const [name, value] of new FormData(form)) {
      if (typeof value === "string" && !(name in fields)) fields[name] = value;
    }
    return fields;
  };

  // Le succès n'est reconnu que si la function confirme explicitement l'envoi ; elle indique aussi la page de confirmation
  // (devis ou rappel) selon le résultat qu'elle a validé.
  const deliver = async (fetchImpl, payload, timeoutMs = REQUEST_TIMEOUT_MS) => {
    try {
      const response = await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
        credentials: "same-origin",
        referrerPolicy: "origin", // pas de paramètres de navigation dans le référent du POST JSON
        signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
      });
      if (!response.ok) {
        let code = "";
        try { code = String((await response.json()).error || ""); } catch (error) { /* corps absent */ }
        return Object.prototype.hasOwnProperty.call(REJECTED, code) ? { rejected: code } : null;
      }
      const result = await response.json();
      if (!result || result.ok !== true) return null;
      return {
        kind: result.kind,
        next: typeof result.next === "string" && SUCCESS_PATTERN.test(result.next) ? result.next : SUCCESS_URL,
        photosLost: Number(result.photosLost) || 0,
        held: result.held === true || result.replay === true,
      };
    } catch (error) {
      return null;
    }
  };

  // Le numéro écrit dans un message se touche pour appeler. Il reprend le lien du pied de page, donc aussi le numéro
  // de suivi des annonces quand la mesure Google Ads l'a remplacé.
  const linkPhone = (status) => {
    const doc = status.ownerDocument;
    const parts = doc ? status.textContent.split(PHONE_TEXT) : [];
    if (parts.length !== 2) return;
    const footer = doc.querySelector('.pied a[href^="tel:"]');
    const link = doc.createElement("a");
    link.className = "lien";
    link.href = footer ? footer.getAttribute("href") : PHONE_HREF;
    link.textContent = footer ? footer.textContent.trim() : PHONE_TEXT;
    status.replaceChildren(parts[0], link, parts[1]);
  };

  const setStatus = (status, message) => {
    if (!status) return;
    status.textContent = message;
    status.hidden = !message;
    linkPhone(status);
  };

  const readAsDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const loadImage = (source) =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = source;
    });

  // Redimensionne et réencode en JPEG : l'envoi reste léger et les données de localisation de la photo sont retirées.
  const preparePhoto = async (file) => {
    const image = await loadImage(await readAsDataUrl(file));
    for (const [edge, quality] of PHOTO_SIZES) {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff"; // une image transparente ne devient pas noire en JPEG
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", quality);
      if (url.startsWith("data:image/jpeg;base64,") && url.length <= PHOTO_MAX_CHARS) return url;
    }
    throw new Error("photo_trop_lourde");
  };

  const PLUS_ICON =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

  const bindPhotos = (form) => {
    const zone = form.querySelector("[data-photos]");
    if (!zone) return null;
    const open = zone.querySelector(".photos__ouvrir");
    const panel = zone.querySelector(".photos__panneau");
    const input = zone.querySelector('input[type="file"]');
    const list = zone.querySelector(".photos__liste");
    const state = zone.querySelector(".photos__etat");
    const photos = [];
    let pending = Promise.resolve();
    let counter = 0;

    // Toujours cinq cases : une photo choisie, ou un « + » qui ouvre le choix des photos.
    const render = () => {
      list.textContent = "";
      for (let index = 0; index < MAX_PHOTOS; index += 1) {
        const item = document.createElement("li");
        const photo = photos[index];
        const button = document.createElement("button");
        button.type = "button";
        if (photo) {
          const image = document.createElement("img");
          image.src = photo.url;
          image.alt = `Photo ${index + 1}`;
          button.className = "photos__retirer";
          button.setAttribute("aria-label", `Retirer la photo ${index + 1}`);
          button.innerHTML = '<svg width="13" height="13" aria-hidden="true"><use href="#i-x"/></svg>';
          button.addEventListener("click", () => {
            photos.splice(photos.indexOf(photo), 1);
            state.textContent = "";
            render();
          });
          item.append(image, button);
        } else {
          button.className = "photos__case";
          button.setAttribute("aria-label", `Ajouter la photo ${index + 1}`);
          button.innerHTML = PLUS_ICON;
          button.addEventListener("click", () => input.click());
          item.append(button);
        }
        list.append(item);
      }
    };

    // Le texte ouvre les cases et les referme tant qu'aucune photo n'est choisie.
    open.addEventListener("click", () => {
      if (!panel.hidden && photos.length) return;
      panel.hidden = !panel.hidden;
      open.setAttribute("aria-expanded", String(!panel.hidden));
    });

    input.addEventListener("change", () => {
      const files = Array.from(input.files || []);
      input.value = ""; // permet de rechoisir une photo retirée
      if (!files.length) return;
      pending = pending.then(async () => {
        const room = MAX_PHOTOS - photos.length;
        let failed = 0;
        state.textContent = "Préparation des photos…";
        for (const file of files.slice(0, room)) {
          try {
            const url = await preparePhoto(file);
            counter += 1;
            photos.push({ id: counter, url });
            render();
          } catch (error) {
            failed += 1;
          }
        }
        const messages = [];
        if (failed) messages.push(failed > 1 ? `${failed} photos n’ont pas pu être ajoutées.` : "Une photo n’a pas pu être ajoutée.");
        if (files.length > room) messages.push(`${MAX_PHOTOS} photos au maximum.`);
        state.textContent = messages.join(" ");
      });
    });
    render();
    zone.hidden = false;

    return {
      async collect() {
        await pending;
        return photos.map((photo) => ({ id: photo.id, data: photo.url.slice(photo.url.indexOf(",") + 1) }));
      },
    };
  };

  // Seul le code d’un trajet direct et interne vers le devis est retenu.
  // Aucun stockage, aucune URL ni paramètre transmis avec le formulaire.
  const sourceDevis = () => {
    try {
      if (window.location.pathname !== "/" || window.location.hash !== "#demande-devis" || !document.referrer) return "";
      const ref = new URL(document.referrer);
      if (ref.origin !== window.location.origin) return "";
      switch (ref.pathname) {
        case "/revetements-de-sol/": return "lead_sols_accueil";
        case "/conseils/calcul-surface-peinture/": return "lead_calcul_surface_accueil";
        case "/conseils/":
        case "/conseils/peinture-arrachee-autocollant-mur/":
        case "/conseils/placo-neuf-avant-peinture/":
        case "/conseils/preparer-mur-apres-detapissage/":
        case "/conseils/traces-plafond-peinture/": return "lead_conseils_accueil";
      }
    } catch (error) { /* navigation sans référent exploitable */ }
    return "";
  };

  const bindLeadForm = (form, deps = {}) => {
    const fetchImpl = deps.fetchImpl || ((...args) => window.fetch(...args));
    const redirect = deps.redirect || ((url) => window.location.assign(url));
    const readForm = deps.formData ? (target) => Object.fromEntries(deps.formData(target)) : readFields;
    const pushEvent = (payload) => {
      const layer = deps.dataLayer || (window.dataLayer = window.dataLayer || []);
      layer.push(payload);
    };
    const photos = deps.photos || bindPhotos(form);
    const markPhotosLost = deps.markPhotosLost || ((count, total) => {
      try {
        window.sessionStorage.setItem(PHOTOS_LOST_KEY, count + "-" + total);
        return true;
      } catch (error) { return false; }
    });
    const guard = deps.guard || createGuard(form);
    let sending = false;
    // L’empreinte reste dans cette fermeture, jamais dans le DOM ou un stockage persistant.
    const accueil = sourceDevis();
    let previousFingerprint = null;
    let submissionId = "";
    let received = null;
    const alreadySent = "Votre demande a déjà été reçue. Pour une nouvelle demande, modifiez les informations.";
    const release = () => {
      const button = form.querySelector('[type="submit"]');
      if (button) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
      sending = false;
    };
    // Le cache de page peut restaurer un formulaire encore marqué « envoi en cours ».
    window.addEventListener?.("pageshow", (event) => {
      if (!event.persisted || !received) return;
      release();
      guard.reset();
      if (received.until > Date.now()) setStatus(form.querySelector(".js-form-status"), alreadySent);
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (sending) return;

      const status = form.querySelector(".js-form-status");
      const submit = form.querySelector('[type="submit"]');
      sending = true;
      setStatus(status, "");
      if (submit) {
        submit.disabled = true;
        submit.setAttribute("aria-busy", "true");
      }

      // Conservé entre deux tentatives : Resend dédoublonne si la première a en fait abouti. Si le visiteur a modifié sa saisie
      // (ou changé de mode) depuis la tentative précédente, le contenu n'est plus le même : nouvel identifiant.
      const fields = readForm(form);
      // Certains widgets ajoutent aussi un champ temporaire renouvelé entre les essais.
      delete fields["cf-turnstile-response"];
      if (accueil && fields["form-name"] === "lead_contact") fields["form-name"] = accueil;
      const chosen = photos && fields.lead_priority !== "RAPPEL_30_MIN" ? await photos.collect() : [];
      const fingerprint = JSON.stringify(chosen.length ? { ...fields, photos: chosen.map((photo) => photo.id) } : fields);
      if (received && received.until <= Date.now()) received = null;
      if (received && received.fingerprint === fingerprint) {
        setStatus(status, alreadySent);
        release();
        return;
      }
      if (!submissionId || previousFingerprint !== fingerprint) {
        submissionId = newSubmissionId();
        form.dataset.submissionId = submissionId;
        previousFingerprint = fingerprint;
      }
      // Jeton anti-robot (vide si la protection est inactive ou inaccessible : le serveur décide). Un jeton ne sert qu'une fois.
      const robotToken = await guard.token();
      const request = { ...fields, submission_id: submissionId, ...(robotToken ? { turnstile_token: robotToken } : {}) };
      let delivered = chosen.length
        ? await deliver(fetchImpl, { ...request, photos: chosen.map((photo) => photo.data) }, PHOTO_TIMEOUT_MS)
        : await deliver(fetchImpl, request);
      let photosLost = delivered && !delivered.rejected ? delivered.photosLost : 0;
      // La demande ne doit jamais se perdre à cause d'une photo : nouvel essai sans elles, en le signalant (avec un nouveau jeton).
      if (!delivered && chosen.length) {
        const freshToken = await guard.refresh();
        delivered = await deliver(fetchImpl, { ...request, ...(freshToken ? { turnstile_token: freshToken } : { turnstile_token: undefined }), photos_lost: chosen.length });
        if (delivered && !delivered.rejected) photosLost = chosen.length;
      }

      if (delivered && !delivered.rejected) {
        const priority = fields.lead_priority === "RAPPEL_30_MIN" ? "RAPPEL_30_MIN" : "STANDARD";
        // Demande transmise mais mise en quarantaine par le serveur (vérification indisponible ou suspecte) : le visiteur voit la même
        // confirmation, mais rien n'est compté comme demande commerciale validée (ni événement, ni conversion publicitaire).
        if (!delivered.held) {
          try {
            pushEvent({
              event: priority === "RAPPEL_30_MIN" ? "form_submit_callback" : "form_submit_devis",
              lead_priority: priority
            });
          } catch (error) { /* la mesure reste facultative */ }
        }
        if (!delivered.held && delivered.kind === "callback" && /^\/merci-rappel\.html(?:\?s=[0-9]{2,8})?$/.test(delivered.next)) {
          try { window.StyleDecoAds?.registerCallback(submissionId); } catch (error) { /* mesure facultative */ }
        }
        if (!delivered.held && delivered.kind === "devis" && delivered.next === SUCCESS_URL) {
          try { window.StyleDecoAds?.registerQuote(submissionId); } catch (error) { /* mesure facultative */ }
          try {
            window.StyleDecoChatGPTAds?.registerQuote(submissionId);
          } catch (error) { /* la mesure ne doit jamais bloquer la confirmation */ }
        }
        let next = delivered.next;
        if (photosLost && chosen.length && next === SUCCESS_URL) {
          photosLost = Math.min(chosen.length, Math.max(1, Math.trunc(photosLost)));
          // Stockage désactivé : le fragment transitoire ne contient que deux nombres, jamais une photo.
          if (markPhotosLost(photosLost, chosen.length) === false) next += "#photos=" + photosLost + "-" + chosen.length;
        } else {
          try { window.sessionStorage.removeItem(PHOTOS_LOST_KEY); } catch (error) { /* stockage désactivé */ }
        }
        try {
          if (delivered.held) window.sessionStorage.setItem(HELD_KEY, String(Date.now() + HELD_DURATION_MS));
          else window.sessionStorage.removeItem(HELD_KEY);
        } catch (error) { /* stockage désactivé : la demande part quand même */ }
        // Fenêtre limitée à cette page en mémoire. Aucun contenu n’est écrit dans l’historique.
        received = { fingerprint, until: Date.now() + 10 * 60 * 1000 };
        previousFingerprint = null;
        redirect(next);
        return;
      }

      guard.reset();
      try { window.StyleDecoAudience?.sendFailed(form); } catch (error) { /* ne pas empêcher une nouvelle tentative */ }
      setStatus(status, delivered && delivered.rejected ? REJECTED[delivered.rejected] : ERROR_MESSAGE);
      if (delivered && delivered.rejected === "invalid_email") {
        const email = form.querySelector('[name="email"]');
        if (email) {
          email.setAttribute("aria-invalid", "true");
          if (status && status.id) email.setAttribute("aria-errormessage", status.id);
          email.focus();
        }
      }
      release();
    });
  };

  window.StyleDecoLeadForm = { ERROR_MESSAGE, ROBOT_MESSAGE, GEO_MESSAGE, bindLeadForm, turnstileSiteKey, createGuard, TURNSTILE_WAIT_MS };

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
      document.querySelectorAll(".js-lead-form").forEach((form) => bindLeadForm(form));
    });
  }
})();

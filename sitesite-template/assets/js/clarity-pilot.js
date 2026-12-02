(() => {
  const PROJECT_ID = "zlso4gzvvd";
  const SITE = "https://styleetdeco.fr";
  const PRIVACY_PAGE = "/legal/politique-confidentialite.html";
  const PILOT_PAGES = new Set([
    "/peintre-saint-cyprien/",
    "/facade-saint-cyprien/",
    "/perpignan.html",
    "/realisations/ravalement-facade-immeuble-perpignan/",
  ]);
  const CAMPAIGNS = new Map([
    ["24546614155", "saint-cyprien"],
    ["24540940271", "perpignan"],
  ]);
  const PAGE_HASHES = new Set([
    "", "#assurances", "#contact", "#contact-details", "#demande-devis", "#faq-local",
    "#faq-perpignan", "#haut", "#recit",
  ]);
  const GOOGLE_REFERRERS = new Set([
    "https://google.com", "https://www.google.com", "https://google.fr", "https://www.google.fr",
    "https://googleadservices.com", "https://www.googleadservices.com", "https://ad.doubleclick.net",
    "https://googleads.g.doubleclick.net",
  ]);
  const CHOICE_KEY = "styledeco-clarity-choice-v1";
  const VISIT_KEY = "styledeco-clarity-visit-v1";
  const CHOICE_DURATION = 180 * 24 * 60 * 60 * 1000;
  const VISIT_DURATION = 30 * 60 * 1000;
  // Même liste que _headers sans Clarity, appliquée seulement au document en cours.
  const REVOCATION_POLICY = [
    "script-src 'self' https://www.googletagmanager.com https://www.googleadservices.com https://www.google.com https://www.gstatic.com https://cloud.umami.is https://challenges.cloudflare.com",
    "connect-src 'self' https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://www.google.com https://www.google.fr https://ad.doubleclick.net https://gateway.umami.is https://challenges.cloudflare.com",
  ].join("; ");

  const page = new URL(window.location.href);
  const production = page.origin === SITE;
  const preview = page.protocol === "https:" && /^deploy-preview-\d+--[a-z0-9-]+\.netlify\.app$/.test(page.hostname);
  const pilotPage = PILOT_PAGES.has(page.pathname);
  const onPrivacyPage = page.pathname === PRIVACY_PAGE;
  if (!/^[a-z0-9]{8,20}$/.test(PROJECT_ID) || (!production && !preview) || (!pilotPage && !onPrivacyPage)) return;

  const settings = document.querySelector("[data-clarity-preferences]");
  const main = document.querySelector("main");
  if (!settings || !main || settings.dataset.clarityReady) return;
  settings.dataset.clarityReady = "true";

  const read = (storage, key) => {
    try { return JSON.parse(window[storage].getItem(key)); } catch (_) { return null; }
  };

  const write = (storage, key, value) => {
    try {
      window[storage].setItem(key, JSON.stringify(value));
      return true;
    } catch (_) { return false; }
  };

  const clearVisit = () => {
    try { window.sessionStorage.removeItem(VISIT_KEY); } catch (_) { /* stockage indisponible */ }
  };

  const readChoice = () => {
    const saved = read("localStorage", CHOICE_KEY);
    if (!Number.isFinite(saved?.expires) || saved.expires <= Date.now()) return null;
    return ["granted", "denied"].includes(saved.choice) ? saved.choice : null;
  };

  // Clarity collecte l’adresse et le référent. Seuls les paramètres agrégés et ancres publiques sont permis.
  const queryCampaign = (url) => {
    const params = url.searchParams;
    if ([...params].length !== 2 || params.get("gad_source") !== "1") return null;
    return CAMPAIGNS.get(params.get("gad_campaignid")) ?? null;
  };

  const safePilotUrl = (url) => url?.origin === page.origin && !url.username && !url.password &&
    PILOT_PAGES.has(url.pathname) && PAGE_HASHES.has(url.hash) && (!url.search || Boolean(queryCampaign(url)));

  let referrer;
  try { referrer = new URL(document.referrer); } catch (_) { /* référent vide ou invalide */ }
  const safeReferrer = !document.referrer || safePilotUrl(referrer) || Boolean(
    referrer && GOOGLE_REFERRERS.has(referrer.origin) && referrer.pathname === "/" &&
    !referrer.search && !referrer.hash && !referrer.username && !referrer.password
  );

  let choice = readChoice();
  const visit = read("sessionStorage", VISIT_KEY);
  const navigation = window.performance?.getEntriesByType?.("navigation")?.[0];
  const freshNavigation = !window.opener && (!navigation || navigation.type === "navigate");
  const continuesVisit = !page.search && choice === "granted" && Number.isFinite(visit?.expires) &&
    visit.expires > Date.now() && safePilotUrl(referrer) && referrer.pathname === visit.path &&
    [...CAMPAIGNS.values()].includes(visit.campaign);
  let campaign = freshNavigation && safePilotUrl(page) && safeReferrer ?
    queryCampaign(page) ?? (continuesVisit ? visit.campaign : null) : null;
  if (!campaign || choice !== "granted") clearVisit();
  if (!campaign && !(onPrivacyPage && choice === "granted")) {
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) clearVisit();
    });
    return;
  }

  let tag;
  let collectionBlocked = false;
  let leadTouched = false;
  if (campaign) {
    for (const type of ["input", "change", "submit"]) {
      document.addEventListener(type, (event) => {
        if (event.target?.closest?.(".js-lead-form")) leadTouched = true;
      }, true);
    }
  }

  const signal = (analytics_Storage) => window.clarity("consentv2", {
    analytics_Storage,
    ad_Storage: "denied",
  });

  const startCollection = () => {
    if (!production || !campaign || choice !== "granted" || collectionBlocked || window.clarity ||
        window.gtag || window.google_tag_data?.ics || !safePilotUrl(new URL(window.location.href))) return;
    write("sessionStorage", VISIT_KEY, {
      campaign,
      path: page.pathname,
      expires: Date.now() + VISIT_DURATION,
    });
    window.clarity = (...args) => window.clarity.q.push(args);
    window.clarity.q = [];
    signal("granted");
    window.clarity("set", "campagne", campaign);

    tag = document.createElement("script");
    tag.async = true;
    tag.referrerPolicy = "no-referrer";
    tag.src = "https://www.clarity.ms/tag/" + PROJECT_ID;
    document.head.append(tag);
  };

  const clearClarityStorage = () => {
    if (!production) return;
    try { window.sessionStorage.removeItem("_cltk"); } catch (_) { /* stockage indisponible */ }
    for (const key of ["_clck", "_clsk"]) {
      document.cookie = key + "=; Max-Age=0; Path=/; Secure; SameSite=Lax";
      document.cookie = key + "=; Max-Age=0; Path=/; Domain=styleetdeco.fr; Secure; SameSite=Lax";
    }
  };

  const hasLeadDraft = () => leadTouched || [...document.querySelectorAll(".js-lead-form input, .js-lead-form textarea")].some(
    (field) => field.type !== "hidden" && field.value !== field.defaultValue
  );

  const stopCollection = ({ keepPage = false, revoke = true } = {}) => {
    clearVisit();
    if (!tag) {
      if (revoke) clearClarityStorage();
      return;
    }

    // La politique additionnelle coupe les envois Clarity avant le refus, tout en préservant les autres services.
    collectionBlocked = true;
    const policy = document.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = REVOCATION_POLICY;
    document.head.append(policy);
    tag.remove();
    tag = null;
    if (Array.isArray(window.clarity?.q)) window.clarity.q.length = 0;
    try { signal("denied"); } finally {
      clearClarityStorage();
      if (!keepPage && !hasLeadDraft()) window.location.reload();
    }
  };

  const panel = document.createElement("section");
  panel.id = "clarity-consent";
  panel.className = "clarity-consent";
  panel.setAttribute("aria-labelledby", "clarity-consent-title");
  panel.innerHTML = [
    '<h2 id="clarity-consent-title">Analyse du parcours</h2>',
    '<p>Avec votre accord, Microsoft Clarity reconstitue votre navigation pour nous aider à améliorer le site. Vos saisies et photos sont masquées.</p>',
    '<div class="clarity-consent__actions">',
    '<button type="button" class="btn btn--ligne btn--petit" data-clarity-refuse>Refuser</button>',
    '<button type="button" class="btn btn--ligne btn--petit" data-clarity-accept>Accepter</button>',
    '</div>',
    '<p class="clarity-consent__links"><a href="/legal/politique-confidentialite.html#clarity">Confidentialité</a>',
    '<button type="button" class="ads-consent-settings" data-clarity-close>Fermer</button></p>',
    '<p data-clarity-status role="status" hidden></p>',
  ].join("");
  const accept = panel.querySelector("[data-clarity-accept]");
  const refuse = panel.querySelector("[data-clarity-refuse]");
  const close = panel.querySelector("[data-clarity-close]");
  const status = panel.querySelector("[data-clarity-status]");
  let openedFromSettings = false;

  const refreshControls = () => {
    settings.hidden = !campaign && !(onPrivacyPage && choice === "granted");
    accept.hidden = !campaign || collectionBlocked || choice === "granted";
    refuse.textContent = choice === "granted" ? "Retirer mon accord" : "Refuser";
    close.hidden = !openedFromSettings;
    settings.setAttribute("aria-expanded", String(!panel.hidden));
  };

  const hidePanel = () => {
    const returnFocus = openedFromSettings;
    openedFromSettings = false;
    panel.hidden = true;
    refreshControls();
    if (returnFocus && !settings.hidden) settings.focus();
  };

  const choose = (next) => {
    if (next === "granted" && (!campaign || collectionBlocked)) return;
    if (!write("localStorage", CHOICE_KEY, { choice: next, expires: Date.now() + CHOICE_DURATION })) {
      if (next === "denied") {
        try { window.localStorage.removeItem(CHOICE_KEY); } catch (_) { /* stockage indisponible */ }
        choice = null;
        stopCollection({ keepPage: readChoice() === "granted" });
      }
      status.textContent = "Votre navigateur ne permet pas d’enregistrer ce choix. L’analyse est désactivée.";
      status.hidden = false;
      refreshControls();
      return;
    }
    choice = next;
    hidePanel();
    if (choice === "granted") startCollection();
    else stopCollection();
  };

  panel.hidden = !(campaign && choice === null);
  if (onPrivacyPage) settings.after(panel);
  else main.prepend(panel);
  settings.addEventListener("click", () => {
    openedFromSettings = true;
    panel.hidden = false;
    refreshControls();
    refuse.focus();
  });
  close.addEventListener("click", hidePanel);
  accept.addEventListener("click", () => choose("granted"));
  refuse.addEventListener("click", () => choose("denied"));

  const checkWithdrawal = () => {
    const previous = choice;
    choice = readChoice();
    if (previous === "granted" && choice !== "granted") stopCollection();
    refreshControls();
  };
  window.addEventListener("storage", (event) => {
    if (event.key === CHOICE_KEY || event.key === null) checkWithdrawal();
  });
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    campaign = null;
    stopCollection({ keepPage: true, revoke: false });
    hidePanel();
  });
  window.addEventListener("hashchange", () => {
    if (tag && !safePilotUrl(new URL(window.location.href))) {
      campaign = null;
      stopCollection({ keepPage: true, revoke: false });
      hidePanel();
    }
  });
  refreshControls();
  startCollection();
})();

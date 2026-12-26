// Bulle « Une question ? » : assistant automatique du site. Les réponses viennent de /api/assistant (voir netlify/lib/).
// Rien ne s'affiche si le serveur dit que l'assistant n'est pas disponible (hors de France, coupé, limite atteinte).
(() => {
  const API = "/api/assistant";
  const ETAT = "sd-assistant";
  const VISITEUR = "sd-assistant-visiteur";
  const TELEPHONE = "+33650756242";
  const NUMERO = "06 50 75 62 42";
  const MAX = 1000;
  const ACCUEIL = "Bonjour et bienvenue ! Je suis l'assistant de Style & Déco. Une question sur l'entreprise, ou un projet chez vous ? Dites-moi, je suis là pour vous aider.";
  const SUGGESTIONS = ["Refaire un sol", "Repeindre mon intérieur", "Ravaler une façade", "Papier peint ou décor"];
  // Pour qui veut seulement se renseigner : quelques questions toutes prêtes, affichées sans appel au serveur.
  const ENTREPRISE = "Question sur l'entreprise";
  const REPONSE_ENTREPRISE = "Bien sûr. Que voulez-vous savoir ? Vous pouvez aussi écrire votre question.";
  const QUESTIONS_ENTREPRISE = ["Où intervenez-vous ?", "Êtes-vous assurés ?", "Que disent vos clients ?", "Quels sont vos délais ?", "Comment se passe un devis ?"];
  // Proposé par le serveur après la question du devis : ouvre le formulaire déjà rempli, sans autre échange.
  const PASSER_AU_DEVIS = "Passer au devis";
  const ATTENTE_DEVIS = "sd-assistant-devis";
  const ARRIVEE = "sd-assistant-arrivee"; // la bulle a déjà fait son arrivée pendant cette visite
  // Résumé montré au visiteur, puis recopié dans la demande de devis à sa demande.
  // Le champ « a_preciser » du serveur n'en fait pas partie : il n'est lu que par l'entreprise.
  const PROJET = [["travaux", "Travaux"], ["lieu", "Pièces ou zone"], ["commune", "Commune"], ["surface", "Surface"], ["etat", "État"], ["finition", "Finition ou couleur"], ["echeance", "Échéance"]];

  if (!window.fetch || !document.body.attachShadow) return;

  // Dictée : c'est le navigateur qui transforme la voix en texte. Là où il ne sait pas le faire, pas de micro.
  const Dictee = window.SpeechRecognition || window.webkitSpeechRecognition;
  const ECOUTE = "Voix transcrite par votre navigateur ou son éditeur : nous ne recevons que le texte.";
  const PANNE_MICRO = "La dictée ne fonctionne pas ici. Écrivez votre question.";
  const PANNES_MICRO = {
    "not-allowed": "Le micro n'est pas autorisé. Autorisez-le dans les réglages de votre navigateur, ou écrivez votre question.",
    "service-not-allowed": "La dictée est désactivée sur cet appareil. Activez-la dans les réglages, ou écrivez votre question.",
    "audio-capture": "Aucun micro trouvé. Écrivez votre question.",
    "no-speech": "Je n'ai rien entendu. Touchez le micro pour réessayer.",
  };
  const PAUSE_MICRO = 30000; // sans un mot pendant ce temps, le micro se coupe et le texte reste
  const DUREE_MICRO = 180000;

  const lire = (stockage, cle) => { try { return JSON.parse(window[stockage].getItem(cle)); } catch (_) { return null; } };
  const ecrire = (stockage, cle, valeur) => { try { window[stockage].setItem(cle, JSON.stringify(valeur)); } catch (_) { /* stockage indisponible */ } };
  const etat = Object.assign({ id: null, messages: [], restants: null, fini: false, choix: [], projet: {}, pret: false }, lire("sessionStorage", ETAT) || {});
  const garder = () => ecrire("sessionStorage", ETAT, etat);
  const mesurer = (nom) => window.umami?.track(nom);

  // Numéro aléatoire pour le quota du jour : créé au premier message, jamais à la simple visite, et valable 24 heures.
  let visiteur = null;
  const numeroGarde = () => {
    const garde = lire("localStorage", VISITEUR);
    // Une conversation encore ouverte dans l'onglet garde son numéro : sans lui, le serveur ne la retrouverait pas.
    return typeof garde?.n === "string" && (etat.id || Date.now() - garde.t < 86400000) ? garde.n : null;
  };
  const idVisiteur = () => {
    if (visiteur) return visiteur;
    visiteur = numeroGarde();
    if (!visiteur) {
      visiteur = window.crypto?.randomUUID ? window.crypto.randomUUID() : `v-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      ecrire("localStorage", VISITEUR, { n: visiteur, t: Date.now() });
    }
    return visiteur;
  };
  const oublierNumeroPerime = () => {
    if (!numeroGarde()) { try { window.localStorage.removeItem(VISITEUR); } catch (_) { /* stockage indisponible */ } }
  };

  const etroit = window.matchMedia("(max-width: 720px)");
  const tactile = window.matchMedia("(pointer: coarse)");
  const calme = window.matchMedia("(prefers-reduced-motion: reduce)");
  const appareil = () => (etroit.matches ? "telephone" : tactile.matches ? "tablette" : "ordinateur");

  const STYLE = `
    :host{all:initial}
    *{box-sizing:border-box;margin:0;padding:0;font-family:"Plus Jakarta Sans","Helvetica Neue",Arial,sans-serif}
    [hidden]{display:none!important}
    button,textarea{font:inherit;color:inherit}
    button{cursor:pointer;border:0;background:none}
    a{color:inherit}
    :focus-visible{outline:3px solid #F2611D;outline-offset:2px}
    svg{display:block;flex:none}
    .lanceur{position:fixed;right:calc(24px + env(safe-area-inset-right,0px));bottom:calc(24px + var(--decalage,0px));z-index:39;display:flex;align-items:center;gap:10px;height:54px;padding:0 20px 0 8px;border-radius:999px;background:#0B2341;color:#fff;font-weight:700;font-size:15px;letter-spacing:-.01em;box-shadow:0 0 0 1px rgba(255,255,255,.14),0 18px 36px -14px rgba(11,35,65,.65);transition:transform .25s cubic-bezier(.2,.8,.2,1),opacity .2s,bottom .25s}
    .lanceur:hover{transform:translateY(-2px)}
    .lanceur.est-cache{opacity:0;visibility:hidden;transform:translateY(12px)}
    .lanceur__rond{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:#C9480E}
    .voile{position:fixed;inset:0;z-index:59;background:rgba(7,26,49,.45)}
    .panneau{position:fixed;z-index:60;right:calc(24px + env(safe-area-inset-right,0px));bottom:calc(24px + env(safe-area-inset-bottom,0px));width:384px;height:min(620px,calc(100vh - 48px));height:min(620px,calc(100dvh - 48px));display:flex;flex-direction:column;overflow:hidden;background:#fff;color:#0B1A2E;border-radius:20px;box-shadow:0 0 0 1px #DCE3EC,0 30px 70px -20px rgba(11,35,65,.5);animation:entrer .28s cubic-bezier(.2,.8,.2,1)}
    @keyframes entrer{from{opacity:0;transform:translateY(16px) scale(.98)}to{opacity:1;transform:none}}
    .tete{display:flex;align-items:center;gap:12px;padding:16px 16px 14px 18px;background:#0B2341;color:#fff;border-bottom:3px solid #F2611D}
    .logo{flex:none;display:flex;align-items:center;justify-content:center;width:42px;height:42px;overflow:hidden;border-radius:50%;background:#fff}
    .logo img{flex:none;display:block;width:60px;height:auto}
    .tete__texte{flex:1;min-width:0}
    .tete h2{font-size:16px;font-weight:800;letter-spacing:-.01em}
    .tete p{font-size:12.5px;color:#F2611D}
    .fermer{display:grid;place-items:center;width:40px;height:40px;border-radius:10px;color:#fff}
    .fermer:hover{background:rgba(255,255,255,.12)}
    .essai{padding:6px 18px;background:#FFF1EA;color:#B43D08;font-size:12.5px;font-weight:700;text-align:center}
    .fil{position:relative;flex:1;overflow-y:auto;overscroll-behavior:contain;padding:18px 16px;display:flex;flex-direction:column;gap:10px}
    .msg{flex:none;max-width:86%;padding:11px 14px;border-radius:16px;font-size:15px;line-height:1.5;white-space:pre-line;overflow-wrap:anywhere}
    .msg--a{align-self:flex-start;background:#F2F5F9;border-bottom-left-radius:5px}
    .msg--v{align-self:flex-end;background:#0B2341;color:#fff;border-bottom-right-radius:5px}
    .msg--info{align-self:stretch;max-width:100%;background:#FFF1EA;color:#8F2F05;font-size:14px;font-weight:600;border-radius:12px}
    .points{display:flex;gap:5px;padding:15px 16px}
    .points i{width:7px;height:7px;border-radius:50%;background:#55627A;animation:saut 1.1s infinite ease-in-out}
    .points i:nth-child(2){animation-delay:.15s}
    .points i:nth-child(3){animation-delay:.3s}
    @keyframes saut{0%,70%,100%{opacity:.3;transform:none}35%{opacity:1;transform:translateY(-4px)}}
    .idees{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}
    .idees button{padding:9px 14px;border-radius:999px;box-shadow:inset 0 0 0 1.5px #DCE3EC;font-size:14px;font-weight:600;color:#0B2341;text-align:left}
    .idees button:hover{box-shadow:inset 0 0 0 1.5px #F2611D;background:#FFF1EA}
    .projet{flex:none;padding:12px 14px;border-radius:14px;background:#FFF9F6;box-shadow:inset 0 0 0 1.5px #F2611D;font-size:13.5px;line-height:1.45;overflow-wrap:anywhere}
    .projet h3{margin-bottom:2px;font-size:14.5px;font-weight:800;color:#0B2341}
    .projet .resume{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;color:#55627A}
    .projet button{width:100%;min-height:44px;margin-top:10px;border-radius:10px;background:#C9480E;color:#fff;font-weight:800;font-size:14.5px}
    .bas{border-top:1px solid #DCE3EC;padding:10px 14px calc(12px + env(safe-area-inset-bottom,0px))}
    .reste{margin-bottom:8px;font-size:13px;font-weight:700;color:#B43D08;text-align:center}
    .saisie{display:flex;align-items:flex-end;gap:8px;padding:5px 5px 5px 14px;border-radius:26px;box-shadow:inset 0 0 0 1.5px #DCE3EC}
    .saisie:focus-within{box-shadow:inset 0 0 0 1.5px #0B2341}
    .saisie textarea{flex:1;min-width:0;border:0;outline:0;resize:none;background:none;font-size:16px;line-height:1.4;padding:9px 0;max-height:min(184px,26vh);overflow-y:auto}
    .voix{margin-bottom:8px;font-size:12.5px;line-height:1.4;color:#8F2F05;text-align:center}
    .micro{display:grid;place-items:center;flex:none;width:42px;height:42px;border-radius:50%;background:#F2F5F9;color:#0B2341}
    .micro:hover{background:#E6ECF4}
    .micro:disabled{opacity:.4;cursor:default}
    .micro[aria-pressed="true"]{background:#F2611D;color:#fff;animation:ecoute 1.4s infinite}
    @keyframes ecoute{0%{box-shadow:0 0 0 0 rgba(242,97,29,.55)}70%{box-shadow:0 0 0 9px rgba(242,97,29,0)}100%{box-shadow:0 0 0 0 rgba(242,97,29,0)}}
    .envoyer{display:grid;place-items:center;width:42px;height:42px;border-radius:50%;background:#C9480E;color:#fff}
    .envoyer:disabled{opacity:.4;cursor:default}
    .actions{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px}
    .actions a,.actions button{display:flex;align-items:center;justify-content:center;gap:6px;min-height:40px;border-radius:10px;background:#F2F5F9;color:#0B2341;font-size:13px;font-weight:700;text-decoration:none;text-align:center}
    .actions a:hover,.actions button:hover{background:#E6ECF4}
    .mention{margin-top:9px;font-size:11.5px;line-height:1.4;color:#55627A;text-align:center}
    .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
    @media (min-width:721px){.voile{display:none}}
    @media (max-width:720px){
      .lanceur{right:calc(12px + env(safe-area-inset-right,0px));bottom:calc(14px + var(--decalage,0px));height:48px;padding:0 16px 0 6px;font-size:14px}
      .lanceur__rond{width:36px;height:36px}
      .panneau{left:0;right:0;bottom:0;width:auto;height:88vh;height:88dvh;border-radius:20px 20px 0 0}
    }
    @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
  `;

  const ICONE_BULLE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.900-.9L3 20.5l1.500-4.600a8.4 8.4 0 0 1-1-4.400 8.5 8.5 0 0 1 17.500 0z"/></svg>';

  let hote, racine, lanceur, panneau, voile, fil, saisie, envoi, micro, reste, essai = false, occupe = false, ouvertMesure = false;
  let dictee = null; // écoute en cours : { terminer(), annuler() }

  const el = (balise, classe, texte) => {
    const e = document.createElement(balise);
    if (classe) e.className = classe;
    if (texte !== undefined) e.textContent = texte;
    return e;
  };

  const defiler = () => { fil.scrollTop = fil.scrollHeight; };
  const bulle = (role, texte) => {
    const e = el("p", `msg msg--${role}`, texte);
    fil.append(e);
    return e;
  };
  const ajouter = (role, texte) => {
    etat.messages.push({ r: role, t: texte });
    garder();
    bulle(role, texte);
    defiler();
  };

  const renseigner = () => {
    ajouter("v", ENTREPRISE);
    etat.choix = QUESTIONS_ENTREPRISE;
    ajouter("a", REPONSE_ENTREPRISE);
    suites();
    defiler();
  };

  // Sous la dernière réponse : le résumé du projet quand il est assez clair, puis les réponses rapides.
  const suites = () => {
    fil.querySelectorAll(".idees, .projet").forEach((e) => e.remove());
    if (etat.pret) {
      const carte = el("div", "projet");
      // L'essentiel seulement : le détail se relit dans le formulaire.
      const resume = [etat.projet.travaux, etat.projet.commune].filter(Boolean).join(" · ");
      const bouton = el("button", "", "Remplir ensemble ma demande");
      bouton.type = "button";
      bouton.addEventListener("click", preparer);
      carte.append(el("h3", "", "Votre demande de devis"), el("p", "resume", resume), bouton);
      fil.append(carte);
    }
    const choix = etat.fini ? [] : etat.messages.length ? etat.choix : [ENTREPRISE, ...SUGGESTIONS];
    if (!choix.length) return;
    const idees = el("div", "idees");
    choix.forEach((question) => {
      const b = el("button", "", question);
      b.type = "button";
      b.addEventListener("click", () => {
        if (question === ENTREPRISE) renseigner();
        else if (question === PASSER_AU_DEVIS) preparer();
        else envoyer(question);
      });
      idees.append(b);
    });
    fil.append(idees);
  };

  const formulaireDevis = () => document.querySelector("form.js-lead-form:not([data-fixed-mode]) textarea[name=details]")?.form;

  // Remplit la demande de devis de la page. Rien n'est envoyé : le visiteur vérifie et envoie lui-même.
  const remplir = (demande) => {
    const form = formulaireDevis();
    if (!form) return false;
    const bouton = document.querySelector(".barre-mobile .js-devis, .tete .js-devis");
    if (bouton) bouton.click(); // ouvre l'onglet « devis » et y amène, comme le bouton du site
    else form.scrollIntoView({ block: "start" });
    window.setTimeout(() => {
      const details = form.querySelector("textarea[name=details]");
      const ville = form.querySelector("input[name=city]");
      const avant = details.value.trim();
      if (!avant.includes(demande.details.trim())) {
        // Ce que le visiteur a déjà écrit est gardé ; seule la suggestion automatique du site est remplacée.
        details.value = avant && !/^Projet : [^\n]*\.$/.test(avant) ? `${avant}\n\n${demande.details}` : demande.details;
        details.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (ville && demande.commune && (!ville.value || ville.value === ville.defaultValue)) {
        ville.value = demande.commune;
        ville.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (!form.querySelector(".sd-rempli")) {
        const note = el("p", "sd-rempli seulement-devis", "Nous avons repris ce que vous nous avez dit. Relisez, ajoutez vos coordonnées et, si vous le souhaitez, des photos.");
        note.style.cssText = "margin:0 0 14px;padding:10px 12px;border-radius:10px;background:#FFF1EA;color:#8F2F05;font-weight:700;font-size:14px;line-height:1.4";
        form.prepend(note);
      }
    }, 0);
    return true;
  };

  const preparer = () => {
    const demande = {
      commune: etat.projet.commune || "",
      details: ["Mon projet, préparé avec l'assistant du site :", ...PROJET.filter(([champ]) => etat.projet[champ]).map(([champ, nom]) => `- ${nom} : ${etat.projet[champ]}`)].join("\n") + "\n",
      t: Date.now(),
    };
    evenement("preremplir");
    fermer();
    if (remplir(demande)) return;
    // Page sans formulaire : le résumé suit le visiteur jusqu'à la page d'accueil, puis il est effacé.
    ecrire("sessionStorage", ATTENTE_DEVIS, demande);
    window.location.assign("/#demande-devis");
  };

  const reprendreDemande = () => {
    const demande = lire("sessionStorage", ATTENTE_DEVIS);
    if (!demande || !formulaireDevis()) return;
    try { window.sessionStorage.removeItem(ATTENTE_DEVIS); } catch (_) { /* stockage indisponible */ }
    if (typeof demande.details === "string" && Date.now() - demande.t < 1800000) remplir(demande);
  };

  const terminer = (texte) => {
    etat.fini = true;
    garder();
    if (texte) ajouter("info", texte);
    rafraichir();
  };

  const rafraichir = () => {
    racine.querySelector(".saisie").hidden = etat.fini;
    const n = etat.restants;
    reste.hidden = etat.fini || n === null || n > 3;
    if (!reste.hidden) reste.textContent = n > 1 ? `Il vous reste ${n} messages.` : "Il vous reste 1 message.";
    envoi.disabled = occupe || !saisie.value.trim();
    micro.disabled = occupe;
  };

  const ajuster = () => {
    saisie.style.height = "auto";
    saisie.style.height = `${saisie.scrollHeight}px`; // la feuille de style fixe la hauteur maximale
    rafraichir();
  };

  const voix = (texte) => {
    const ligne = racine.querySelector(".voix");
    ligne.textContent = texte || "";
    ligne.hidden = !texte;
  };

  // Un toucher : on écoute aussi longtemps que le visiteur parle. Rien ne part tout seul : il envoie
  // avec la flèche ou la touche Entrée. Un second toucher sur le micro le coupe et garde le texte.
  const joindre = (...morceaux) => morceaux.map((m) => m.trim()).filter(Boolean).join(" ");
  // Certains téléphones répètent tout ce qui précède à chaque résultat : on ne le garde qu'une fois.
  const entendu = (resultats) => Array.from(resultats, (r) => r[0].transcript.trim())
    .reduce((tout, t) => (t.toLowerCase().startsWith(tout.toLowerCase()) ? t : joindre(tout, t)), "");

  const dicter = () => {
    if (dictee) { dictee.finir(false); return; }
    if (occupe || etat.fini) return;
    const ecrit = saisie.value;
    const debut = Date.now();
    let reco, avant = "", courant = "", panne = "", clos = false, demande = null, minuterie = 0, coupures = 0;
    const clore = (message) => {
      if (clos) return;
      clos = true;
      window.clearTimeout(minuterie);
      dictee = null;
      micro.setAttribute("aria-pressed", "false");
      micro.setAttribute("aria-label", "Parler");
      voix(message || "");
    };
    const couper = () => { try { reco.stop(); } catch (_) { /* déjà arrêtée */ } };
    // Fin demandée par le visiteur : on attend les derniers mots avant d'envoyer.
    const conclure = () => {
      if (clos) return;
      clore();
      if (demande) envoyer(saisie.value);
    };
    const finir = (envoyerEnsuite) => {
      demande = envoyerEnsuite;
      window.clearTimeout(minuterie);
      couper();
      minuterie = window.setTimeout(conclure, 1500); // certains téléphones ne signalent pas la fin
    };
    const patienter = () => {
      window.clearTimeout(minuterie);
      minuterie = window.setTimeout(() => {
        clore(saisie.value.trim() ? "Micro coupé. Relisez puis envoyez." : PANNES_MICRO["no-speech"]);
        couper();
      }, PAUSE_MICRO);
    };
    const afficher = () => {
      const texte = joindre(ecrit, avant, courant);
      saisie.value = texte.slice(0, MAX);
      ajuster();
      saisie.scrollTop = saisie.scrollHeight; // les derniers mots restent visibles
      defiler();
      if (texte.length >= MAX) { clore("Message complet : envoyez-le, puis continuez."); couper(); }
    };
    const ecouter = () => {
      const lancee = Date.now();
      reco = new Dictee();
      reco.lang = "fr-FR";
      reco.continuous = true;
      reco.interimResults = true;
      reco.onresult = (e) => {
        if (clos) return;
        courant = entendu(e.results);
        if (demande === null) patienter();
        afficher();
      };
      reco.onerror = (e) => { panne = e.error; };
      reco.onend = () => {
        if (clos) return;
        avant = joindre(avant, courant);
        courant = "";
        if (demande !== null) { conclure(); return; }
        // Le navigateur coupe de lui-même après une pause : on reprend tant que le visiteur n'a pas fini.
        coupures = Date.now() - lancee < 1000 ? coupures + 1 : 0;
        if ((!panne || panne === "no-speech") && coupures < 3 && Date.now() - debut < DUREE_MICRO) {
          panne = "";
          try { ecouter(); return; } catch (_) { /* reprise impossible : on garde le texte */ }
        }
        clore(panne && panne !== "no-speech" ? PANNES_MICRO[panne] || PANNE_MICRO : saisie.value.trim() ? "Micro coupé. Relisez puis envoyez." : PANNES_MICRO["no-speech"]);
        defiler();
      };
      reco.start();
    };
    try { ecouter(); } catch (_) { voix(PANNE_MICRO); return; }
    dictee = { finir, annuler: () => { clore(); try { reco.abort(); } catch (_) { /* déjà arrêtée */ } } };
    patienter();
    if (tactile.matches) saisie.blur(); // le clavier se ferme pendant qu'on parle
    micro.setAttribute("aria-pressed", "true");
    micro.setAttribute("aria-label", "Couper le micro");
    voix(`Je vous écoute. ${tactile.matches ? "Touchez la flèche" : "Appuyez sur Entrée"} pour envoyer. ${ECOUTE}`);
    defiler();
    mesurer("assistant-micro");
  };

  const evenement = (nom) => {
    mesurer(`assistant-${nom}`);
    if (!etat.id) return;
    fetch(API, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visiteur: idVisiteur(), conversationId: etat.id, evenement: nom }) }).catch(() => {});
  };

  // « Appeler », « Être rappelé » et « Devis » reprennent exactement ce que font les boutons du site.
  const agir = (nom, event) => {
    evenement(nom);
    if (nom === "appel" && tactile.matches) return; // le lien compose le numéro
    event.preventDefault();
    if (nom === "devis") {
      if (etat.projet.travaux) { preparer(); return; }
      const bouton = document.querySelector(".barre-mobile .js-devis, .tete .js-devis");
      fermer();
      if (bouton) bouton.click();
      else window.location.assign("/#contact");
      return;
    }
    const rappel = document.querySelector(".js-ouvrir-rappel");
    if (rappel) { fermer(); rappel.click(); }
    else ajouter("info", `Appelez-nous au ${NUMERO}, du lundi au vendredi de 8 h à 18 h.`);
  };

  const attendre = (ms) => new Promise((suite) => window.setTimeout(suite, ms));

  const envoyer = async (texte) => {
    dictee?.annuler();
    voix("");
    const message = texte.trim().slice(0, MAX);
    if (!message || occupe || etat.fini) return;
    occupe = true;
    fil.querySelectorAll(".idees, .projet").forEach((e) => e.remove());
    etat.choix = [];
    ajouter("v", message);
    saisie.value = "";
    saisie.style.height = "";
    rafraichir();
    const attente = el("p", "msg msg--a points");
    attente.setAttribute("aria-label", "Réponse en cours");
    attente.append(el("i"), el("i"), el("i"));
    fil.append(attente);
    defiler();
    mesurer("assistant-message");

    let statut = 0;
    let corps = {};
    try {
      const [reponse] = await Promise.all([
        fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ visiteur: idVisiteur(), message, conversationId: etat.id || undefined, page: window.location.pathname, appareil: appareil() }),
        }),
        attendre(500),
      ]);
      statut = reponse.status;
      corps = await reponse.json();
    } catch (_) { /* réseau coupé ou réponse illisible : traité comme une panne */ }

    attente.remove();
    occupe = false;
    if (corps.conversationId) etat.id = corps.conversationId;

    if (statut === 200 && corps.reponse) {
      const avant = etat.restants;
      etat.restants = corps.restants;
      etat.choix = Array.isArray(corps.choix) ? corps.choix : [];
      etat.projet = corps.projet || {};
      etat.pret = Boolean(corps.devisPret);
      ajouter("a", corps.reponse);
      if (corps.restants === 0) terminer("La conversation est terminée pour aujourd'hui. Pour la suite, appelez-nous ou demandez un devis avec les boutons ci-dessous.");
      else if (corps.restants <= 3 && (avant === null || avant > 3)) {
        ajouter("info", `Il vous reste ${corps.restants} message${corps.restants > 1 ? "s" : ""} dans cette conversation. Pour aller plus loin, appelez-nous ou demandez un devis.`);
      }
    } else if (statut === 429 && corps.erreur === "limite") {
      etat.restants = 0;
      terminer("Vous avez atteint la limite de messages pour aujourd'hui. Appelez-nous ou demandez un devis avec les boutons ci-dessous.");
    } else if (corps.erreur === "pause" || corps.erreur === "indisponible") {
      terminer("L'assistant fait une pause. Appelez-nous ou demandez un devis avec les boutons ci-dessous.");
    } else {
      ajouter("info", `Un problème technique empêche de répondre. Réessayez dans un moment ou appelez-nous au ${NUMERO}.`);
      saisie.value = message;
    }
    garder();
    suites();
    rafraichir();
    // La nouvelle réponse reste visible en entier, même quand le résumé et les choix s'ajoutent dessous.
    const derniere = [...fil.querySelectorAll(".msg--a")].pop();
    if (statut === 200 && derniere && fil.scrollHeight - derniere.offsetTop > fil.clientHeight) fil.scrollTop = derniere.offsetTop - 12;
    else defiler(); // la ligne « il vous reste… » réduit la zone des messages
  };

  const ouvrir = () => {
    panneau.hidden = false;
    voile.hidden = false;
    lanceur.setAttribute("aria-expanded", "true");
    lanceur.classList.add("est-cache");
    if (etat.messages.length) defiler();
    else fil.scrollTop = 0; // à la première ouverture, l'accueil se lit depuis le début
    (etroit.matches || etat.fini ? racine.querySelector(".fermer") : saisie).focus({ preventScroll: true });
    if (!ouvertMesure) { ouvertMesure = true; mesurer("assistant-ouvert"); }
  };

  const fermer = () => {
    dictee?.annuler();
    voix("");
    panneau.hidden = true;
    voile.hidden = true;
    lanceur.setAttribute("aria-expanded", "false");
    placer();
  };

  // La bulle ne cache jamais un bouton, un encart de consentement ni un formulaire du site.
  let defile = false, formulaireVisible = false, programme = false;
  const placer = () => {
    programme = false;
    if (!panneau.hidden) return;
    const gene = document.querySelector(".ads-consent:not([hidden]), .clarity-consent:not([hidden]), .menu-mobile:not([hidden]), dialog[open]");
    const cache = !defile || Boolean(gene) || (etroit.matches && ((formulaireVisible && !enArrivee && !aArriver()) || Boolean(document.activeElement?.closest?.("form, #metre"))));
    const apparait = !cache && lanceur.classList.contains("est-cache");
    lanceur.classList.toggle("est-cache", cache);
    const bloc = document.querySelector(etroit.matches ? ".barre-mobile.is-on:not(.is-away)" : ".flottant.is-on");
    const hauteur = bloc && bloc.offsetParent !== undefined ? bloc.offsetHeight : 0;
    hote.style.setProperty("--decalage", hauteur ? `${hauteur + (etroit.matches ? 0 : 12)}px` : "env(safe-area-inset-bottom, 0px)");
    if (cache) vol?.cancel();
    else if (apparait) arriver();
  };
  let vol = null, enArrivee = false;
  const aArriver = () => !lire("sessionStorage", ARRIVEE) && !etat.messages.length && Boolean(lanceur.animate) && !calme.matches;
  // Une fois par visite : la bulle se dessine au milieu de l'écran, grossit, puis file prendre sa place en bas à droite.
  // Seul le bouton bouge : rien ne se décale dans la page, et il reste utilisable pendant le mouvement.
  // Si un formulaire est à l'écran d'un téléphone, elle lui laisse la place peu après s'être rangée.
  const arriver = () => {
    if (enArrivee || !aArriver()) return;
    enArrivee = true;
    window.setTimeout(() => { enArrivee = false; replacer(); }, 4000);
    ecrire("sessionStorage", ARRIVEE, 1);
    const x = window.innerWidth / 2 - (lanceur.offsetLeft + lanceur.offsetWidth / 2);
    const y = window.innerHeight / 2 - (lanceur.offsetTop + lanceur.offsetHeight / 2);
    const taille = etroit.matches ? 1.6 : 1.9;
    const milieu = (echelle) => `translate(${x}px, ${y}px) scale(${echelle})`;
    vol = lanceur.animate([
      { opacity: 0, transform: milieu(0.7), easing: "cubic-bezier(.2,.8,.2,1)" },
      { opacity: 1, transform: milieu(taille), offset: 0.42, easing: "linear" },
      { opacity: 1, transform: milieu(taille), offset: 0.55, easing: "cubic-bezier(.6,0,.2,1)" },
      { opacity: 1, transform: "none" },
    ], { duration: 1300 });
  };
  const replacer = () => { if (!programme) { programme = true; window.requestAnimationFrame(placer); } };

  const construire = () => {
    hote = document.createElement("div");
    hote.id = "sd-assistant";
    hote.setAttribute("data-clarity-mask", "True"); // le contenu des messages n'est jamais relu par Clarity
    racine = hote.attachShadow({ mode: "open" });
    racine.append(el("style", "", STYLE));

    lanceur = el("button", "lanceur est-cache");
    lanceur.type = "button";
    lanceur.setAttribute("aria-expanded", "false");
    const rond = el("span", "lanceur__rond");
    rond.innerHTML = ICONE_BULLE;
    lanceur.append(rond, el("span", "", "Une question ?"));

    voile = el("div", "voile");
    voile.hidden = true;

    panneau = el("section", "panneau");
    panneau.hidden = true;
    panneau.setAttribute("role", "dialog");
    panneau.setAttribute("aria-label", "Assistant de Style & Déco");
    panneau.innerHTML = `
      <div class="tete">
        <span class="logo"><img src="/assets/images/logo-fin-320.webp" alt="" width="320" height="214" decoding="async"></span>
        <div class="tete__texte"><h2>Style &amp; Déco</h2><p>Assistant automatique</p></div>
        <button class="fermer" type="button" aria-label="Fermer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>
      </div>
      <p class="essai" hidden>Aperçu : réponses d'exemple</p>
      <div class="fil" role="log" aria-live="polite"></div>
      <div class="bas">
        <p class="reste" role="status" hidden></p>
        <p class="voix" role="status" hidden></p>
        <form class="saisie">
          <label class="sr" for="q">Votre question</label>
          <textarea id="q" rows="1" maxlength="${MAX}" placeholder="Écrivez votre question…"></textarea>
          <button class="micro" type="button" aria-label="Parler" aria-pressed="false" hidden><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
          <button class="envoyer" type="submit" aria-label="Envoyer" disabled><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>
        </form>
        <div class="actions">
          <a href="tel:${TELEPHONE}" data-agir="appel">Appeler</a>
          <button type="button" data-agir="rappel">Être rappelé</button>
          <button type="button" data-agir="devis">Devis</button>
        </div>
        <p class="mention">Réponses d'une intelligence artificielle, qui peut se tromper. Messages enregistrés : n'y mettez pas vos coordonnées.<br><a href="/legal/politique-confidentialite.html#assistant">En savoir plus</a></p>
      </div>`;

    racine.append(lanceur, voile, panneau);
    fil = racine.querySelector(".fil");
    saisie = racine.querySelector("textarea");
    envoi = racine.querySelector(".envoyer");
    micro = racine.querySelector(".micro");
    if (Dictee) {
      micro.hidden = false;
      saisie.placeholder = "Écrivez ou parlez…";
      micro.addEventListener("click", dicter);
    }
    reste = racine.querySelector(".reste");
    racine.querySelector(".essai").hidden = !essai;

    bulle("a", ACCUEIL);
    etat.messages.forEach((m) => bulle(m.r, m.t));
    suites();

    lanceur.addEventListener("click", ouvrir);
    voile.addEventListener("click", fermer);
    racine.querySelector(".fermer").addEventListener("click", () => { fermer(); lanceur.focus(); });
    const valider = () => (dictee ? dictee.finir(true) : envoyer(saisie.value));
    panneau.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { fermer(); lanceur.focus(); return; }
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      // Pendant la dictée, Entrée envoie où que soit le curseur ; sinon, seulement depuis la zone d'écriture d'un ordinateur.
      if (dictee || (e.composedPath()[0] === saisie && !tactile.matches)) { e.preventDefault(); valider(); }
    });
    racine.querySelector(".saisie").addEventListener("submit", (e) => { e.preventDefault(); valider(); });
    saisie.addEventListener("input", () => {
      dictee?.annuler();
      ajuster();
    });
    racine.querySelectorAll("[data-agir]").forEach((b) => b.addEventListener("click", (e) => agir(b.dataset.agir, e)));
    rafraichir();
    document.body.append(hote);

    // La bulle apparaît au premier défilement, puis reste en place.
    const partir = () => { defile = true; replacer(); };
    if (window.scrollY > 0) partir();
    else window.addEventListener("scroll", partir, { once: true, passive: true });
    if (window.IntersectionObserver) {
      const vus = new Set();
      const observateur = new IntersectionObserver((entrees) => {
        entrees.forEach((e) => (e.isIntersecting ? vus.add(e.target) : vus.delete(e.target)));
        formulaireVisible = vus.size > 0;
        replacer();
      }, { threshold: 0.15 });
      document.querySelectorAll("main form, #metre").forEach((f) => observateur.observe(f));
    }
    new MutationObserver(replacer).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "hidden", "open"] });
    window.addEventListener("resize", replacer);
    document.addEventListener("focusin", replacer);
    document.addEventListener("focusout", () => window.setTimeout(replacer, 50));
    replacer();
  };

  const demarrer = async () => {
    oublierNumeroPerime();
    reprendreDemande();
    try {
      const reponse = await fetch(etat.id ? `${API}?suite=1` : API, { headers: { Accept: "application/json" } });
      if (!reponse.ok) return;
      const statut = await reponse.json();
      if (!statut.disponible) return;
      essai = Boolean(statut.essai);
      construire();
    } catch (_) { /* assistant indisponible : le site reste tel quel */ }
  };

  const plusTard = () => (window.requestIdleCallback ? window.requestIdleCallback(demarrer, { timeout: 4000 }) : window.setTimeout(demarrer, 1500));
  if (document.readyState === "complete") plusTard();
  else window.addEventListener("load", plusTard, { once: true });
})();

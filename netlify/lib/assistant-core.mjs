// Assistant du site : règles d'ouverture, limites, appel à Claude et rangement des conversations.
// Voir netlify/lib/assistant-prompt.mjs pour ce que l'assistant a le droit de dire.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import hours from "../../sitesite-template/assets/js/business-hours.js";
import { countryOf } from "./lead-geo.mjs";
import { CONSIGNES, QUESTIONS_MAX, contexte } from "./assistant-prompt.mjs";

export const LIMITES = {
  messagesParVisiteur: 10, // par jour et par navigateur ; aussi la longueur maximale d'une conversation
  messagesParAdresse: 20, // par jour et par connexion, si quelqu'un efface son navigateur
  caracteres: 1000, // assez pour un message dicté
  reponsesAvantFermeture: 30, // au-delà, plus de nouvelle conversation ; celles en cours vont au bout
  reponsesMaxParJour: 60, // butoir absolu
  budgetSeuilNouvelles: 4.5, // dollars par mois : plus de nouvelle conversation
  budgetMois: 5, // dollars par mois : arrêt
  pannesParAdresse: 5, // par jour : au-delà, on n'essaie plus pour cette connexion
  conservationJours: 90,
};

// Sur un aperçu, plus de messages par personne, pour pouvoir essayer. La dépense reste plafonnée pareil.
export const limitesPour = (deploy) => (deploy?.context === "production" ? LIMITES : {
  ...LIMITES, messagesParVisiteur: 30, messagesParAdresse: 100, reponsesAvantFermeture: 150, reponsesMaxParJour: 200,
});

export const MODELE = "claude-sonnet-5-6";
// Dollars par million de jetons.
const PRIX = { entree: 2, ecriture: 2.5, lecture: 0.1, sortie: 10 };
export const MAX_JETONS = 4000; // longueur maximale d'une réponse, réflexion comprise

export const coutDe = (usage) =>
  ((usage?.input_tokens ?? 0) * PRIX.entree +
    (usage?.cache_creation_input_tokens ?? 0) * PRIX.ecriture +
    (usage?.cache_read_input_tokens ?? 0) * PRIX.lecture +
    (usage?.output_tokens ?? 0) * PRIX.sortie) / 1e6;

// Coût maximal d'un appel : compté AVANT d'appeler Claude, puis remplacé par le coût réel.
export const COUT_MAX = coutDe({ cache_creation_input_tokens: 14000, output_tokens: MAX_JETONS });

const SECOURS = "Je ne peux pas répondre à cela. Pour vos travaux, utilisez « Appeler » ou « Devis ».";
const REFORMULER = "Je n'ai pas réussi à formuler ma réponse. Pouvez-vous me redire cela autrement ?";
const EVENEMENTS = ["appel", "rappel", "devis", "preremplir"];
const APPAREILS = ["telephone", "tablette", "ordinateur"];
export const FORMAT_ID = /^\d{14}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const json = (corps, status = 200, entetes = {}) =>
  Response.json(corps, { status, headers: { "Cache-Control": "no-store", ...entetes } });

export const memeOrigine = (request) => request.headers.get("origin") === new URL(request.url).origin;

export const lireJson = async (request, maximum = 4000) => {
  if (!(request.headers.get("content-type") || "").startsWith("application/json")) return null;
  try {
    const texte = await request.text();
    if (texte.length > maximum) return null;
    const valeur = JSON.parse(texte);
    return valeur && typeof valeur === "object" && !Array.isArray(valeur) ? valeur : null;
  } catch {
    return null;
  }
};

const paysAutorises = (env) => {
  const liste = String(env.ASSISTANT_PAYS || "").split(",").map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  return liste.length ? liste : ["FR"];
};

// Modifie une fiche sans écraser une modification faite au même moment. `changer` renvoie false pour refuser.
export const modifier = async (magasin, cle, depart, changer) => {
  for (let essai = 0; essai < 8; essai += 1) {
    const actuel = await magasin.lire(cle);
    const donnees = actuel ? structuredClone(actuel.donnees) : depart();
    if (changer(donnees) === false) return { refuse: true, donnees };
    if (await magasin.ecrire(cle, donnees, actuel ? { siVersion: actuel.version } : { siAbsent: true })) return { refuse: false, donnees };
    // Plusieurs visiteurs au même instant : chacun attend un temps différent avant de réessayer.
    await new Promise((suite) => setTimeout(suite, Math.random() * 100 * (essai + 1)));
  }
  throw new Error(`assistant: écriture impossible (${cle.split("/")[0]})`);
};

const sel = async (magasin) => {
  const actuel = await magasin.lire("reglages/sel");
  if (actuel) return actuel.donnees.valeur;
  await magasin.ecrire("reglages/sel", { valeur: randomBytes(32).toString("hex") }, { siAbsent: true });
  return (await magasin.lire("reglages/sel")).donnees.valeur;
};

// En IPv6, une même connexion dispose d'innombrables adresses : on compte par bloc /64.
export const blocAdresse = (ip) => {
  const texte = String(ip || "").toLowerCase();
  const v4 = texte.match(/(?:^|:)((?:\d{1,3}\.){3}\d{1,3})$/);
  if (v4) return v4[1];
  if (!texte.includes(":")) return texte;
  const [debut, fin] = texte.split("::");
  const gauche = debut ? debut.split(":") : [];
  const droite = fin ? fin.split(":") : [];
  const groupes = fin === undefined ? gauche : [...gauche, ...Array(Math.max(0, 8 - gauche.length - droite.length)).fill("0"), ...droite];
  return groupes.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(":");
};

export const empreinte = (graine, valeur) => createHash("sha256").update(`${graine}:${valeur}`).digest("hex").slice(0, 32);

export const estActif = async (magasin) => (await magasin.lire("reglages/interrupteur"))?.donnees.actif !== false;

export const clesDuJour = (maintenant) => {
  const { date } = hours.parisParts(maintenant);
  return { jour: `jour/${date}`, mois: `mois/${date.slice(0, 7)}` };
};

const jourVide = () => ({ reponses: 0, visiteurs: {}, adresses: {}, pannes: {} });

// Résumé du projet du visiteur : il sert à pré-remplir la demande de devis et à la page Messages.
export const CHAMPS_PROJET = ["travaux", "lieu", "commune", "surface", "etat", "finition", "echeance", "a_preciser"];

// Où en est la demande de devis : la question posée, puis quelques questions pour la compléter, puis le bouton orange.
const ETAPES = ["echange", "question_devis", "preparation", "bouton"];

const objet = (properties) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
export const FORME = objet({
  reponse: { type: "string" },
  choix: { type: "array", items: { type: "string" } },
  projet: objet(Object.fromEntries(CHAMPS_PROJET.map((champ) => [champ, { type: "string" }]))),
  etape: { type: "string", enum: ETAPES },
});

// Quand l'assistant demande s'il faut remplir la demande de devis, le visiteur a toujours ces trois choix.
export const CHOIX_OFFRE = ["Oui", "Non merci", "J'ai encore des questions"];
// Une fois la question posée, ce choix reste toujours proposé : il ouvre directement le formulaire, déjà rempli.
export const PASSER_AU_DEVIS = "Passer au devis";

const ligne = (valeur, maximum) => (typeof valeur === "string" ? valeur.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, maximum) : "");

// Ce que Claude renvoie n'est jamais repris tel quel : longueurs bornées, champs connus seulement.
export const mettreAuPropre = (brut) => {
  const reponse = typeof brut?.reponse === "string" ? brut.reponse.replace(/\*\*/g, "").trim().slice(0, 1500) : "";
  if (!reponse) return null;
  const choix = [...new Set((Array.isArray(brut.choix) ? brut.choix : []).map((c) => ligne(c, 40)).filter(Boolean))].slice(0, 4);
  const projet = Object.fromEntries(CHAMPS_PROJET.map((champ) => [champ, ligne(brut.projet?.[champ], 200)]));
  const etape = ETAPES.includes(brut.etape) ? brut.etape : "echange";
  return { reponse, choix: etape === "question_devis" ? CHOIX_OFFRE : choix, projet, etape };
};

const simple = (reponse) => ({ reponse, choix: [], projet: {}, etape: "echange" });

// Réponses d'exemple, servies seulement sur un aperçu où aucune clé n'est installée.
const reponseExemple = (texte) => {
  if (/^oui/i.test(texte)) return mettreAuPropre({ reponse: "Très bien. Une ou deux questions rapides pour une demande bien complète : quelle surface, à peu près ?", choix: ["12 m²", "30 m²"], etape: "preparation" });
  if (/^\d+ m²/.test(texte)) return mettreAuPropre({ reponse: "Merci, j'ai ce qu'il faut. Touchez le bouton orange : il ne manque que vos coordonnées, et des photos si vous en avez.", projet: { surface: texte }, etape: "bouton" });
  if (/^non/i.test(texte)) return mettreAuPropre({ reponse: "Pas de souci, prenez votre temps. Qu'aimeriez-vous savoir d'autre ?", choix: ["Je préfère être rappelé", "C'est tout, merci"] });
  if (/salon|chambre|cuisine|appartement|pièce|logement/i.test(texte)) {
    return mettreAuPropre({
      reponse: "Et si nous préparions votre demande de devis ensemble ?",
      projet: { travaux: "Peinture intérieure", lieu: "Salon", commune: "Saint-Cyprien" },
      etape: "question_devis",
    });
  }
  return mettreAuPropre({
    reponse: "Aperçu : réponses d'exemple. Quelle pièce voulez-vous refaire ?",
    choix: ["Un salon", "Tout le logement"],
  });
};

// Une réponse illisible arrive de temps en temps : on redemande une fois, si le temps et le budget le permettent.
const demander = async (client, historique, systeme, redemander) => {
  const appeler = () => client.beta.messages.create({
    model: MODELE,
    max_tokens: MAX_JETONS,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: FORME } },
    system: [
      { type: "text", text: CONSIGNES, cache_control: { type: "ephemeral" } },
      { type: "text", text: systeme },
    ],
    messages: historique,
  });
  const debut = Date.now();
  let cout = 0;
  for (let essai = 1; essai <= 2; essai += 1) {
    let reponse;
    try {
      reponse = await appeler();
    } catch (erreur) {
      if (essai === 1) throw erreur;
      if (!Number.isInteger(erreur?.status)) cout += COUT_MAX; // second appel sans réponse : il a pu être facturé
      break;
    }
    cout += coutDe(reponse.usage);
    if (reponse.stop_reason === "refusal") return { ...simple(SECOURS), cout };
    let lu = null;
    if (reponse.stop_reason === "end_turn") {
      try { lu = mettreAuPropre(JSON.parse(reponse.content.filter((b) => b.type === "text").at(-1)?.text ?? "")); } catch { /* réponse illisible */ }
    }
    if (lu) return { ...lu, cout };
    console.warn("assistant: réponse inutilisable", reponse.stop_reason, `essai ${essai}`);
    // Le second appel n'a lieu que si sa dépense maximale a pu être réservée.
    if (essai === 2 || Date.now() - debut > 12000 || !(await redemander().catch(() => false))) break;
  }
  return { ...simple(REFORMULER), cout };
};

export const handleAssistant = async (request, deps) => {
  const { env, deploy, geo, ip, magasin, creerClient, maintenant = () => new Date(), prevenir } = deps;
  const production = deploy?.context === "production";
  const limites = limitesPour(deploy);
  // Nom propre à l'assistant : Netlify peut fournir de lui-même ANTHROPIC_API_KEY (payé en crédits Netlify), qu'on n'utilise pas.
  const cle = String(env.ASSISTANT_CLE_ANTHROPIC || "").trim();
  const essai = !cle && !production;
  const pays = countryOf(geo);
  const ouvertIci = paysAutorises(env).includes(pays) && Boolean(cle || essai);
  const quand = maintenant();
  const cles = clesDuJour(quand);

  if (request.method === "GET") {
    if (!ouvertIci || !(await estActif(magasin))) return json({ disponible: false });
    const enCours = new URL(request.url).searchParams.get("suite") === "1";
    const depense = (await magasin.lire(cles.mois))?.donnees.cout ?? 0;
    const reponses = (await magasin.lire(cles.jour))?.donnees.reponses ?? 0;
    const disponible = enCours
      ? depense < limites.budgetMois
      : depense < limites.budgetSeuilNouvelles && reponses < limites.reponsesAvantFermeture;
    return json({ disponible, essai });
  }

  if (request.method !== "POST") return json({ erreur: "methode" }, 405, { Allow: "GET, POST" });
  if (!memeOrigine(request)) return json({ erreur: "origine" }, 403);
  if (!ouvertIci) return json({ erreur: "indisponible" }, 403);
  if (!(await estActif(magasin))) return json({ erreur: "indisponible" }, 503);

  const corps = await lireJson(request);
  const visiteur = typeof corps?.visiteur === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(corps.visiteur) ? corps.visiteur : null;
  if (!visiteur) return json({ erreur: "demande" }, 400);
  const graine = await sel(magasin);
  const moi = empreinte(graine, visiteur);
  const idRecu = typeof corps.conversationId === "string" && FORMAT_ID.test(corps.conversationId) ? corps.conversationId : null;
  const lue = idRecu ? await magasin.lire(`c/${idRecu}`) : null;
  const conversation = lue && lue.donnees.visiteur === moi ? lue.donnees : null;

  // Clic sur « Appeler », « Être rappelé » ou « Devis » depuis la bulle.
  if (corps.evenement !== undefined) {
    if (!EVENEMENTS.includes(corps.evenement) || !conversation) return json({ ok: false }, 400);
    await modifier(magasin, `c/${conversation.id}`, () => conversation, (c) => {
      if (c.clics.includes(corps.evenement)) return false;
      c.clics.push(corps.evenement);
      return true;
    });
    return json({ ok: true });
  }

  const texte = typeof corps.message === "string" ? corps.message.trim() : "";
  if (!texte || texte.length > limites.caracteres) return json({ erreur: "demande" }, 400);
  const page = typeof corps.page === "string" && /^\/[a-zA-Z0-9\-_./]{0,120}$/.test(corps.page) ? corps.page : "/";
  const appareil = APPAREILS.includes(corps.appareil) ? corps.appareil : "ordinateur";

  const depense = (await magasin.lire(cles.mois))?.donnees.cout ?? 0;
  if (depense >= limites.budgetMois || (!conversation && depense >= limites.budgetSeuilNouvelles)) return json({ erreur: "pause" }, 503);

  // La place est réservée avant d'appeler Claude : deux demandes simultanées ne peuvent pas dépasser la limite.
  const adresse = empreinte(graine, blocAdresse(ip) || "inconnue");
  let motif = "";
  const deja = conversation ? conversation.messages.filter((m) => m.r === "v" && !m.echec).length : 0;
  const reservation = await modifier(magasin, cles.jour, jourVide, (j) => {
    if (deja >= limites.messagesParVisiteur || (j.visiteurs[moi] ?? 0) >= limites.messagesParVisiteur || (j.adresses[adresse] ?? 0) >= limites.messagesParAdresse) motif = "limite";
    else if (j.reponses >= limites.reponsesMaxParJour || (!conversation && j.reponses >= limites.reponsesAvantFermeture)) motif = "pause";
    else if ((j.pannes?.[adresse] ?? 0) >= limites.pannesParAdresse) motif = "pause";
    else motif = "";
    if (motif) return false;
    j.reponses += 1;
    j.visiteurs[moi] = (j.visiteurs[moi] ?? 0) + 1;
    j.adresses[adresse] = (j.adresses[adresse] ?? 0) + 1;
    return true;
  });
  if (reservation.refuse) return motif === "limite" ? json({ erreur: "limite", restants: 0 }, 429) : json({ erreur: "pause" }, 503);

  const historique = (conversation?.messages ?? [])
    .filter((m) => !m.echec)
    .map((m) => ({ role: m.r === "v" ? "user" : "assistant", content: m.t }));
  historique.push({ role: "user", content: texte });

  const restants = Math.max(0, Math.min(
    limites.messagesParVisiteur - reservation.donnees.visiteurs[moi],
    limites.messagesParAdresse - reservation.donnees.adresses[adresse],
    limites.messagesParVisiteur - (deja + 1),
  ));

  const id = conversation?.id ?? `${quand.toISOString().replace(/\D/g, "").slice(0, 14)}-${randomUUID()}`;
  const nouvelle = () => ({
    id, debut: quand.toISOString(), maj: quand.toISOString(), page, appareil, visiteur: moi, statut: "nouveau", clics: [], messages: [],
  });
  const ranger = (messages, resume) => modifier(magasin, `c/${id}`, nouvelle, (c) => {
    Object.assign(c, resume);
    c.messages.push(...messages);
    c.maj = quand.toISOString();
    c.statut = "nouveau";
  });

  const rendrePlace = (j) => {
    j.reponses = Math.max(0, j.reponses - 1);
    j.visiteurs[moi] = Math.max(0, (j.visiteurs[moi] ?? 0) - 1);
    j.adresses[adresse] = Math.max(0, (j.adresses[adresse] ?? 0) - 1);
  };
  const compter = (montant) => modifier(magasin, cles.mois, () => ({ cout: 0 }), (m) => { m.cout = Math.max(0, m.cout + montant); });

  // La dépense maximale est réservée avant chaque appel : si la réponse se perd en route, elle reste comptée.
  let reserve = 0;
  const reserver = async () => {
    const place = await modifier(magasin, cles.mois, () => ({ cout: 0 }), (m) => {
      if (m.cout + COUT_MAX > limites.budgetMois) return false;
      m.cout += COUT_MAX;
      return true;
    });
    if (!place.refuse) reserve += COUT_MAX;
    return !place.refuse;
  };
  if (!essai && !(await reserver())) {
    await modifier(magasin, cles.jour, jourVide, rendrePlace);
    return json({ erreur: "pause" }, 503);
  }

  // Un « Non merci » à la proposition : elle reviendra plus tard que s'il avait encore des questions.
  const refus = conversation?.offres && conversation.offreAu === deja ? texte === CHOIX_OFFRE[1] : Boolean(conversation?.refus);

  // Première question d'une conversation : l'entreprise est prévenue, sans faire attendre le visiteur.
  if (!conversation) prevenir?.(magasin, quand);

  let resultat;
  try {
    resultat = essai
      ? { ...reponseExemple(texte), cout: 0 }
      : await demander(creerClient(cle), historique, contexte(quand, page, restants, {
        numero: deja + 1,
        projet: conversation?.projet,
        offres: conversation?.offres,
        depuisOffre: conversation?.offres ? deja + 1 - conversation.offreAu : 0,
        refus,
        questions: conversation?.questions,
        devisPret: conversation?.devisPret,
        reponses: (conversation?.messages ?? []).filter((m) => m.r === "a").map((m) => m.t),
        variante: [...id].reduce((somme, lettre) => somme + lettre.charCodeAt(0), 0),
      }), reserver);
  } catch (erreur) {
    console.error("assistant: Claude n'a pas répondu", erreur?.status ?? "", erreur?.name ?? "");
    // Une réponse d'erreur d'Anthropic n'est pas facturée : la place et la dépense réservée sont rendues.
    // Sans réponse (délai dépassé, coupure), l'appel a pu être facturé : les deux restent comptées.
    const nonFacture = Number.isInteger(erreur?.status);
    await modifier(magasin, cles.jour, jourVide, (j) => {
      if (nonFacture) rendrePlace(j);
      j.pannes = { ...j.pannes, [adresse]: (j.pannes?.[adresse] ?? 0) + 1 };
    });
    if (nonFacture && reserve) await compter(-reserve);
    // La question est gardée : elle reste utile à lire.
    await ranger([{ r: "v", t: texte, h: quand.toISOString(), echec: true }]);
    return json({ erreur: "panne", conversationId: id }, 502);
  }

  if (reserve) await compter(resultat.cout - reserve);
  // Un champ déjà connu reste, tant que le visiteur ne l'a pas changé.
  const projet = Object.fromEntries(CHAMPS_PROJET.map((champ) => [champ, resultat.projet[champ] || conversation?.projet?.[champ] || ""]));
  // La consigne ne suffit pas : le bouton orange n'apparaît jamais avant que la demande de devis ait été proposée ou commencée.
  const { etape } = resultat;
  const posees = conversation?.questions ?? 0;
  const commencee = Boolean(conversation?.offres || posees);
  // Après deux questions, le bouton orange s'affiche quoi qu'il arrive : l'échange ne s'éternise pas.
  const devisPret = Boolean(commencee && projet.travaux && (etape === "bouton" || posees >= QUESTIONS_MAX));
  const questions = posees + (etape === "preparation" ? 1 : 0);
  const offre = etape === "question_devis";
  const offres = (conversation?.offres ?? 0) + (offre ? 1 : 0);
  const offreAu = offre ? deja + 1 : conversation?.offreAu ?? 0;
  const choix = commencee && !offre && !devisPret && projet.travaux ? [...resultat.choix.filter((c) => c !== PASSER_AU_DEVIS).slice(0, 3), PASSER_AU_DEVIS] : resultat.choix;
  await ranger([
    { r: "v", t: texte, h: quand.toISOString() },
    { r: "a", t: resultat.reponse, h: maintenant().toISOString() },
  ], { projet, offres, offreAu, refus, questions, devisPret });

  return json({ reponse: resultat.reponse, choix, projet, devisPret, conversationId: id, restants });
};

// Efface ce qui a dépassé sa durée de conservation : conversations (3 mois) et compteurs (2 jours).
export const purger = async (magasin, maintenant = new Date()) => {
  const limiteConversations = new Date(maintenant.getTime() - LIMITES.conservationJours * 86400000).toISOString().replace(/\D/g, "").slice(0, 14);
  const limiteJours = hours.parisParts(new Date(maintenant.getTime() - 2 * 86400000)).date;
  let effaces = 0;
  for (const cle of await magasin.lister("c/")) {
    if (cle.slice(2, 16) < limiteConversations) { await magasin.effacer(cle); effaces += 1; }
  }
  for (const prefixe of ["jour/", "echecs/"]) {
    for (const cle of await magasin.lister(prefixe)) {
      if (cle.slice(prefixe.length, prefixe.length + 10) < limiteJours) await magasin.effacer(cle);
    }
  }
  return effaces;
};

// Assistant du site : règles d'ouverture, limites, appel à Claude et rangement des conversations.
// Voir netlify/lib/assistant-prompt.mjs pour ce que l'assistant a le droit de dire.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import hours from "../../sitesite-template/assets/js/business-hours.js";
import { countryOf } from "./lead-geo.mjs";
import { CONSIGNES, contexte } from "./assistant-prompt.mjs";

export const LIMITES = {
  messagesParVisiteur: 10, // par jour et par navigateur ; aussi la longueur maximale d'une conversation
  messagesParAdresse: 20, // par jour et par connexion, si quelqu'un efface son navigateur
  caracteres: 500,
  reponsesAvantFermeture: 30, // au-delà, plus de nouvelle conversation ; celles en cours vont au bout
  reponsesMaxParJour: 60, // butoir absolu
  budgetSeuilNouvelles: 4.5, // dollars par mois : plus de nouvelle conversation
  budgetMois: 5, // dollars par mois : arrêt
  pannesParAdresse: 5, // par jour : au-delà, on n'essaie plus pour cette connexion
  conservationJours: 90,
};

export const MODELE = "claude-sonnet-5-6";
// Dollars par million de jetons.
const PRIX = { entree: 2, ecriture: 2.5, lecture: 0.1, sortie: 10 };
export const MAX_JETONS = 2000; // longueur maximale d'une réponse, réflexion comprise

export const coutDe = (usage) =>
  ((usage?.input_tokens ?? 0) * PRIX.entree +
    (usage?.cache_creation_input_tokens ?? 0) * PRIX.ecriture +
    (usage?.cache_read_input_tokens ?? 0) * PRIX.lecture +
    (usage?.output_tokens ?? 0) * PRIX.sortie) / 1e6;

// Coût maximal d'un appel : compté AVANT d'appeler Claude, puis remplacé par le coût réel.
export const COUT_MAX = coutDe({ cache_creation_input_tokens: 8000, output_tokens: MAX_JETONS });

const SECOURS = "Je ne peux pas répondre à cela. Pour vos travaux, utilisez « Appeler » ou « Devis ».";
const EVENEMENTS = ["appel", "rappel", "devis"];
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

// Réponses d'exemple, servies seulement sur un aperçu où aucune clé n'est installée.
const reponseExemple = (texte) => {
  if (/prix|combien|tarif|devis/i.test(texte)) return "Le devis est gratuit. Le tarif dépend de la surface, de l'état des supports et de la finition. Vous pouvez le demander avec le bouton « Devis ».";
  if (/quand|délai|delai|commencer|semaine/i.test(texte)) return "Après validation du devis, le chantier démarre généralement sous 1 à 3 semaines, selon notre planning.";
  if (/commune|intervene|venez|secteur|où/i.test(texte)) return "Nous sommes à Saint-Cyprien et nous intervenons jusqu'à Perpignan et dans les communes voisines. Dans quelle commune est votre chantier ?";
  return "Ceci est un aperçu : les vraies réponses arriveront quand la clé Anthropic sera installée.";
};

const demander = async (client, historique, systeme) => {
  const reponse = await client.beta.messages.create({
    model: MODELE,
    max_tokens: MAX_JETONS,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium" },
    system: [
      { type: "text", text: CONSIGNES, cache_control: { type: "ephemeral" } },
      { type: "text", text: systeme },
    ],
    messages: historique,
  });
  const texte = reponse.stop_reason === "refusal" ? "" : reponse.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  return { texte: texte.replace(/\*\*/g, "") || SECOURS, cout: coutDe(reponse.usage) };
};

export const handleAssistant = async (request, deps) => {
  const { env, deploy, geo, ip, magasin, creerClient, maintenant = () => new Date() } = deps;
  const production = deploy?.context === "production";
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
      ? depense < LIMITES.budgetMois
      : depense < LIMITES.budgetSeuilNouvelles && reponses < LIMITES.reponsesAvantFermeture;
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
  if (!texte || texte.length > LIMITES.caracteres) return json({ erreur: "demande" }, 400);
  const page = typeof corps.page === "string" && /^\/[a-zA-Z0-9\-_./]{0,120}$/.test(corps.page) ? corps.page : "/";
  const appareil = APPAREILS.includes(corps.appareil) ? corps.appareil : "ordinateur";

  const depense = (await magasin.lire(cles.mois))?.donnees.cout ?? 0;
  if (depense >= LIMITES.budgetMois || (!conversation && depense >= LIMITES.budgetSeuilNouvelles)) return json({ erreur: "pause" }, 503);

  // La place est réservée avant d'appeler Claude : deux demandes simultanées ne peuvent pas dépasser la limite.
  const adresse = empreinte(graine, blocAdresse(ip) || "inconnue");
  let motif = "";
  const deja = conversation ? conversation.messages.filter((m) => m.r === "v" && !m.echec).length : 0;
  const reservation = await modifier(magasin, cles.jour, jourVide, (j) => {
    if (deja >= LIMITES.messagesParVisiteur || (j.visiteurs[moi] ?? 0) >= LIMITES.messagesParVisiteur || (j.adresses[adresse] ?? 0) >= LIMITES.messagesParAdresse) motif = "limite";
    else if (j.reponses >= LIMITES.reponsesMaxParJour || (!conversation && j.reponses >= LIMITES.reponsesAvantFermeture)) motif = "pause";
    else if ((j.pannes?.[adresse] ?? 0) >= LIMITES.pannesParAdresse) motif = "pause";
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

  const id = conversation?.id ?? `${quand.toISOString().replace(/\D/g, "").slice(0, 14)}-${randomUUID()}`;
  const nouvelle = () => ({
    id, debut: quand.toISOString(), maj: quand.toISOString(), page, appareil, visiteur: moi, statut: "nouveau", clics: [], messages: [],
  });
  const ranger = (messages) => modifier(magasin, `c/${id}`, nouvelle, (c) => {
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

  // La dépense maximale est réservée avant l'appel : si la réponse se perd en route, elle reste comptée.
  const reserve = essai ? 0 : COUT_MAX;
  if (reserve) {
    const place = await modifier(magasin, cles.mois, () => ({ cout: 0 }), (m) => {
      if (m.cout + reserve > LIMITES.budgetMois) return false;
      m.cout += reserve;
      return true;
    });
    if (place.refuse) {
      await modifier(magasin, cles.jour, jourVide, rendrePlace);
      return json({ erreur: "pause" }, 503);
    }
  }

  let resultat;
  try {
    resultat = essai
      ? { texte: reponseExemple(texte), cout: 0 }
      : await demander(creerClient(cle), historique, contexte(quand, page));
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
  await ranger([
    { r: "v", t: texte, h: quand.toISOString() },
    { r: "a", t: resultat.texte, h: maintenant().toISOString() },
  ]);

  const restants = Math.max(0, Math.min(
    LIMITES.messagesParVisiteur - reservation.donnees.visiteurs[moi],
    LIMITES.messagesParAdresse - reservation.donnees.adresses[adresse],
    LIMITES.messagesParVisiteur - (deja + 1),
  ));
  return json({ reponse: resultat.texte, conversationId: id, restants });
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

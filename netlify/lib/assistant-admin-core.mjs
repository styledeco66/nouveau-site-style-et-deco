// Page privée « Messages » : connexion par mot de passe, lecture, classement, effacement et interrupteur.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import hours from "../../sitesite-template/assets/js/business-hours.js";
import { adresseValable, clePublique, desinscrire, inscrire } from "./assistant-alertes.mjs";
import { FORMAT_ID, LIMITES, blocAdresse, clesDuJour, empreinte, estActif, json, lireJson, memeOrigine, modifier, purger } from "./assistant-core.mjs";

const NOM_JETON = "assistant_session";
const DUREE_JETON = 12 * 3600;
export const LONGUEUR_MINIMALE = 16;
const ESSAIS_PAR_HEURE = 8;
const STATUTS = ["nouveau", "vu", "a-traiter"];

// Refusé : ce qu'on devine en connaissant l'entreprise, et les suites les plus courantes.
const DEVINABLE = /style|d[eé]co|peint|cyprien|perpignan|nicolas|pluchart|66750|azerty|qwerty|123456|motdepasse|password/i;
export const motDePasseSolide = (v) => v.length >= LONGUEUR_MINIMALE && new Set(v).size >= 8 && !DEVINABLE.test(v);

const hacher = (v) => createHash("sha256").update(v).digest();
const signer = (motDePasse, expire) => createHmac("sha256", motDePasse).update(`assistant-session:${expire}`).digest("hex");
const cookie = (valeur, duree) => `${NOM_JETON}=${valeur}; Path=/api/assistant-admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${duree}`;

const connecte = (request, motDePasse, maintenant) => {
  const trouve = (request.headers.get("cookie") || "").match(new RegExp(`${NOM_JETON}=(\\d+)\\.([0-9a-f]{64})`));
  if (!trouve || Number(trouve[1]) < maintenant.getTime() / 1000) return false;
  return timingSafeEqual(Buffer.from(trouve[2], "hex"), Buffer.from(signer(motDePasse, trouve[1]), "hex"));
};

const resume = (c) => ({
  id: c.id, debut: c.debut, maj: c.maj, page: c.page, appareil: c.appareil, statut: c.statut, clics: c.clics,
  question: (c.messages.find((m) => m.r === "v")?.t ?? "").slice(0, 140),
  questions: c.messages.filter((m) => m.r === "v").length,
  travaux: [c.projet?.travaux, c.projet?.commune].filter(Boolean).join(" · "),
  devisPret: Boolean(c.devisPret),
});

const EXEMPLES = [
  {
    id: "20261224101500-00000000-0000-4000-8000-000000000001", debut: "2026-12-24T09:15:00.000Z", maj: "2026-12-24T09:18:00.000Z",
    page: "/peintre-saint-cyprien/", appareil: "telephone", statut: "a-traiter", clics: ["preremplir"], devisPret: true,
    projet: { travaux: "Pose de papier peint", lieu: "Salon", commune: "Argelès-sur-Mer", surface: "environ 30 m² de murs" },
    messages: [
      { r: "v", t: "Bonjour, vous posez du papier peint à Argelès ?", h: "2026-12-24T09:15:00.000Z" },
      { r: "a", t: "Oui, nous posons et déposons du papier peint, et Argelès-sur-Mer fait partie de nos communes. S'agit-il d'une pièce ou de tout le logement ?", h: "2026-12-24T09:15:08.000Z" },
      { r: "v", t: "Juste le salon", h: "2026-12-24T09:17:00.000Z" },
      { r: "a", t: "Très bien, un salon à Argelès. Si vous le souhaitez, nous pouvons remplir ensemble votre demande de devis.", h: "2026-12-24T09:17:09.000Z" },
    ],
  },
  {
    id: "20261223173000-00000000-0000-4000-8000-000000000002", debut: "2026-12-23T16:30:00.000Z", maj: "2026-12-23T16:31:00.000Z",
    page: "/ravalement-facade-perpignan/", appareil: "ordinateur", statut: "nouveau", clics: [],
    messages: [
      { r: "v", t: "Quel est le prix au m² pour une façade ?", h: "2026-12-23T16:30:00.000Z" },
      { r: "a", t: "Nous ne donnons pas de prix au mètre carré : il dépend de l'état de la façade et de la préparation. Le devis est gratuit et détaillé.", h: "2026-12-23T16:30:07.000Z" },
    ],
  },
];

export const handleAdmin = async (request, deps) => {
  const { env, deploy, ip, magasin, maintenant = () => new Date(), envoi } = deps;
  if (request.method !== "POST") return json({ erreur: "methode" }, 405, { Allow: "POST" });
  if (!memeOrigine(request)) return json({ erreur: "origine" }, 403);
  const corps = await lireJson(request, 2000);
  if (!corps) return json({ erreur: "demande" }, 400);
  const motDePasse = String(env.ASSISTANT_MOT_DE_PASSE || "");
  const configure = motDePasseSolide(motDePasse);
  const quand = maintenant();

  // Sur un aperçu sans mot de passe : deux conversations inventées, pour voir la page. Aucune vraie donnée.
  if (!motDePasse && deploy?.context !== "production") {
    if (corps.action === "liste") return json({ essai: true, actif: true, depense: 0.12, reponses: 6, conversations: EXEMPLES.map(resume) });
    if (corps.action === "lire") {
      const exemple = EXEMPLES.find((c) => c.id === corps.id);
      return exemple ? json({ conversation: exemple }) : json({ erreur: "introuvable" }, 404);
    }
    return json({ erreur: "exemple" }, 403);
  }
  if (!configure) return json({ erreur: "mot-de-passe-absent" }, 503);

  if (corps.action === "connexion") {
    const heure = `${hours.parisParts(quand).date}T${String(hours.parisParts(quand).hour).padStart(2, "0")}`;
    const parAdresse = `echecs/${heure}-${empreinte(motDePasse, blocAdresse(ip) || "inconnue")}`;
    // L'essai est compté AVANT la comparaison : des essais simultanés ne peuvent pas dépasser la limite.
    // Pas de compteur commun à tous : un inconnu ne doit pas pouvoir bloquer l'accès de l'entreprise.
    const place = await modifier(magasin, parAdresse, () => ({ n: 0 }), (f) => {
      if (f.n >= ESSAIS_PAR_HEURE) return false;
      f.n += 1;
      return true;
    });
    if (place.refuse) return json({ erreur: "trop-d-essais" }, 429);
    const essaye = typeof corps.motDePasse === "string" ? corps.motDePasse : "";
    if (!timingSafeEqual(hacher(essaye), hacher(motDePasse))) return json({ erreur: "mot-de-passe" }, 401);
    await modifier(magasin, parAdresse, () => ({ n: 0 }), (f) => { f.n = Math.max(0, f.n - 1); });
    const expire = Math.floor(quand.getTime() / 1000) + DUREE_JETON;
    return json({ ok: true }, 200, { "Set-Cookie": cookie(`${expire}.${signer(motDePasse, expire)}`, DUREE_JETON) });
  }
  if (corps.action === "deconnexion") return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });
  if (!connecte(request, motDePasse, quand)) return json({ erreur: "connexion" }, 401);

  const fiche = typeof corps.id === "string" && FORMAT_ID.test(corps.id) ? `c/${corps.id}` : null;

  if (corps.action === "liste") {
    await purger(magasin, quand);
    const cles = (await magasin.lister("c/")).sort().reverse().slice(0, 200);
    const conversations = [];
    for (let i = 0; i < cles.length; i += 20) {
      const lot = await Promise.all(cles.slice(i, i + 20).map((cle) => magasin.lire(cle)));
      conversations.push(...lot.filter(Boolean).map((f) => resume(f.donnees)));
    }
    conversations.sort((a, b) => b.maj.localeCompare(a.maj));
    const jour = clesDuJour(quand);
    return json({
      conversations,
      actif: await estActif(magasin),
      depense: (await magasin.lire(jour.mois))?.donnees.cout ?? 0,
      budget: LIMITES.budgetMois,
      reponses: (await magasin.lire(jour.jour))?.donnees.reponses ?? 0,
      cleAlertes: await clePublique(magasin),
    });
  }
  if (corps.action === "interrupteur" && typeof corps.actif === "boolean") {
    await magasin.ecrire("reglages/interrupteur", { actif: corps.actif });
    return json({ ok: true, actif: corps.actif });
  }
  if (corps.action === "alertes" && typeof corps.actives === "boolean") {
    if (!adresseValable(corps.adresse)) return json({ erreur: "demande" }, 400);
    if (!corps.actives) await desinscrire(magasin, corps.adresse);
    const parti = corps.actives ? await inscrire(magasin, corps.adresse, { essai: corps.essai === true, envoi, maintenant: quand }) : true;
    return json({ ok: true, parti });
  }
  if (!fiche) return json({ erreur: "demande" }, 400);
  const lue = await magasin.lire(fiche);
  if (!lue) return json({ erreur: "introuvable" }, 404);
  if (corps.action === "lire") {
    const { visiteur, ...conversation } = lue.donnees;
    return json({ conversation });
  }
  if (corps.action === "statut" && STATUTS.includes(corps.statut)) {
    await modifier(magasin, fiche, () => lue.donnees, (c) => { c.statut = corps.statut; });
    return json({ ok: true });
  }
  if (corps.action === "effacer") {
    await magasin.effacer(fiche);
    return json({ ok: true });
  }
  return json({ erreur: "demande" }, 400);
};

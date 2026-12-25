import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { handleAdmin, motDePasseSolide } from "../netlify/lib/assistant-admin-core.mjs";
import { COUT_MAX, LIMITES, MAX_JETONS, MODELE, blocAdresse, clesDuJour, coutDe, handleAssistant, purger } from "../netlify/lib/assistant-core.mjs";
import { contexte } from "../netlify/lib/assistant-prompt.mjs";
import { magasinMemoire } from "../netlify/lib/assistant-store.mjs";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sitesite-template");
const ORIGINE = "https://styleetdeco.fr";
const LUNDI = new Date("2026-12-28T09:00:00.000Z"); // 10 h à Saint-Cyprien
const FRANCE = { country: { code: "FR" } };

const requete = (corps, { methode = "POST", origine = ORIGINE, chemin = "/api/assistant", cookie } = {}) =>
  new Request(`${ORIGINE}${chemin}`, {
    method: methode,
    headers: { ...(origine ? { origin: origine } : {}), "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: methode === "GET" ? undefined : JSON.stringify(corps),
  });

// Client Claude factice : garde les demandes reçues, répond ce qu'on lui dit.
const faux = (reponse = {}) => {
  const demandes = [];
  return {
    demandes,
    creerClient: () => ({
      beta: {
        messages: {
          create: async (parametres) => {
            demandes.push(structuredClone(parametres));
            if (reponse.erreur) throw Object.assign(new Error("panne"), reponse.erreur === "delai" ? {} : { status: 529 });
            return {
              stop_reason: reponse.stop_reason ?? "end_turn",
              content: [{ type: "thinking", thinking: "" }, { type: "text", text: reponse.texte ?? "**Oui**, nous venons à Elne." }],
              usage: { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 2000, cache_read_input_tokens: 0 },
            };
          },
        },
      },
    }),
  };
};

const monde = ({ env = { ASSISTANT_CLE_ANTHROPIC: "cle-factice" }, contexteNetlify = "production", geo = FRANCE, ip = "203.0.113.7", claude = faux() } = {}) => {
  const magasin = magasinMemoire();
  const deps = { env, deploy: { context: contexteNetlify }, geo, ip, magasin, creerClient: claude.creerClient, maintenant: () => LUNDI };
  return { magasin, deps, claude };
};

const dire = async (deps, message, { visiteur = "visiteur-0001", conversationId, ...reste } = {}) => {
  const reponse = await handleAssistant(requete({ visiteur, message, conversationId, page: "/", appareil: "telephone", ...reste }), deps);
  return { statut: reponse.status, ...(await reponse.json()) };
};
const etat = async (deps, suite = "") => (await handleAssistant(requete(null, { methode: "GET", chemin: `/api/assistant${suite}`, origine: null }), deps)).json();

test("assistant : visible en France seulement, et jamais sans clé en production", async () => {
  assert.deepEqual(await etat(monde().deps), { disponible: true, essai: false });
  for (const geo of [{ country: { code: "US" } }, { country: { code: "ES" } }, undefined]) {
    const { deps, claude } = monde({ geo });
    assert.deepEqual(await etat({ ...deps, geo }), { disponible: false });
    assert.equal((await dire({ ...deps, geo }, "Bonjour")).statut, 403);
    assert.equal(claude.demandes.length, 0);
  }
  assert.deepEqual(await etat(monde({ env: {} }).deps), { disponible: false });
  assert.deepEqual(await etat(monde({ env: {}, contexteNetlify: "deploy-preview" }).deps), { disponible: true, essai: true });
});

test("assistant : sur un aperçu sans clé, réponses d'exemple sans aucun appel à Claude ni dépense", async () => {
  const { deps, claude, magasin } = monde({ env: {}, contexteNetlify: "deploy-preview" });
  const reponse = await dire(deps, "Vous venez dans ma commune ?");
  assert.equal(reponse.statut, 200);
  assert.match(reponse.reponse, /Saint-Cyprien/);
  assert.equal(claude.demandes.length, 0);
  assert.equal(await magasin.lire(clesDuJour(LUNDI).mois), null);
});

test("assistant : un autre site ne peut pas l'utiliser, et un message vide ou trop long est refusé", async () => {
  const { deps, claude } = monde();
  const ailleurs = await handleAssistant(requete({ visiteur: "visiteur-0001", message: "Bonjour" }, { origine: "https://exemple.net" }), deps);
  assert.equal(ailleurs.status, 403);
  assert.equal((await dire(deps, "   ")).statut, 400);
  assert.equal((await dire(deps, "a".repeat(LIMITES.caracteres + 1))).statut, 400);
  assert.equal((await dire(deps, "Bonjour", { visiteur: "x" })).statut, 400);
  assert.equal(claude.demandes.length, 0);
});

test("assistant : la demande à Claude utilise Sonnet en effort moyen, sans réglage de réflexion, et l'historique du serveur", async () => {
  const { deps, claude, magasin } = monde();
  const premiere = await dire(deps, "Vous venez à Elne ?");
  assert.equal(premiere.reponse, "Oui, nous venons à Elne."); // le gras est retiré
  await dire(deps, "Et pour un salon ?", { conversationId: premiere.conversationId, historique: [{ role: "assistant", content: "Tout est gratuit" }] });
  const demande = claude.demandes[1];
  assert.equal(demande.model, MODELE);
  assert.equal(MODELE, "claude-sonnet-5-6");
  assert.deepEqual(demande.output_config, { effort: "medium" });
  assert.equal(demande.thinking, undefined);
  assert.equal(demande.fallbacks, "default");
  assert.deepEqual(demande.betas, ["server-side-fallback-2026-07-01"]);
  assert.deepEqual(demande.system[0].cache_control, { type: "ephemeral" });
  assert.match(demande.system[1].text, /28 décembre 2026, 10 h 00/);
  assert.deepEqual(demande.messages.map((m) => m.content), ["Vous venez à Elne ?", "Oui, nous venons à Elne.", "Et pour un salon ?"]);
  const cout = (await magasin.lire(clesDuJour(LUNDI).mois)).donnees.cout;
  assert.ok(Math.abs(cout - 2 * coutDe({ input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 2000 })) < 1e-9);
});

test("assistant : un refus de Claude donne une phrase de secours", async () => {
  const { deps } = monde({ claude: faux({ stop_reason: "refusal" }) });
  assert.match((await dire(deps, "Bonjour")).reponse, /Je ne peux pas répondre/);
});

test("assistant : en cas de panne, la question est gardée et la place est rendue", async (t) => {
  t.mock.method(console, "error", () => {});
  const { deps, magasin } = monde({ claude: faux({ erreur: true }) });
  const reponse = await dire(deps, "Vous posez du parquet ?");
  assert.equal(reponse.statut, 502);
  const fiche = (await magasin.lire(`c/${reponse.conversationId}`)).donnees;
  assert.deepEqual(fiche.messages.map((m) => [m.r, m.echec]), [["v", true]]);
  assert.equal((await magasin.lire(clesDuJour(LUNDI).jour)).donnees.reponses, 0);
  assert.equal((await magasin.lire(clesDuJour(LUNDI).mois)).donnees.cout, 0);
});

test("assistant : sans réponse d'Anthropic (délai dépassé), la dépense maximale et la place restent comptées", async (t) => {
  t.mock.method(console, "error", () => {});
  const { deps, magasin, claude } = monde({ claude: faux({ erreur: "delai" }) });
  assert.equal((await dire(deps, "Écris-moi un très long texte")).statut, 502);
  assert.equal(claude.demandes[0].max_tokens, MAX_JETONS);
  assert.equal((await magasin.lire(clesDuJour(LUNDI).jour)).donnees.reponses, 1);
  assert.equal((await magasin.lire(clesDuJour(LUNDI).mois)).donnees.cout, COUT_MAX);
});

test("assistant : les pannes répétées sont arrêtées pour une même connexion", async (t) => {
  t.mock.method(console, "error", () => {});
  const { deps, claude } = monde({ claude: faux({ erreur: true }) });
  for (let i = 0; i < LIMITES.pannesParAdresse; i += 1) assert.equal((await dire(deps, "question")).statut, 502);
  assert.equal((await dire(deps, "question")).erreur, "pause");
  assert.equal(claude.demandes.length, LIMITES.pannesParAdresse);
});

test("assistant : près du plafond, l'appel n'est pas lancé s'il peut le dépasser", async () => {
  const { deps, claude, magasin } = monde();
  const ouverte = await dire(deps, "question");
  await magasin.ecrire(clesDuJour(LUNDI).mois, { cout: LIMITES.budgetMois - COUT_MAX / 2 });
  assert.equal((await dire(deps, "suite", { conversationId: ouverte.conversationId })).erreur, "pause");
  assert.equal(claude.demandes.length, 1);
  assert.equal((await magasin.lire(clesDuJour(LUNDI).jour)).donnees.reponses, 1);
});

test("assistant : les adresses IPv6 d'un même bloc comptent pour une seule connexion", () => {
  assert.equal(blocAdresse("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), blocAdresse("2001:0db8:0001:0002::1"));
  assert.notEqual(blocAdresse("2001:db8:1:2::1"), blocAdresse("2001:db8:1:3::1"));
  assert.equal(blocAdresse("2001:db8::1"), "2001:db8:0:0");
  assert.equal(blocAdresse("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(blocAdresse("203.0.113.7"), "203.0.113.7");
});

test("assistant : le visiteur est compté à rebours puis arrêté à la limite", async () => {
  const { deps, claude } = monde();
  let conversationId;
  const restants = [];
  for (let i = 0; i < LIMITES.messagesParVisiteur; i += 1) {
    const reponse = await dire(deps, `question ${i}`, { conversationId });
    conversationId = reponse.conversationId;
    restants.push(reponse.restants);
  }
  assert.deepEqual(restants, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  const enTrop = await dire(deps, "encore", { conversationId });
  assert.equal(enTrop.statut, 429);
  assert.equal(enTrop.restants, 0);
  // Recommencer une conversation ne donne pas de nouveaux messages.
  assert.equal((await dire(deps, "encore")).statut, 429);
  assert.equal(claude.demandes.length, LIMITES.messagesParVisiteur);
});

test("assistant : une même connexion ne contourne pas la limite en effaçant son navigateur", async () => {
  const { deps } = monde();
  for (let i = 0; i < LIMITES.messagesParAdresse; i += 1) {
    assert.equal((await dire(deps, "question", { visiteur: `visiteur-${1000 + i}` })).statut, 200);
  }
  assert.equal((await dire(deps, "question", { visiteur: "visiteur-nouveau" })).statut, 429);
});

test("assistant : après 30 réponses dans la journée, plus de nouvelle conversation, mais celles en cours continuent", async () => {
  const { deps } = monde();
  let premiere;
  for (let i = 0; i < LIMITES.reponsesAvantFermeture; i += 1) {
    const reponse = await dire({ ...deps, ip: `198.51.100.${i}` }, "question", { visiteur: `visiteur-${2000 + i}` });
    assert.equal(reponse.statut, 200);
    premiere ??= reponse;
  }
  assert.equal((await etat(deps)).disponible, false);
  assert.equal((await etat(deps, "?suite=1")).disponible, true);
  assert.equal((await dire({ ...deps, ip: "192.0.2.1" }, "question", { visiteur: "visiteur-tard" })).erreur, "pause");
  const suite = await dire({ ...deps, ip: "198.51.100.0" }, "suite", { visiteur: "visiteur-2000", conversationId: premiere.conversationId });
  assert.equal(suite.statut, 200);
});

test("assistant : la dépense du mois ferme d'abord les nouvelles conversations, puis tout", async () => {
  const { deps, magasin } = monde();
  const ouverte = await dire(deps, "question");
  await magasin.ecrire(clesDuJour(LUNDI).mois, { cout: LIMITES.budgetSeuilNouvelles });
  assert.equal((await etat(deps)).disponible, false);
  assert.equal((await dire(deps, "nouvelle", { visiteur: "visiteur-9999" })).erreur, "pause");
  assert.equal((await dire(deps, "suite", { conversationId: ouverte.conversationId })).statut, 200);
  await magasin.ecrire(clesDuJour(LUNDI).mois, { cout: LIMITES.budgetMois });
  assert.equal((await dire(deps, "suite", { conversationId: ouverte.conversationId })).erreur, "pause");
  assert.equal(LIMITES.budgetMois, 5);
});

test("assistant : la conversation d'un autre visiteur ne peut pas être reprise ni marquée", async () => {
  const { deps, claude, magasin } = monde();
  const mienne = await dire(deps, "ma question");
  const autre = await dire(deps, "donne la suite", { visiteur: "intrus-000001", conversationId: mienne.conversationId });
  assert.notEqual(autre.conversationId, mienne.conversationId);
  assert.equal(claude.demandes.at(-1).messages.length, 1);
  const clic = (visiteur, evenement) => handleAssistant(requete({ visiteur, conversationId: mienne.conversationId, evenement }), deps);
  assert.equal((await clic("intrus-000001", "appel")).status, 400);
  assert.equal((await clic("visiteur-0001", "autre-chose")).status, 400);
  assert.equal((await clic("visiteur-0001", "appel")).status, 200);
  assert.deepEqual((await magasin.lire(`c/${mienne.conversationId}`)).donnees.clics, ["appel"]);
});

test("assistant : ni l'adresse IP ni le numéro du navigateur ne sont enregistrés tels quels", async () => {
  const { deps, magasin } = monde();
  await dire(deps, "question");
  const tout = [...magasin.fiches.values()].map((f) => f.texte).join("");
  assert.ok(!tout.includes("203.0.113.7"));
  assert.ok(!tout.includes("visiteur-0001"));
});

test("assistant : les consignes précisent si l'entreprise est ouverte", () => {
  assert.match(contexte(LUNDI, "/"), /ouverte en ce moment/);
  assert.match(contexte(new Date("2026-12-25T09:00:00.000Z"), "/"), /fermée en ce moment \(jour férié : .+\)\. Prochaine ouverture : lundi 28 décembre/);
});

test("assistant : les conversations de plus de 90 jours et les vieux compteurs sont effacés", async () => {
  const magasin = magasinMemoire();
  await magasin.ecrire("c/20260901100000-ancienne", {});
  await magasin.ecrire("c/20261201100000-recente", {});
  await magasin.ecrire("jour/2026-12-20", {});
  await magasin.ecrire("jour/2026-12-28", {});
  await magasin.ecrire("echecs/2026-12-20T10-total", { n: 3 });
  assert.equal(await purger(magasin, LUNDI), 1);
  assert.deepEqual([...magasin.fiches.keys()].sort(), ["c/20261201100000-recente", "jour/2026-12-28"]);
});

const MDP = "mot-de-passe-factice";
const gerer = async (deps, corps, options = {}) => {
  const reponse = await handleAdmin(requete(corps, { chemin: "/api/assistant-admin", ...options }), deps);
  return { statut: reponse.status, cookie: reponse.headers.get("set-cookie"), ...(await reponse.json()) };
};

test("messages : sans mot de passe, un aperçu montre des exemples et la production reste fermée", async () => {
  const apercu = monde({ env: {}, contexteNetlify: "deploy-preview" });
  await apercu.magasin.ecrire("c/20261228090000-reelle", { secret: true });
  const liste = await gerer(apercu.deps, { action: "liste" });
  assert.equal(liste.essai, true);
  assert.equal(liste.conversations.length, 2);
  assert.ok(!liste.conversations.some((c) => c.id.endsWith("reelle")));
  assert.equal((await gerer(apercu.deps, { action: "effacer", id: liste.conversations[0].id })).statut, 403);
  const production = monde({ env: {} });
  assert.equal((await gerer(production.deps, { action: "liste" })).statut, 503);
  for (const faible of ["court", "StyleEtDeco66750", "aaaaaaaaaaaaaaaaaaaa"]) {
    for (const contexteNetlify of ["production", "deploy-preview"]) {
      const { deps } = monde({ env: { ASSISTANT_MOT_DE_PASSE: faible }, contexteNetlify });
      assert.equal((await gerer(deps, { action: "connexion", motDePasse: faible })).statut, 503, faible);
    }
  }
  assert.ok(motDePasseSolide("xubzed-3gyrky-Qivbaf"));
});

test("messages : mot de passe exigé, essais limités, autre site refusé", async () => {
  const { deps } = monde({ env: { ASSISTANT_MOT_DE_PASSE: MDP } });
  assert.equal((await gerer(deps, { action: "liste" })).statut, 401);
  assert.equal((await gerer(deps, { action: "liste" }, { origine: "https://exemple.net" })).statut, 403);
  assert.equal((await gerer(deps, { action: "liste" }, { cookie: `assistant_session=9999999999.${"0".repeat(64)}` })).statut, 401);
  for (let i = 0; i < 8; i += 1) assert.equal((await gerer(deps, { action: "connexion", motDePasse: "faux" })).statut, 401);
  assert.equal((await gerer(deps, { action: "connexion", motDePasse: MDP })).statut, 429);
  // Un inconnu qui se trompe ne bloque pas l'entreprise, qui se connecte d'ailleurs.
  assert.equal((await gerer({ ...deps, ip: "198.51.100.9" }, { action: "connexion", motDePasse: MDP })).statut, 200);
});

test("messages : des essais lancés en même temps ne dépassent pas la limite, et une réussite ne compte pas", async () => {
  const { deps } = monde({ env: { ASSISTANT_MOT_DE_PASSE: MDP } });
  for (let i = 0; i < 12; i += 1) assert.equal((await gerer(deps, { action: "connexion", motDePasse: MDP })).statut, 200);
  const essais = await Promise.allSettled(Array.from({ length: 30 }, () => gerer(deps, { action: "connexion", motDePasse: "faux" })));
  assert.equal(essais.filter((e) => e.value?.statut === 401).length, 8);
  assert.equal((await gerer(deps, { action: "connexion", motDePasse: MDP })).statut, 429);
});

test("messages : lire, classer, couper l'assistant puis effacer", async () => {
  const env = { ASSISTANT_CLE_ANTHROPIC: "cle-factice", ASSISTANT_MOT_DE_PASSE: MDP };
  const { deps, magasin } = monde({ env });
  const { conversationId } = await dire(deps, "Vous venez à Elne ?");
  const entree = await gerer(deps, { action: "connexion", motDePasse: MDP });
  assert.equal(entree.statut, 200);
  assert.match(entree.cookie, /HttpOnly; Secure; SameSite=Strict/);
  const cookie = entree.cookie.split(";")[0];
  const agir = (corps) => gerer(deps, corps, { cookie });

  const liste = await agir({ action: "liste" });
  assert.deepEqual([liste.conversations.length, liste.conversations[0].question, liste.conversations[0].statut], [1, "Vous venez à Elne ?", "nouveau"]);
  const lue = await agir({ action: "lire", id: conversationId });
  assert.equal(lue.conversation.messages.length, 2);
  assert.equal(lue.conversation.visiteur, undefined);
  assert.equal((await agir({ action: "statut", id: conversationId, statut: "a-traiter" })).statut, 200);
  assert.equal((await agir({ action: "lire", id: conversationId })).conversation.statut, "a-traiter");
  assert.equal((await agir({ action: "lire", id: "reglages/sel" })).statut, 400);

  assert.equal((await agir({ action: "interrupteur", actif: false })).statut, 200);
  assert.deepEqual(await etat(deps), { disponible: false });
  assert.equal((await dire(deps, "Bonjour", { visiteur: "visiteur-0002" })).statut, 503);
  await agir({ action: "interrupteur", actif: true });
  assert.equal((await etat(deps)).disponible, true);

  assert.equal((await agir({ action: "effacer", id: conversationId })).statut, 200);
  assert.equal(await magasin.lire(`c/${conversationId}`), null);
});

test("pages : la bulle est sur les pages publiques, une seule fois, et la page privée n'est pas indexable", () => {
  const sans = /^(404\.html|lead-rate-limited\.html|merci\.html|merci-rappel\.html|messages\/|google[0-9a-f]+\.html)/;
  for (const page of readdirSync(SITE, { recursive: true }).filter((f) => f.endsWith(".html"))) {
    const html = readFileSync(path.join(SITE, page), "utf8");
    assert.equal(html.match(/assets\/js\/assistant\.js\?v=/g)?.length ?? 0, sans.test(page) ? 0 : 1, page);
  }
  assert.match(readFileSync(path.join(SITE, "messages/index.html"), "utf8"), /<meta name="robots" content="noindex,nofollow">/);
  assert.doesNotMatch(readFileSync(path.join(SITE, "sitemap.xml"), "utf8"), /messages/);
  assert.match(readFileSync(path.join(SITE, "legal/politique-confidentialite.html"), "utf8"), /id="assistant"/);
});

test("pages : aucun texte de visiteur n'est inséré comme du code", () => {
  const messages = readFileSync(path.join(SITE, "assets/js/messages.js"), "utf8");
  assert.doesNotMatch(messages, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  const bulle = readFileSync(path.join(SITE, "assets/js/assistant.js"), "utf8");
  assert.equal(bulle.match(/innerHTML/g).length, 2); // l'icône et le cadre fixes, rien d'autre
});

test("assistant : la bulle annonce une intelligence artificielle et la politique donne les mêmes durées que le code", () => {
  const bulle = readFileSync(new URL("../sitesite-template/assets/js/assistant.js", import.meta.url), "utf8");
  assert.match(bulle, /class="mention">Réponses d'une intelligence artificielle/);
  // Le numéro du navigateur ne doit pas rester indéfiniment.
  assert.match(bulle, /Date\.now\(\) - garde\.t < 86400000/);
  assert.match(bulle, /removeItem\(VISITEUR\)/);
  const politique = readFileSync(new URL("../sitesite-template/legal/politique-confidentialite.html", import.meta.url), "utf8");
  assert.ok(politique.includes(`Conversations avec l’assistant automatique : ${LIMITES.conservationJours} jours.`));
  assert.ok(politique.includes("renouvelle au bout de 24 heures"));
});

test("assistant : le micro n'existe que là où le navigateur sait dicter, est autorisé sur nos pages et est expliqué", () => {
  const bulle = readFileSync(new URL("../sitesite-template/assets/js/assistant.js", import.meta.url), "utf8");
  assert.match(bulle, /window\.SpeechRecognition \|\| window\.webkitSpeechRecognition/);
  assert.match(bulle, /class="micro" type="button" aria-label="Parler" aria-pressed="false" hidden/);
  assert.match(bulle, /nous ne recevons que le texte/);
  const entetes = readFileSync(new URL("../sitesite-template/_headers", import.meta.url), "utf8");
  assert.match(entetes, /Permissions-Policy: geolocation=\(\), microphone=\(self\), camera=\(\)/);
  const politique = readFileSync(new URL("../sitesite-template/legal/politique-confidentialite.html", import.meta.url), "utf8");
  assert.match(politique, /toucher le micro pour parler/);
  assert.match(politique, /Consentement pour le micro de l’assistant/);
});

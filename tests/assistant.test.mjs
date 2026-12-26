import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { handleAdmin, motDePasseSolide } from "../netlify/lib/assistant-admin-core.mjs";
import { CHAMPS_PROJET, CHOIX_OFFRE, COUT_MAX, FORME, LIMITES, MAX_JETONS, MODELE, PASSER_AU_DEVIS, blocAdresse, clesDuJour, coutDe, handleAssistant, limitesPour, mettreAuPropre, purger } from "../netlify/lib/assistant-core.mjs";
import { CONSIGNES, contexte, QUESTIONS_MAX } from "../netlify/lib/assistant-prompt.mjs";
import { SAVOIR } from "../netlify/lib/assistant-savoir.mjs";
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

const enJson = ({ reponse = "**Oui**, nous venons à Elne.", choix = ["Un salon"], projet = {}, etape = "echange" } = {}) =>
  JSON.stringify({ reponse, choix, projet: { ...Object.fromEntries(CHAMPS_PROJET.map((c) => [c, ""])), ...projet }, etape });

// Client Claude factice : garde les demandes reçues, répond ce qu'on lui dit (une suite de réponses possible).
// `ensemble` : dès la troisième, les réponses attendent que ce nombre de demandes soit atteint, comme de vrais appels simultanés.
const faux = (reponse = {}, { ensemble = 0 } = {}) => {
  const demandes = [];
  let ouvrir;
  const tousLa = new Promise((suite) => { ouvrir = suite; });
  return {
    demandes,
    creerClient: () => ({
      beta: {
        messages: {
          create: async (parametres) => {
            demandes.push(structuredClone(parametres));
            const r = Array.isArray(reponse) ? reponse[demandes.length - 1] ?? reponse.at(-1) : reponse;
            if (demandes.length === ensemble) ouvrir();
            if (ensemble && demandes.length > 2) await tousLa;
            if (r.erreur) throw Object.assign(new Error("panne"), r.erreur === "delai" ? {} : { status: 529 });
            return {
              stop_reason: r.stop_reason ?? "end_turn",
              content: [{ type: "thinking", thinking: "" }, { type: "text", text: r.texte ?? enJson(r.suite?.[demandes.length - 1]) }],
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
  assert.match(reponse.reponse, /Aperçu/);
  assert.ok(reponse.choix.length >= 2);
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
  assert.deepEqual(demande.output_config, { effort: "medium", format: { type: "json_schema", schema: FORME } });
  assert.equal(demande.thinking, undefined);
  assert.equal(demande.fallbacks, "default");
  assert.deepEqual(demande.betas, ["server-side-fallback-2026-07-01"]);
  assert.deepEqual(demande.system[0].cache_control, { type: "ephemeral" });
  assert.match(demande.system[1].text, /28 décembre 2026, 10 h 00/);
  assert.deepEqual(demande.messages.map((m) => m.content), ["Vous venez à Elne ?", "Oui, nous venons à Elne.", "Et pour un salon ?"]);
  const cout = (await magasin.lire(clesDuJour(LUNDI).mois)).donnees.cout;
  assert.ok(Math.abs(cout - 2 * coutDe({ input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 2000 })) < 1e-9);
});

test("assistant : la réponse rend des choix bornés et un résumé du projet, gardé d'un message à l'autre", async () => {
  const claude = faux({ suite: [
    { reponse: "Très bien. Dans quelle commune ?", choix: ["Elne", "Elne", "  ", "Perpignan", "Saleilles", "Toulouges", "x".repeat(90)], projet: { travaux: "Peinture intérieure", lieu: "Salon" } },
    { reponse: "C'est à côté.", choix: ["Un salon"], projet: { travaux: "Peinture intérieure", commune: "Elne" } },
  ] });
  const { deps, magasin } = monde({ claude });
  const un = await dire(deps, "Je veux repeindre mon salon");
  assert.deepEqual(un.choix, ["Elne", "Perpignan", "Saleilles", "Toulouges"]);
  const deux = await dire(deps, "Elne", { conversationId: un.conversationId });
  assert.deepEqual([deux.projet.travaux, deux.projet.lieu, deux.projet.commune], ["Peinture intérieure", "Salon", "Elne"]);
  assert.equal((await magasin.lire(`c/${un.conversationId}`)).donnees.projet.lieu, "Salon");
  const clic = await handleAssistant(requete({ visiteur: "visiteur-0001", conversationId: un.conversationId, evenement: "preremplir" }), deps);
  assert.equal(clic.status, 200);
});

test("assistant : question du devis, quelques questions après un oui, puis seulement le bouton orange", async () => {
  const projet = { travaux: "Parquet" };
  const claude = faux({ suite: [
    { projet, etape: "bouton" }, // trop tôt : rien n'a été proposé
    { projet, choix: ["Autre"], etape: "question_devis" },
    { projet, choix: ["C'est tout, merci"] }, // il dit non
    { projet, etape: "preparation" }, // il change d'avis
    { projet: { surface: "12 m²" }, etape: "bouton" },
  ] });
  const { deps, magasin } = monde({ claude });
  const un = await dire(deps, "Du parquet");
  assert.equal(un.devisPret, false);
  const suite = { conversationId: un.conversationId };
  const question = await dire(deps, "Stratifié", suite);
  assert.match(claude.demandes[1].system[1].text, /le moment de proposer la demande de devis/);
  assert.deepEqual([question.devisPret, question.choix], [false, CHOIX_OFFRE]);
  const non = await dire(deps, "Non merci", suite);
  assert.deepEqual([non.devisPret, non.choix], [false, ["C'est tout, merci", PASSER_AU_DEVIS]]);
  assert.match(claude.demandes[2].system[1].text, /ne la repose pas dans cette réponse/);
  assert.equal((await dire(deps, "Finalement oui", suite)).devisPret, false);
  const fin = await dire(deps, "12 m²", suite);
  assert.match(claude.demandes[4].system[1].text, /1 question posée, 1 encore possible/);
  assert.deepEqual([fin.devisPret, fin.projet.surface], [true, "12 m²"]);
  assert.equal((await magasin.lire(`c/${un.conversationId}`)).donnees.questions, 1);
});

test("assistant : après « encore des questions », la demande de devis revient vite, et l'échange ne traîne pas", async () => {
  const projet = { travaux: "Sol LVT" };
  const claude = faux({ suite: [{ projet }, { projet, etape: "question_devis" }, { projet }, { projet }, { projet, etape: "question_devis" }, { projet, etape: "preparation" }, { projet, etape: "preparation" }, { projet, etape: "preparation" }] });
  const { deps } = monde({ claude });
  const { conversationId } = await dire(deps, "Du LVT");
  const recus = [];
  for (const m of ["Ancien parquet", "J'ai encore des questions", "Stratifié en fait", "Nous fournissons les plinthes", "Oui", "12 m²", "Une chambre"]) recus.push(await dire(deps, m, { conversationId }));
  const consigne = (n) => claude.demandes[n].system[1].text;
  assert.match(consigne(3), /S'il précise ses travaux au lieu de poser une question.+repropose maintenant/);
  assert.match(consigne(4), /L'échange dure.+repropose maintenant/);
  assert.match(consigne(5), /Il répond à ta proposition/);
  assert.deepEqual(recus.map((r) => r.choix.includes(PASSER_AU_DEVIS)), [false, true, true, false, true, true, false]);
  // Deux questions posées : le bouton orange s'affiche même si Claude voulait en poser une troisième.
  assert.deepEqual(recus.map((r) => r.devisPret), [false, false, false, false, false, false, true]);
  assert.match(contexte(LUNDI, "/", 6, { numero: 4, offres: 1, depuisOffre: 2, refus: true }), /ne la repropose pas maintenant/);
  assert.match(contexte(LUNDI, "/", 6, { numero: 6, offres: 1, depuisOffre: 4, refus: true }), /repropose maintenant/);
  assert.match(contexte(LUNDI, "/", 6, { numero: 9, offres: 3, depuisOffre: 5 }), /ne la repropose plus/);
  assert.ok(readFileSync(path.join(SITE, "assets/js/assistant.js"), "utf8").includes(`const PASSER_AU_DEVIS = "${PASSER_AU_DEVIS}"`));
});

test("assistant : Claude sait ce qui manque, quand s'arrêter, et comment ne pas se répéter", () => {
  const complet = { travaux: "Parquet", lieu: "Chambre", etat: "Carrelage", surface: "12 m²", commune: "Perpignan", finition: "Stratifié clair" };
  assert.match(contexte(LUNDI, "/", 9, { numero: 1 }), /il manquait : travaux, lieu, etat, surface\./);
  assert.doesNotMatch(contexte(LUNDI, "/", 9, { numero: 1 }), /moment de proposer|commençaient par/);
  assert.match(contexte(LUNDI, "/", 6, { numero: 4, projet: complet }), /il manquait : rien\./);
  assert.match(contexte(LUNDI, "/", 4, { numero: 6, offres: 1, questions: QUESTIONS_MAX }), /passe à l'étape bouton/);
  assert.match(contexte(LUNDI, "/", 1, { numero: 9, offres: 1, questions: 2 }), /passe à l'étape bouton/);
  assert.match(contexte(LUNDI, "/", 6, { numero: 7, devisPret: true }), /déjà affiché/);
  assert.match(contexte(LUNDI, "/", 6, { numero: 2, reponses: ["Un ancien parquet, ça peut réserver des surprises."] }), /« Un ancien parquet, ça peut… » : commence autrement/);
  const forme = (options) => contexte(LUNDI, "/", 6, options).match(/Forme conseillée .+ : (.+)\./)?.[1];
  assert.notEqual(forme({ numero: 4, questions: 1 }), forme({ numero: 5, questions: 2 }));
  assert.equal(forme({ numero: 2 }), undefined);
});

test("assistant : le message d'accueil présente l'assistant, et Claude connaît le même texte", () => {
  const accueil = JSON.parse(readFileSync(path.join(SITE, "assets/js/assistant.js"), "utf8").match(/const ACCUEIL = (".*");/)[1]);
  assert.match(accueil, /Je suis l'assistant de Style & Déco/);
  assert.match(accueil, /question sur l'entreprise, ou un projet/);
  assert.ok(CONSIGNES.includes(`« ${accueil} »`));
  assert.match(CONSIGNES, /Ne lui demande pas ce qu'il veut rénover/);
  assert.match(CONSIGNES, /Ne dis jamais que tu ne peux parler que de travaux/);
  assert.doesNotMatch(CONSIGNES, /ne peux aider que sur ce sujet/);
});

test("assistant : ce que Claude renvoie est nettoyé, et une réponse illisible donne une phrase de secours", async () => {
  const propre = mettreAuPropre({ reponse: "**Oui**", choix: "non", projet: { travaux: "a".repeat(500), telephone: "0600000000", commune: 66 }, etape: "envoyer" });
  assert.deepEqual([propre.reponse, propre.choix, propre.etape, propre.projet.travaux.length, propre.projet.commune], ["Oui", [], "echange", 200, ""]);
  assert.deepEqual(Object.keys(propre.projet), CHAMPS_PROJET);
  assert.equal(mettreAuPropre({ reponse: "   " }), null);
  for (const reponse of [{ texte: "{\"reponse\": \"coupé" }, { stop_reason: "max_tokens" }, { stop_reason: "schema_enforcement_failed" }]) {
    const { deps } = monde({ claude: faux(reponse) });
    const recu = await dire(deps, "Bonjour");
    assert.match(recu.reponse, /Pouvez-vous me redire/);
    assert.deepEqual(recu.choix, []);
    assert.equal(recu.devisPret, false);
  }
});

test("assistant : une réponse illisible est redemandée une fois, et les deux appels sont comptés", async () => {
  const unAppel = coutDe({ input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 2000 });
  const depense = async (magasin) => (await magasin.lire(clesDuJour(LUNDI).mois)).donnees.cout;

  const rattrape = monde({ claude: faux([{ stop_reason: "schema_enforcement_failed" }, {}]) });
  assert.match((await dire(rattrape.deps, "Bonjour")).reponse, /Elne/);
  assert.equal(rattrape.claude.demandes.length, 2);
  assert.ok(Math.abs((await depense(rattrape.magasin)) - 2 * unAppel) < 1e-9);

  const coupe = monde({ claude: faux([{ texte: "{" }, { erreur: "delai" }]) });
  assert.match((await dire(coupe.deps, "Bonjour")).reponse, /Pouvez-vous me redire/);
  assert.ok(Math.abs((await depense(coupe.magasin)) - (unAppel + COUT_MAX)) < 1e-9);

  // Près du plafond, on ne redemande pas.
  const juste = monde({ claude: faux([{}, { texte: "{" }]) });
  const { conversationId } = await dire(juste.deps, "Bonjour");
  await juste.magasin.ecrire(clesDuJour(LUNDI).mois, { cout: LIMITES.budgetMois - 1.5 * COUT_MAX });
  await dire(juste.deps, "Et à Elne ?", { conversationId });
  assert.equal(juste.claude.demandes.length, 2);

  // Deux visiteurs en même temps : chaque second appel doit réserver sa place, le plafond n'est pas dépassé.
  const ensemble = monde({ claude: faux([{}, {}, { texte: "{" }], { ensemble: 4 }) });
  const premiers = [await dire(ensemble.deps, "Bonjour", { visiteur: "visiteur-0001" }), await dire(ensemble.deps, "Bonjour", { visiteur: "visiteur-0002" })];
  await ensemble.magasin.ecrire(clesDuJour(LUNDI).mois, { cout: LIMITES.budgetMois - 2.5 * COUT_MAX });
  await Promise.all(premiers.map((p, i) => dire(ensemble.deps, "Et à Elne ?", { visiteur: `visiteur-000${i + 1}`, conversationId: p.conversationId })));
  assert.equal(ensemble.claude.demandes.length, 4);
  assert.ok((await depense(ensemble.magasin)) <= LIMITES.budgetMois);
});

test("assistant : sans travaux connus, aucune demande de devis n'est proposée", async () => {
  const { deps } = monde({ claude: faux({ suite: [{ etape: "bouton" }] }) });
  assert.equal((await dire(deps, "Bonjour")).devisPret, false);
});

test("assistant : un aperçu permet plus d'essais, la production garde ses limites", () => {
  assert.equal(limitesPour({ context: "production" }), LIMITES);
  const essais = limitesPour({ context: "deploy-preview" });
  assert.ok(essais.messagesParVisiteur > LIMITES.messagesParVisiteur);
  assert.equal(essais.budgetMois, LIMITES.budgetMois);
});

test("savoir : les sujets demandés sont couverts, sans donnée privée ni formule écartée", () => {
  for (const sujet of [/airless/, /Graco Mark V/, /conditions générales/i, /50 % d'acompte/, /30 jours/, /rétractation de 14 jours/, /responsabilité civile professionnelle/i, /décennale/, /procès-verbal de réception/, /chantier laissé parfaitement propre/, /Marmorino/, /dégât des eaux/i, /Villeneuve-de-la-Raho/]) {
    assert.match(SAVOIR, sujet);
  }
  const tout = CONSIGNES.split("\n").filter((l) => !l.includes("N'emploie jamais les mots")).join("\n");
  assert.doesNotMatch(tout, /\bnett?e?s?\b|\b10 ans\b|\bdix ans\b|AXRCD|IBAN|09\/01\/2027/i);
  assert.match(CONSIGNES, /question_devis/);
  // Demandes de Nicolas (26/12) : réponses courtes, et rien qui inquiète sur les assurances.
  assert.match(CONSIGNES, /35 mots au plus/);
  assert.doesNotMatch(SAVOIR, /ne couvre|pas forcément|activités déclarées|périmètre exact/i);
});

test("pages : le résumé du projet ne remplit que le vrai formulaire de devis", () => {
  const bulle = readFileSync(path.join(SITE, "assets/js/assistant.js"), "utf8");
  assert.ok(bulle.includes('form.js-lead-form:not([data-fixed-mode]) textarea[name=details]'));
  assert.doesNotMatch(bulle, /\.submit\(|requestSubmit/); // rien n'est envoyé à la place du visiteur
  const avecFormulaire = readdirSync(SITE, { recursive: true }).filter((f) => f.endsWith(".html"))
    .filter((f) => readFileSync(path.join(SITE, f), "utf8").includes("js-formulaire"));
  assert.ok(avecFormulaire.length >= 8);
  for (const page of avecFormulaire) {
    const html = readFileSync(path.join(SITE, page), "utf8");
    assert.ok([...html.matchAll(/<form[^>]*class="js-lead-form"[^>]*>[\s\S]*?<\/form>/g)].some(([f]) => !f.split(">")[0].includes("data-fixed-mode") && f.includes('name="details"')), page);
  }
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
  assert.match(contexte(LUNDI, "/", 1), /encore envoyer 1 message\./);
  // Le délai de rappel est celui que le site annonce au même moment.
  assert.match(contexte(LUNDI, "/"), /Rappel : .+« Nous vous rappelons sous 30 minutes\. »/);
  assert.match(contexte(new Date("2026-12-25T09:00:00.000Z"), "/"), /Rappel : .+« Nous vous recontacterons lundi à partir de 8 h\. »/);
  assert.match(CONSIGNES, /Ne donne jamais le numéro sans proposer aussi « Être rappelé »/);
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

test("bulle : son arrivée se joue une fois par visite, au premier défilement, sans décaler la page ni gêner qui réduit les animations", () => {
  const bulle = readFileSync(path.join(SITE, "assets/js/assistant.js"), "utf8");
  assert.match(bulle, /addEventListener\("scroll", partir, \{ once: true, passive: true \}\)/);
  assert.match(bulle, /const aArriver = \(\) => !lire\("sessionStorage", ARRIVEE\) && !etat\.messages\.length && .+ && !calme\.matches;/);
  const images = bulle.slice(bulle.indexOf("vol = lanceur.animate(["), bulle.indexOf("], { duration: 1300 })"));
  assert.match(images, /transform: "none"/);
  assert.doesNotMatch(images, /width|height:|margin|top:|left:/); // seulement transparence et mouvement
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
  // Rien ne part tout seul : le visiteur envoie, et la politique le dit.
  assert.match(bulle, /reco\.continuous = true/);
  assert.match(politique, /seulement quand vous l’envoyez/);
  assert.ok(bulle.includes(`const MAX = ${LIMITES.caracteres};`));
  assert.doesNotMatch(bulle, /\["a_preciser"/);
  assert.match(politique, /toucher le micro pour parler/);
  assert.match(politique, /Consentement pour le micro de l’assistant/);
});

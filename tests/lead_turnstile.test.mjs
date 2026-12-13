// Cloudflare Turnstile : vérification côté serveur, avant tout envoi ; production inchangée tant que le mode n'est pas activé.
import test from "node:test";
import assert from "node:assert/strict";
import { handleLead } from "../netlify/functions/lead.mjs";
import { TURNSTILE_VERIFY_URL, TURNSTILE_TEST_SECRET_PASS, evaluateTurnstile, verifyTurnstile, resetSeenTokens, isTestSecret } from "../netlify/lib/lead-turnstile.mjs";

const NOW = () => new Date("2026-12-03T10:00:00+01:00");
const PROD = "https://styleetdeco.fr";
const PREVIEW = "https://deploy-preview-88--iridescent-twilight-cce7df.netlify.app";
const ENV = { RESEND_API_KEY: "re_test_factice", LEAD_TO_EMAIL: "pro@example.test", LEAD_FROM_EMAIL: "Style <devis@example.test>", LEAD_QUARANTINE_EMAIL: "tri@example.test" };
const TOKEN = "TOKEN-FACTICE-0123456789";
const devis = { "form-name": "lead_contact", submission_id: "ts-test-0001-abcd", name: "Marie Exemple-Durand", phone: "06 12 34 56 78", email: "marie.exemple@example.com", city: "Perpignan", details: "Bonjour,\nsalon-séjour de 38 m²\n\n- murs et plafonds", lead_priority: "STANDARD", "bot-field": "" };
const rappel = { "form-name": "lead_perpignan", submission_id: "ts-test-0002-abcd", name: "Claire", phone: "07 12 34 56 78", lead_priority: "RAPPEL_30_MIN", "bot-field": "" };
const request = (body, origin) => new Request(`${origin}/.netlify/functions/lead`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });
// Cloudflare simulé : { reponse } = corps JSON, { statut } ou { panne: true }.
const bon = (action = "formulaire-site", hostname = "styleetdeco.fr") => ({ success: true, hostname, action });
const makeFetch = (cloudflare = {}) => {
  const calls = { resend: [], cloudflare: [] };
  const widgetAction = cloudflare.widgetAction || "formulaire-site";
  const fetchImpl = async (url, init) => {
    if (String(url) === TURNSTILE_VERIFY_URL) {
      calls.cloudflare.push({ ...Object.fromEntries(new URLSearchParams(init.body)), __action: widgetAction });
      if (cloudflare.panne) throw new Error("réseau coupé");
      const par_defaut = bon(calls.cloudflare.at(-1).__action);
      return new Response(JSON.stringify(cloudflare.reponse || par_defaut), { status: cloudflare.statut || 200 });
    }
    calls.resend.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return new Response(JSON.stringify({ id: "x" }), { status: 200 });
  };
  return { fetchImpl, calls };
};
const run = async (body, { env = {}, origin = PROD, deploy = { context: "production" }, cloudflare = {} } = {}) => {
  const widgetAction = "formulaire-site";
  const { fetchImpl, calls } = makeFetch({ widgetAction, ...cloudflare });
  const response = await handleLead(request(body, origin), { env: { ...ENV, ...env }, fetchImpl, now: NOW, deploy, sleep: async () => {} });
  return { response, calls };
};
const t = (name, fn) => test(name, async () => { resetSeenTokens(); await fn(); });
const noop = { warn() {}, error() {} };
const enforce = { LEAD_TURNSTILE_MODE: "enforce", LEAD_TURNSTILE_SECRET: "secret-de-production-factice" };
const subjectOf = (calls) => calls.resend[0].body.subject;

t("production, mode par défaut (off) : aucun appel à Cloudflare, comportement inchangé même sans jeton", async () => {
  const { response, calls } = await run(devis);
  assert.equal(response.status, 200); assert.equal(calls.cloudflare.length, 0); assert.ok(calls.resend.length >= 1);
  assert.equal(calls.resend[0].body.headers, undefined, "aucun en-tête ajouté tant que rien n'est activé");
});

t("enforce : jeton valide → la demande est traitée normalement (devis et rappel), secret et jeton seuls transmis", async () => {
  for (const body of [devis, rappel]) {
    resetSeenTokens();
    const { response, calls } = await run({ ...body, turnstile_token: TOKEN }, { env: enforce });
    assert.equal(response.status, 200); assert.equal(calls.cloudflare.length, 1); assert.equal(calls.cloudflare[0].response, TOKEN);
    assert.equal(calls.cloudflare[0].secret, "secret-de-production-factice"); assert.ok(calls.resend.length >= 1);
    assert.deepEqual(Object.keys(calls.cloudflare[0]).filter((k) => k !== "__action").sort(), ["response", "secret"]);
    assert.ok(!(await response.clone().json()).held);
  }
});

t("enforce : robot qui appelle directement la fonction sans jeton → refus, aucun envoi, aucun appel Cloudflare", async () => {
  for (const body of [devis, rappel, { ...devis, turnstile_token: "" }, { ...devis, turnstile_token: "court" }, { ...devis, turnstile_token: 12345678901 }]) {
    const { response, calls } = await run(body, { env: enforce });
    assert.equal(response.status, 403); assert.equal((await response.json()).error, "robot_check_missing");
    assert.equal(calls.resend.length, 0); assert.equal(calls.cloudflare.length, 0);
  }
});

t("l'option « jeton absent = quarantaine » n'existe plus : une variable de ce nom n'affaiblit rien", async () => {
  const { response, calls } = await run(devis, { env: { ...enforce, LEAD_TURNSTILE_MISSING: "quarantine" } });
  assert.equal(response.status, 403); assert.equal(calls.resend.length, 0);
});

t("enforce : jeton invalide, expiré ou déjà utilisé → refus, aucun envoi", async () => {
  for (const code of ["invalid-input-response", "timeout-or-duplicate", "bad-request"]) {
    resetSeenTokens();
    const { response, calls } = await run({ ...devis, turnstile_token: TOKEN }, { env: enforce, cloudflare: { reponse: { success: false, "error-codes": [code] } } });
    assert.equal(response.status, 403, code); assert.equal((await response.json()).error, "robot_check_failed"); assert.equal(calls.resend.length, 0);
  }
});

t("jeton émis pour un autre domaine ou une autre action → refus, aucun envoi", async () => {
  const autreDomaine = await run({ ...devis, turnstile_token: TOKEN }, { env: enforce, cloudflare: { reponse: bon("formulaire-site", "site-pirate.example") } });
  assert.equal(autreDomaine.response.status, 403); assert.equal(autreDomaine.calls.resend.length, 0);
  resetSeenTokens();
  const autreAction = await run({ ...devis, turnstile_token: TOKEN }, { env: enforce, cloudflare: { reponse: bon("autre-formulaire") } });
  assert.equal(autreAction.response.status, 403); assert.equal(autreAction.calls.resend.length, 0);
  resetSeenTokens();
  const sansAction = await run({ ...devis, turnstile_token: TOKEN }, { env: enforce, cloudflare: { reponse: { success: true, hostname: "styleetdeco.fr" } } });
  assert.equal(sansAction.response.status, 403);
  resetSeenTokens();
  const www = await run({ ...rappel, turnstile_token: TOKEN }, { env: enforce, cloudflare: { reponse: bon("formulaire-site", "www.styleetdeco.fr") } });
  assert.equal(www.response.status, 200);
  resetSeenTokens();
  const supplementaire = await run({ ...devis, turnstile_token: TOKEN }, { env: { ...enforce, LEAD_TURNSTILE_HOSTNAMES: "nouveau.example" }, cloudflare: { reponse: bon("formulaire-site", "nouveau.example") } });
  assert.equal(supplementaire.response.status, 200);
});

t("réutilisation d'un même jeton : la deuxième tentative est refusée (Cloudflare, et cette instance dès qu'elle l'a vu)", async () => {
  let used = false;
  const fetchImpl = async (url) => {
    if (String(url) === TURNSTILE_VERIFY_URL) { const ok = !used; used = true; return new Response(JSON.stringify(ok ? bon() : { success: false, "error-codes": ["timeout-or-duplicate"] })); }
    return new Response(JSON.stringify({ id: "x" }), { status: 200 });
  };
  const opts = { env: { ...ENV, ...enforce }, fetchImpl, now: NOW, deploy: { context: "production" }, sleep: async () => {} };
  const first = await handleLead(request({ ...devis, turnstile_token: TOKEN }, PROD), opts);
  const second = await handleLead(request({ ...devis, submission_id: "ts-test-0009-abcd", turnstile_token: TOKEN }, PROD), opts);
  assert.equal(first.status, 200); assert.equal(second.status, 403);
});

t("utilisations SIMULTANÉES d'un même jeton : une seule passe, l'autre est refusée avant tout envoi", async () => {
  const { fetchImpl, calls } = makeFetch();
  const opts = { env: { ...ENV, ...enforce }, fetchImpl, now: NOW, deploy: { context: "production" }, sleep: async () => {} };
  const reponses = await Promise.all([1, 2, 3, 4].map((n) => handleLead(request({ ...devis, submission_id: `ts-test-1${n}-abcdefgh`, turnstile_token: TOKEN }, PROD), opts)));
  assert.deepEqual(reponses.map((r) => r.status).sort(), [200, 403, 403, 403]);
  assert.equal(calls.cloudflare.length, 1, "un seul appel à Cloudflare pour un jeton");
});

t("tentatives répétées et déduplication : une même demande renvoyée avec un NOUVEAU jeton ne produit qu'un seul envoi côté messagerie (même clé d'idempotence)", async () => {
  const { fetchImpl, calls } = makeFetch();
  const opts = { env: { ...ENV, ...enforce }, fetchImpl, now: NOW, deploy: { context: "production" }, sleep: async () => {} };
  await handleLead(request({ ...devis, turnstile_token: "JETON-UN-0123456789" }, PROD), opts);
  await handleLead(request({ ...devis, turnstile_token: "JETON-DEUX-0123456789" }, PROD), opts);
  assert.equal(calls.cloudflare.length, 2);
  assert.equal(calls.resend.length, 2);
  const key = (c) => c.headers["Idempotency-Key"] || c.headers["idempotency-key"];
  assert.ok(key(calls.resend[0]), "clé d'idempotence présente");
  assert.equal(key(calls.resend[0]), key(calls.resend[1]), "même clé : Resend n'enverra qu'un seul courriel");
});

t("service indisponible (panne, délai, 5xx, secret refusé ou absent) : jamais de refus, quarantaine avec motif, NON comptée comme conversion (held)", async () => {
  const cas = [{ panne: true }, { statut: 500, reponse: {} }, { reponse: { success: false, "error-codes": ["internal-error"] } }, { reponse: { success: false, "error-codes": ["invalid-input-secret"] } }];
  for (const cloudflare of cas) {
    resetSeenTokens();
    const { response, calls } = await run({ ...devis, turnstile_token: TOKEN }, { env: enforce, cloudflare });
    assert.equal(response.status, 200, JSON.stringify(cloudflare));
    assert.equal((await response.json()).held, true);
    assert.equal(calls.resend.length, 1); assert.deepEqual(calls.resend[0].body.to, ["pro@example.test"], "panne : la demande reste dans la boîte habituelle");
    assert.ok(subjectOf(calls).startsWith("[À CONFIRMER] "));
  }
  const sansSecret = await run({ ...devis, turnstile_token: TOKEN }, { env: { LEAD_TURNSTILE_MODE: "enforce" } });
  assert.equal(sansSecret.response.status, 200); assert.ok(subjectOf(sansSecret.calls).startsWith("[À CONFIRMER] ")); assert.equal((await sansSecret.response.json()).held, true);
});

t("mauvaise configuration : jamais de désactivation silencieuse (mode mal écrit, clé de test en production)", async () => {
  const faute = await run({ ...devis, turnstile_token: TOKEN }, { env: { LEAD_TURNSTILE_MODE: "enforced", LEAD_TURNSTILE_SECRET: "s" } });
  assert.equal(faute.response.status, 200); assert.ok(subjectOf(faute.calls).startsWith("[À CONFIRMER] ")); assert.equal(faute.calls.cloudflare.length, 0);
  assert.ok(faute.calls.resend[0].body.text.includes("turnstile_mode_invalide"));
  for (const secret of ["1x0000000000000000000000000000000AA", "2x0000000000000000000000000000000AA", "3x0000000000000000000000000000000AA"]) {
    resetSeenTokens();
    const test_en_prod = await run({ ...devis, turnstile_token: TOKEN }, { env: { LEAD_TURNSTILE_MODE: "enforce", LEAD_TURNSTILE_SECRET: secret } });
    assert.equal(test_en_prod.calls.cloudflare.length, 0, "une clé de test n'est jamais présentée à Cloudflare en production");
    assert.ok(subjectOf(test_en_prod.calls).startsWith("[À CONFIRMER] ")); assert.ok(test_en_prod.calls.resend[0].body.text.includes("test_secret_in_production"));
  }
  assert.ok(isTestSecret("1x0000000000000000000000000000000AA") && !isTestSecret("0x4AAAAAAAreel-secret"));
});

t("observe : vérifie et journalise sans jamais refuser ni modifier la demande ; en-tête invisible d'observation", async () => {
  const logs = []; const original = console.warn; console.warn = (...a) => logs.push(a.join(" "));
  try {
    const sans = await run(devis, { env: { LEAD_TURNSTILE_MODE: "observe", LEAD_TURNSTILE_SECRET: "s" } });
    const faux = await run({ ...devis, turnstile_token: TOKEN }, { env: { LEAD_TURNSTILE_MODE: "observe", LEAD_TURNSTILE_SECRET: "s" }, cloudflare: { reponse: { success: false, "error-codes": ["invalid-input-response"] } } });
    assert.equal(sans.response.status, 200); assert.equal(faux.response.status, 200);
    assert.ok(!subjectOf(sans.calls).startsWith("[À VÉRIFIER]"), "l'observation ne change pas le traitement");
    assert.equal(sans.calls.resend[0].body.headers["X-Lead-Check"], "turnstile=missing; geo=inconnu; geo_mode=off");
    assert.equal(faux.calls.resend[0].body.headers["X-Lead-Check"], "turnstile=rejected:invalid-input-response; geo=inconnu; geo_mode=off");
  } finally { console.warn = original; }
  assert.ok(logs.some((l) => l.includes("anti-robot missing")) && logs.some((l) => l.includes("anti-robot rejected")));
});

t("un pays inconnu ne dispense JAMAIS de la vérification anti-robot", async () => {
  const { fetchImpl, calls } = makeFetch();
  const opts = { env: { ...ENV, ...enforce, LEAD_GEO_MODE: "enforce" }, fetchImpl, now: NOW, deploy: { context: "production" }, sleep: async () => {}, geo: null };
  const sans = await handleLead(request(devis, PROD), opts);
  assert.equal(sans.status, 403); assert.equal((await sans.json()).error, "robot_check_missing"); assert.equal(calls.resend.length, 0);
  const avec = await handleLead(request({ ...devis, turnstile_token: TOKEN }, PROD), opts);
  assert.equal(avec.status, 200);
  assert.equal(calls.resend[0].body.headers["X-Lead-Check"], "turnstile=valide; geo=inconnu; geo_mode=enforce");
});

t("aperçu Netlify : enforce avec la clé de test, quoi que contienne l'environnement ; jeton factice accepté, sans jeton refusé", async () => {
  const ok = await run({ ...devis, turnstile_token: "XXXX.DUMMY.TOKEN.XXXX" }, { origin: PREVIEW, deploy: { context: "deploy-preview" }, env: { LEAD_TURNSTILE_SECRET: "secret-de-production-copie-par-erreur" }, cloudflare: { reponse: { success: true, hostname: "example.com" } } });
  assert.equal(ok.response.status, 200); assert.equal(ok.response.headers.get("x-lead-mode"), "demonstration");
  assert.equal(ok.calls.cloudflare[0].secret, TURNSTILE_TEST_SECRET_PASS, "le vrai secret n'est jamais utilisé en aperçu"); assert.equal(ok.calls.resend.length, 0);
  const ko = await run(devis, { origin: PREVIEW, deploy: { context: "deploy-preview" } });
  assert.equal(ko.response.status, 403);
});

t("l'ordre des contrôles : champs invalides et honeypot sont refusés avant tout appel à Cloudflare", async () => {
  for (const body of [{ ...devis, phone: "abc", turnstile_token: TOKEN }, { ...devis, "bot-field": "x", turnstile_token: TOKEN }]) {
    const { response, calls } = await run(body, { env: enforce });
    assert.equal(response.status, 400); assert.equal(calls.cloudflare.length, 0);
  }
});

t("verifyTurnstile : jeton envoyé en formulaire à l'adresse officielle, aucune donnée personnelle transmise", async () => {
  const { fetchImpl, calls } = makeFetch();
  const r = await verifyTurnstile({ token: TOKEN, secret: "s", fetchImpl, expectedAction: "formulaire-site" });
  assert.equal(r.result, "valid"); assert.deepEqual(Object.keys(calls.cloudflare[0]).filter((k) => k !== "__action").sort(), ["response", "secret"]);
});

t("evaluateTurnstile : mode vide = off en production, enforce en aperçu ; valeur non reconnue = invalide (jamais off)", async () => {
  assert.equal((await evaluateTurnstile({ env: {}, preview: false, token: "", fetchImpl: makeFetch().fetchImpl, log: noop })).mode, "off");
  assert.equal((await evaluateTurnstile({ env: { LEAD_TURNSTILE_MODE: "x" }, preview: false, token: "", fetchImpl: makeFetch().fetchImpl, log: noop })).mode, "invalid");
  assert.equal((await evaluateTurnstile({ env: {}, preview: true, token: "", fetchImpl: makeFetch().fetchImpl, log: noop })).mode, "enforce");
});

t("aperçu : le jeton factice de la clé de test (toujours le même) peut être présenté plusieurs fois ; en production le même jeton ne passe qu'une fois", async () => {
  for (let i = 0; i < 3; i++) {
    const ok = await run({ ...devis, submission_id: `ts-test-2${i}-abcdefgh`, turnstile_token: "XXXX.DUMMY.TOKEN.XXXX" }, { origin: PREVIEW, deploy: { context: "deploy-preview" }, cloudflare: { reponse: { success: true, hostname: "example.com" } } });
    assert.equal(ok.response.status, 200, `essai ${i + 1}`);
  }
  const un = await run({ ...devis, turnstile_token: TOKEN }, { env: enforce });
  const deux = await run({ ...devis, submission_id: "ts-test-2z-abcdefgh", turnstile_token: TOKEN }, { env: enforce });
  assert.equal(un.response.status, 200); assert.equal(deux.response.status, 403);
});

t("le visiteur peut passer du mode rappel au mode devis après l'affichage du contrôle : la même action reste valable (jamais de faux refus)", async () => {
  for (const body of [devis, rappel]) {
    resetSeenTokens();
    const { response } = await run({ ...body, turnstile_token: TOKEN }, { env: enforce });
    assert.equal(response.status, 200);
  }
});

const retenue = { LEAD_TURNSTILE_MODE: "quarantine", LEAD_TURNSTILE_SECRET: "secret-de-production-factice", LEAD_CLIENT_CONFIRMATIONS: "on", LEAD_SCHEDULED_REMINDERS: "on" };

t("quarantine : jeton valide → demande normale, ni marque ni « held » (rappel et devis)", async () => {
  for (const body of [rappel, devis]) {
    resetSeenTokens();
    const { response, calls } = await run({ ...body, turnstile_token: TOKEN }, { env: retenue });
    assert.equal(response.status, 200);
    assert.ok(!(await response.clone().json()).held);
    assert.doesNotMatch(subjectOf(calls), /À VÉRIFIER/);
    assert.match(calls.resend[0].body.headers["X-Lead-Check"], /turnstile=valide/);
  }
});

const refuse = { reponse: { success: false, "error-codes": ["invalid-input-response"] } };
const demarchage = "Bonjour, nous sommes une agence web : référencement SEO et audit gratuit de votre site.";
const NUIT = () => new Date("2026-12-03T23:00:00+01:00");
const envoyer = async (body, { pays = "FR", now = NUIT, cloudflare = {}, env = retenue } = {}) => {
  resetSeenTokens();
  const { fetchImpl, calls } = makeFetch(cloudflare);
  const geo = pays ? { country: { code: pays } } : null;
  const response = await handleLead(request(body, PROD), { env: { ...ENV, ...env }, fetchImpl, now, geo, deploy: { context: "production" }, sleep: async () => {} });
  return { calls, data: await response.json(), status: response.status };
};
const nuitRappel = { ...rappel, email: "tiers@example.com" };

// Mise de côté = un seul e-mail vers la quarantaine : aucune alerte dans la boîte, aucun rappel programmé, rien au tiers, non compté.
const assertDeCote = ({ calls, data, status }) => {
  assert.equal(status, 200); assert.equal(data.held, true);
  assert.equal(calls.resend.length, 1);
  assert.deepEqual(calls.resend[0].body.to, ["tri@example.test"]);
  assert.equal(calls.resend[0].body.scheduled_at, undefined);
  assert.match(subjectOf(calls), /^\[À VÉRIFIER\] /);
};

t("de côté : sans contrôle réussi depuis un pays non attendu (jeton absent ou refusé)", async () => {
  const pk = await envoyer(nuitRappel, { pays: "PK" });
  assertDeCote(pk);
  assert.match(pk.calls.resend[0].body.text, /turnstile_missing, pays_PK/);
  assertDeCote(await envoyer({ ...nuitRappel, turnstile_token: TOKEN }, { pays: "US", cloudflare: refuse }));
});

t("de côté : démarchage, même depuis la France avec un contrôle réussi", async () => {
  assertDeCote(await envoyer({ ...nuitRappel, details: demarchage, turnstile_token: TOKEN }));
});

t("de côté : une campagne connue reste reconnue quand le nom, l'adresse et le texte changent", async () => {
  const variantes = [
    { name: "Alan Exemple", email: "a@example.com", details: "Test it yourself: https://amazingleadgen.com and we call you." },
    { name: "Justine Exemple", email: "hello@boostleadgen.com", details: "Peinture : devis mur façade chantier." },
    { name: "Arlen Exemple", email: "b@example.com", details: "If I were a real customer, how fast would I get a call back?" },
    { name: "Marco Exemple", email: "c@example.com", phone: "210 210 2101", details: "Hello, peinture." },
  ];
  for (const variante of variantes) assertDeCote(await envoyer({ ...nuitRappel, ...variante, turnstile_token: TOKEN }));
});

t("à confirmer : contrôle non réussi depuis la France, l'Espagne ou un pays inconnu → boîte habituelle, rappel maintenu, rien au tiers", async () => {
  for (const pays of ["FR", "ES", ""]) {
    const { calls, data } = await envoyer(nuitRappel, { pays });
    assert.equal(data.held, true);
    assert.equal(calls.resend.length, 2);
    for (const call of calls.resend) {
      assert.deepEqual(call.body.to, ["pro@example.test"]);
      assert.match(call.body.subject, /^\[À CONFIRMER\] /);
    }
    assert.ok(calls.resend[1].body.scheduled_at, "le second envoi est le rappel programmé");
  }
});

t("client à l'étranger qui réussit le contrôle : traité normalement (alerte, rappel, confirmation)", async () => {
  const { calls, data } = await envoyer({ ...nuitRappel, turnstile_token: TOKEN }, { pays: "NL" });
  assert.ok(!data.held);
  assert.equal(calls.resend.length, 3);
  assert.ok(calls.resend.every((call) => !/À (VÉRIFIER|CONFIRMER)/.test(call.body.subject)));
});

t("devis à confirmer : le message ne parle pas de quarantaine ; devis de côté : il le dit", async () => {
  const doute = await envoyer(devis, { pays: "FR" });
  assert.match(doute.calls.resend[0].body.text, /À confirmer au téléphone/);
  assert.doesNotMatch(doute.calls.resend[0].body.text + doute.calls.resend[0].body.html, /quarantaine/i);
  const cote = await envoyer(devis, { pays: "RU" });
  assert.match(cote.calls.resend[0].body.text, /QUARANTAINE/);
});

t("retour en observation : un pays non attendu sans jeton n'est plus mis de côté", async () => {
  const { calls, data } = await envoyer(nuitRappel, { pays: "US", env: { ...retenue, LEAD_TURNSTILE_MODE: "observe" } });
  assert.ok(!data.held);
  // En observation, rien ne change par rapport à aujourd'hui : alerte dans la boîte habituelle, sans marque.
  assert.deepEqual(calls.resend[0].body.to, ["pro@example.test"]);
  assert.doesNotMatch(subjectOf(calls), /À (VÉRIFIER|CONFIRMER)/);
});

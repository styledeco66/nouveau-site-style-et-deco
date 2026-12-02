// Cloudflare Turnstile : vérification côté serveur, avant tout envoi ; production inchangée tant que le mode n'est pas activé.
import test from "node:test";
import assert from "node:assert/strict";
import { handleLead } from "../netlify/functions/lead.mjs";
import { TURNSTILE_VERIFY_URL, TURNSTILE_TEST_SECRET_PASS, evaluateTurnstile, verifyTurnstile } from "../netlify/lib/lead-turnstile.mjs";

const NOW = () => new Date("2026-12-03T10:00:00+01:00");
const PROD = "https://styleetdeco.fr";
const PREVIEW = "https://deploy-preview-88--iridescent-twilight-cce7df.netlify.app";
const ENV = { RESEND_API_KEY: "re_test_factice", LEAD_TO_EMAIL: "pro@example.test", LEAD_FROM_EMAIL: "Style <devis@example.test>", LEAD_QUARANTINE_EMAIL: "tri@example.test" };
const TOKEN = "TOKEN-FACTICE-0123456789";
const devis = { "form-name": "lead_contact", submission_id: "ts-test-0001-abcd", name: "Marie Exemple-Durand", phone: "06 12 34 56 78", email: "marie.exemple@example.com", city: "Perpignan", details: "Bonjour,\nsalon-séjour de 38 m²\n\n- murs et plafonds", lead_priority: "STANDARD", "bot-field": "" };
const rappel = { "form-name": "lead_perpignan", submission_id: "ts-test-0002-abcd", name: "Claire", phone: "07 12 34 56 78", lead_priority: "RAPPEL_30_MIN", "bot-field": "" };
const request = (body, origin) => new Request(`${origin}/.netlify/functions/lead`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });
// Cloudflare simulé : { reponse } = corps JSON, { statut } ou { panne: true }.
const makeFetch = (cloudflare = { reponse: { success: true } }) => {
  const calls = { resend: [], cloudflare: [] };
  const fetchImpl = async (url, init) => {
    if (String(url) === TURNSTILE_VERIFY_URL) {
      calls.cloudflare.push(Object.fromEntries(new URLSearchParams(init.body)));
      if (cloudflare.panne) throw new Error("réseau coupé");
      return new Response(JSON.stringify(cloudflare.reponse || {}), { status: cloudflare.statut || 200 });
    }
    calls.resend.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: "x" }), { status: 200 });
  };
  return { fetchImpl, calls };
};
const run = async (body, { env = {}, origin = PROD, deploy = { context: "production" }, cloudflare } = {}) => {
  const { fetchImpl, calls } = makeFetch(cloudflare);
  const response = await handleLead(request(body, origin), { env: { ...ENV, ...env }, fetchImpl, now: NOW, deploy, sleep: async () => {} });
  return { response, calls };
};
const enforce = { LEAD_TURNSTILE_MODE: "enforce", LEAD_TURNSTILE_SECRET: "secret-de-production-factice" };

test("production, mode par défaut (off) : aucun appel à Cloudflare, comportement inchangé même sans jeton", async () => {
  const { response, calls } = await run(devis);
  assert.equal(response.status, 200); assert.equal(calls.cloudflare.length, 0); assert.ok(calls.resend.length >= 1);
});

test("enforce : jeton valide → la demande est traitée normalement (devis et rappel)", async () => {
  for (const body of [devis, rappel]) {
    const { response, calls } = await run({ ...body, turnstile_token: TOKEN }, { env: enforce });
    assert.equal(response.status, 200); assert.equal(calls.cloudflare.length, 1); assert.equal(calls.cloudflare[0].response, TOKEN);
    assert.equal(calls.cloudflare[0].secret, "secret-de-production-factice"); assert.ok(calls.resend.length >= 1);
  }
});

test("enforce : robot qui appelle directement la fonction sans jeton → refus, aucun envoi, aucun appel Cloudflare", async () => {
  for (const body of [devis, rappel, { ...devis, turnstile_token: "" }, { ...devis, turnstile_token: "court" }, { ...devis, turnstile_token: 12345678901 }]) {
    const { response, calls } = await run(body, { env: enforce });
    assert.equal(response.status, 403); assert.equal((await response.json()).error, "robot_check_missing");
    assert.equal(calls.resend.length, 0); assert.equal(calls.cloudflare.length, 0);
  }
});

test("enforce : jeton invalide, expiré ou déjà utilisé → refus, aucun envoi", async () => {
  for (const code of ["invalid-input-response", "timeout-or-duplicate", "bad-request"]) {
    const { response, calls } = await run({ ...devis, turnstile_token: TOKEN }, { env: enforce, cloudflare: { reponse: { success: false, "error-codes": [code] } } });
    assert.equal(response.status, 403, code); assert.equal((await response.json()).error, "robot_check_failed"); assert.equal(calls.resend.length, 0);
  }
});

test("réutilisation d'un même jeton : la deuxième tentative est refusée par Cloudflare, donc par nous", async () => {
  let used = false;
  const fetchImpl = async (url, init) => {
    if (String(url) === TURNSTILE_VERIFY_URL) { const ok = !used; used = true; return new Response(JSON.stringify(ok ? { success: true } : { success: false, "error-codes": ["timeout-or-duplicate"] })); }
    return new Response(JSON.stringify({ id: "x" }), { status: 200 });
  };
  const opts = { env: { ...ENV, ...enforce }, fetchImpl, now: NOW, deploy: { context: "production" }, sleep: async () => {} };
  const first = await handleLead(request({ ...devis, turnstile_token: TOKEN }, PROD), opts);
  const second = await handleLead(request({ ...devis, submission_id: "ts-test-0009-abcd", turnstile_token: TOKEN }, PROD), opts);
  assert.equal(first.status, 200); assert.equal(second.status, 403);
});

test("service indisponible (panne, délai, 5xx, secret refusé ou absent) : jamais de refus du visiteur, la demande part en quarantaine avec le motif", async () => {
  const cas = [{ panne: true }, { statut: 500, reponse: {} }, { reponse: { success: false, "error-codes": ["internal-error"] } }, { reponse: { success: false, "error-codes": ["invalid-input-secret"] } }];
  for (const cloudflare of cas) {
    const { response, calls } = await run({ ...devis, turnstile_token: TOKEN }, { env: enforce, cloudflare });
    assert.equal(response.status, 200, JSON.stringify(cloudflare));
    assert.equal(calls.resend.length, 1); assert.deepEqual(calls.resend[0].body.to, ["tri@example.test"]);
    assert.ok(calls.resend[0].body.subject.startsWith("[À VÉRIFIER] "));
  }
  const sansSecret = await run({ ...devis, turnstile_token: TOKEN }, { env: { LEAD_TURNSTILE_MODE: "enforce" } });
  assert.equal(sansSecret.response.status, 200); assert.ok(sansSecret.calls.resend[0].body.subject.startsWith("[À VÉRIFIER] "));
});

test("jeton absent : option quarantaine (aucun refus) disponible", async () => {
  const { response, calls } = await run(devis, { env: { ...enforce, LEAD_TURNSTILE_MISSING: "quarantine" } });
  assert.equal(response.status, 200); assert.ok(calls.resend[0].body.subject.startsWith("[À VÉRIFIER] "));
});

test("observe : vérifie et journalise sans jamais refuser", async () => {
  const logs = []; const original = console.warn; console.warn = (...a) => logs.push(a.join(" "));
  try {
    const sans = await run(devis, { env: { LEAD_TURNSTILE_MODE: "observe", LEAD_TURNSTILE_SECRET: "s" } });
    const faux = await run({ ...devis, turnstile_token: TOKEN }, { env: { LEAD_TURNSTILE_MODE: "observe", LEAD_TURNSTILE_SECRET: "s" }, cloudflare: { reponse: { success: false, "error-codes": ["invalid-input-response"] } } });
    assert.equal(sans.response.status, 200); assert.equal(faux.response.status, 200);
  } finally { console.warn = original; }
  assert.ok(logs.some((l) => l.includes("anti-robot missing")) && logs.some((l) => l.includes("anti-robot rejected")));
});

test("aperçu Netlify : mode enforce avec les clés de test de Cloudflare, sans aucune variable ; jeton factice accepté, sans jeton refusé", async () => {
  const ok = await run({ ...devis, turnstile_token: "XXXX.DUMMY.TOKEN.XXXX" }, { origin: PREVIEW, deploy: { context: "deploy-preview" } });
  assert.equal(ok.response.status, 200); assert.equal(ok.response.headers.get("x-lead-mode"), "demonstration");
  assert.equal(ok.calls.cloudflare[0].secret, TURNSTILE_TEST_SECRET_PASS); assert.equal(ok.calls.resend.length, 0);
  const ko = await run(devis, { origin: PREVIEW, deploy: { context: "deploy-preview" } });
  assert.equal(ko.response.status, 403);
});

test("l'ordre des contrôles : champs invalides et honeypot sont refusés avant tout appel à Cloudflare", async () => {
  for (const body of [{ ...devis, phone: "abc", turnstile_token: TOKEN }, { ...devis, "bot-field": "x", turnstile_token: TOKEN }]) {
    const { response, calls } = await run(body, { env: enforce });
    assert.equal(response.status, 400); assert.equal(calls.cloudflare.length, 0);
  }
});

test("verifyTurnstile : jeton envoyé en formulaire à l'adresse officielle, aucune donnée personnelle transmise", async () => {
  const { fetchImpl, calls } = makeFetch();
  const r = await verifyTurnstile({ token: TOKEN, secret: "s", fetchImpl });
  assert.equal(r.result, "valid"); assert.deepEqual(Object.keys(calls.cloudflare[0]).sort(), ["response", "secret"]);
});

test("evaluateTurnstile : mode inconnu = off en production, enforce en aperçu", async () => {
  assert.equal((await evaluateTurnstile({ env: { LEAD_TURNSTILE_MODE: "x" }, preview: false, token: "", fetchImpl: makeFetch().fetchImpl, log: { warn() {}, error() {} } })).mode, "off");
  assert.equal((await evaluateTurnstile({ env: {}, preview: true, token: "", fetchImpl: makeFetch().fetchImpl, log: { warn() {}, error() {} } })).mode, "enforce");
});

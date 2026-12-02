// Aperçus Netlify : les formulaires fonctionnent jusqu'à la confirmation sans aucun envoi ; la production est inchangée.
import test from "node:test";
import assert from "node:assert/strict";
import { handleLead } from "../netlify/functions/lead.mjs";

const NOW = () => new Date("2026-12-03T10:00:00+01:00");
const ENV = { RESEND_API_KEY: "re_test_cle_factice", LEAD_TO_EMAIL: "pro@example.test", LEAD_FROM_EMAIL: "Style <devis@example.test>", LEAD_CLIENT_CONFIRMATIONS: "on", LEAD_SCHEDULED_REMINDERS: "on" };
const PREVIEW = "https://deploy-preview-77--iridescent-twilight-cce7df.netlify.app";
const request = (body, origin = PREVIEW) => new Request(`${origin}/.netlify/functions/lead`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });
const devis = { "form-name": "lead_contact", submission_id: "demo-apercu-0001-abcd", name: "Marie Exemple-Durand", phone: "06 12 34 56 78", email: "marie.exemple@example.com", city: "Perpignan", details: "Bonjour,\nsalon-séjour de 38 m²\n\n- murs et plafonds", lead_priority: "STANDARD", "bot-field": "" };
const rappel = { "form-name": "lead_perpignan", name: "Essai Aperçu", phone: "0612345678", lead_priority: "RAPPEL_30_MIN", submission_id: "demo-apercu-0002-abcd" };
const spy = () => { const calls = []; return { calls, fetchImpl: async (...args) => { calls.push(args); return new Response(JSON.stringify({ id: "x" }), { status: 200 }); } }; };

test("aperçu : un devis valide répond comme un succès, sans appeler Resend ni programmer quoi que ce soit", async () => {
  const s = spy();
  const r = await handleLead(request(devis), { env: ENV, fetchImpl: s.fetchImpl, now: NOW, deploy: { context: "deploy-preview" }, sleep: async () => {} });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-lead-mode"), "demonstration");
  assert.deepEqual(await r.json(), { ok: true, kind: "devis", next: "/merci.html" });
  assert.equal(s.calls.length, 0, "aucun appel réseau");
});

test("aperçu : un rappel valide répond comme un succès, sans envoi ni rappel programmé", async () => {
  const s = spy();
  const r = await handleLead(request(rappel), { env: ENV, fetchImpl: s.fetchImpl, now: NOW, deploy: { context: "deploy-preview" }, sleep: async () => {} });
  const body = await r.json();
  assert.equal(r.status, 200); assert.equal(body.kind, "callback"); assert.match(body.next, /^\/merci-rappel\.html\?s=\d+$/);
  assert.equal(s.calls.length, 0);
});

test("aperçu : sans aucune clé d'envoi, le parcours fonctionne quand même (clés jamais lues)", async () => {
  const s = spy();
  const r = await handleLead(request(devis), { env: {}, fetchImpl: s.fetchImpl, now: NOW, deploy: { context: "deploy-preview" }, sleep: async () => {} });
  assert.equal(r.status, 200); assert.equal(s.calls.length, 0);
});

test("aperçu : les validations restent actives (champ invalide, honeypot, origine étrangère)", async () => {
  const s = spy(); const opts = { env: ENV, fetchImpl: s.fetchImpl, now: NOW, deploy: { context: "deploy-preview" }, sleep: async () => {} };
  assert.equal((await handleLead(request({ ...devis, phone: "abc" }), opts)).status, 400);
  assert.equal((await handleLead(request({ ...devis, "bot-field": "x" }), opts)).status, 400);
  assert.equal((await handleLead(request(devis, "https://exemple-etranger.test"), opts)).status, 403);
  assert.equal(s.calls.length, 0);
});

test("aperçu : envoi de formulaire classique (303 vers la page de confirmation)", async () => {
  const s = spy();
  const req = new Request(`${PREVIEW}/.netlify/functions/lead`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: PREVIEW }, body: new URLSearchParams(devis).toString() });
  const r = await handleLead(req, { env: ENV, fetchImpl: s.fetchImpl, now: NOW, deploy: { context: "deploy-preview" }, sleep: async () => {} });
  assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "/merci.html"); assert.equal(s.calls.length, 0);
});

test("production : comportement inchangé (envoi réel de la notification, pas de mode démonstration)", async () => {
  const s = spy();
  const origin = "https://styleetdeco.fr";
  const r = await handleLead(request(devis, origin), { env: ENV, fetchImpl: s.fetchImpl, now: NOW, deploy: { context: "production" }, sleep: async () => {} });
  assert.equal(r.status, 200); assert.equal(r.headers.get("x-lead-mode"), null);
  assert.ok(s.calls.length >= 1, "la notification principale part bien");
});

test("contexte absent, inconnu ou ambigu : comportement habituel (aucun mode démonstration)", async () => {
  for (const [deploy, env] of [[{}, ENV], [{ context: "branch-deploy" }, ENV], [{ context: "deploy-preview" }, { ...ENV, CONTEXT: "production" }]]) {
    const s = spy();
    const origin = "https://styleetdeco.fr";
    const r = await handleLead(request(devis, origin), { env, fetchImpl: s.fetchImpl, now: NOW, deploy, sleep: async () => {} });
    assert.equal(r.headers.get("x-lead-mode"), null, JSON.stringify(deploy));
  }
});

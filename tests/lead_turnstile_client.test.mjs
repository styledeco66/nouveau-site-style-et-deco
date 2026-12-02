// Garde anti-robot côté navigateur : jeton joint à la demande, nouveau jeton à chaque tentative, refus expliqués avec téléphone et e-mail,
// aucune conversion publicitaire sur un refus, aucun effet sans clé de site.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const SOURCE = new URL("../sitesite-template/assets/js/lead-form.js", import.meta.url);
const loadModule = (ads, hostname = "styleetdeco.fr", session = new Map()) => {
  const window = { StyleDecoAds: ads, location: { hostname }, sessionStorage: { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => session.set(k, v), removeItem: (k) => session.delete(k) } };
  vm.runInNewContext(readFileSync(SOURCE, "utf8"), { window, crypto: globalThis.crypto, AbortSignal });
  return window.StyleDecoLeadForm;
};
const makeForm = (fields) => {
  const listeners = {}; const status = { hidden: true, textContent: "" };
  const button = { disabled: false, attrs: {}, setAttribute(n, v) { this.attrs[n] = v; }, removeAttribute(n) { delete this.attrs[n]; } };
  return { dataset: {}, addEventListener: (t, fn) => { listeners[t] = fn; }, querySelector: (s) => ({ ".js-form-status": status, '[type="submit"]': button })[s] || null,
    fields, status, button, submit: async () => { await listeners.submit({ preventDefault() {} }); } };
};
const fields = { "form-name": "lead_contact", name: "Marie", phone: "0612345678", city: "Perpignan", details: "Salon", lead_priority: "STANDARD", "bot-field": "" };
const deps = (fetchImpl, guard) => { const d = { fetchImpl, guard, redirected: [], dataLayer: [], formData: (f) => Object.entries(f.fields) }; d.redirect = (u) => d.redirected.push(u); return d; };
const fakeGuard = (tokens) => { const g = { resets: 0, refreshes: 0, active: true, token: async () => tokens.shift() || "", reset() { g.resets += 1; }, refresh: async () => { g.refreshes += 1; return tokens.shift() || ""; } }; return g; };
const reject = (code, status = 403) => async () => new Response(JSON.stringify({ ok: false, error: code }), { status });

test("le jeton obtenu est joint à la demande sous turnstile_token", async () => {
  const { bindLeadForm } = loadModule(); const form = makeForm(fields); let body;
  const d = deps(async (u, init) => { body = JSON.parse(init.body); return new Response(JSON.stringify({ ok: true }), { status: 200 }); }, fakeGuard(["JETON-A-0123456789"]));
  bindLeadForm(form, d); await form.submit();
  assert.equal(body.turnstile_token, "JETON-A-0123456789"); assert.deepEqual(d.redirected, ["/merci.html"]);
});

test("protection inactive ou inaccessible : aucun jeton joint, la demande part quand même (le serveur décide)", async () => {
  const { bindLeadForm } = loadModule(); const form = makeForm(fields); let body;
  bindLeadForm(form, deps(async (u, init) => { body = JSON.parse(init.body); return new Response(JSON.stringify({ ok: true }), { status: 200 }); }, fakeGuard([])));
  await form.submit(); assert.equal("turnstile_token" in body, false);
});

test("la clé publique du widget est réservée aux deux domaines de production", () => {
  const { turnstileSiteKey } = loadModule();
  const productionKey = turnstileSiteKey("styleetdeco.fr");
  assert.match(productionKey, /^0x4[A-Za-z0-9_-]+$/);
  assert.equal(turnstileSiteKey("www.styleetdeco.fr"), productionKey);
  assert.equal(turnstileSiteKey("exemple.test"), "");
  assert.equal(turnstileSiteKey("deploy-preview-12--iridescent-twilight-cce7df.netlify.app"), "1x00000000000000000000AA");
});

test("refus anti-robot : message avec téléphone et e-mail, aucune redirection, aucune conversion, jeton renouvelé", async () => {
  for (const code of ["robot_check_missing", "robot_check_failed"]) {
    const ads = { registered: [], registerQuote(id) { this.registered.push(id); } };
    const { bindLeadForm, ROBOT_MESSAGE } = loadModule(ads); const form = makeForm(fields); const g = fakeGuard(["JETON-B-0123456789"]); const d = deps(reject(code), g);
    bindLeadForm(form, d); await form.submit();
    assert.equal(form.status.textContent, ROBOT_MESSAGE); assert.match(ROBOT_MESSAGE, /06 50 75 62 42/); assert.match(ROBOT_MESSAGE, /style\.deco66@gmail\.com/);
    assert.deepEqual(d.redirected, []); assert.deepEqual(d.dataLayer, []); assert.deepEqual(ads.registered, []); assert.equal(g.resets, 1); assert.equal(form.button.disabled, false);
  }
});

test("restriction géographique : message dédié (France et Espagne), aucune conversion", async () => {
  const ads = { registered: [], registerQuote(id) { this.registered.push(id); } };
  const { bindLeadForm, GEO_MESSAGE } = loadModule(ads); const form = makeForm(fields); const d = deps(reject("geo_blocked"), fakeGuard(["JETON-C-0123456789"]));
  bindLeadForm(form, d); await form.submit();
  assert.equal(form.status.textContent, GEO_MESSAGE); assert.match(GEO_MESSAGE, /France et à l’Espagne/); assert.deepEqual(ads.registered, []);
});

test("échec avec photos : la nouvelle tentative utilise un NOUVEAU jeton (un jeton ne sert qu'une fois)", async () => {
  const { bindLeadForm } = loadModule(); const form = makeForm(fields); const bodies = []; const g = fakeGuard(["JETON-D-0123456789", "JETON-E-0123456789"]);
  const photos = { collect: async () => [{ id: 1, data: "/9j/AAAA" }] };
  const d = deps(async (u, init) => { bodies.push(JSON.parse(init.body)); return bodies.length === 1 ? new Response("", { status: 502 }) : new Response(JSON.stringify({ ok: true }), { status: 200 }); }, g);
  bindLeadForm(form, { ...d, photos }); await form.submit();
  assert.equal(bodies.length, 2); assert.equal(bodies[0].turnstile_token, "JETON-D-0123456789"); assert.equal(bodies[1].turnstile_token, "JETON-E-0123456789"); assert.equal(g.refreshes, 1);
});

test("un refus anti-robot avec photos ne déclenche pas de seconde tentative inutile", async () => {
  const { bindLeadForm } = loadModule(); const form = makeForm(fields); let n = 0; const photos = { collect: async () => [{ id: 1, data: "/9j/AAAA" }] };
  const d = deps(async () => { n += 1; return new Response(JSON.stringify({ ok: false, error: "robot_check_failed" }), { status: 403 }); }, fakeGuard(["JETON-F-0123456789"]));
  bindLeadForm(form, { ...d, photos }); await form.submit();
  assert.equal(n, 1);
});

test("demande transmise mais en quarantaine (held) : même confirmation pour le visiteur, aucune conversion ni événement", async () => {
  const ads = { registered: [], registerQuote(id) { this.registered.push(id); } };
  const { bindLeadForm } = loadModule(ads); const form = makeForm(fields);
  const d = deps(async () => new Response(JSON.stringify({ ok: true, kind: "devis", next: "/merci.html", held: true }), { status: 200 }), fakeGuard(["JETON-D-0123456789"]));
  bindLeadForm(form, d); await form.submit();
  assert.deepEqual(d.redirected, ["/merci.html"]); assert.deepEqual(d.dataLayer, []); assert.deepEqual(ads.registered, []);
});

test("demande normale : événement et conversion comptés comme avant", async () => {
  const ads = { registered: [], registerQuote(id) { this.registered.push(id); } };
  const { bindLeadForm } = loadModule(ads); const form = makeForm(fields); form.dataset.submissionId = "abc-123-abc-123";
  const d = deps(async () => new Response(JSON.stringify({ ok: true, kind: "devis", next: "/merci.html" }), { status: 200 }), fakeGuard(["JETON-E-0123456789"]));
  bindLeadForm(form, d); await form.submit();
  assert.equal(d.dataLayer.length, 1); assert.equal(ads.registered.length, 1);
});

test("la clé de site de TEST n'est jamais utilisée sur le domaine de production (ni www, ni autre domaine)", async () => {
  const { turnstileSiteKey } = loadModule();
  for (const host of ["styleetdeco.fr", "www.styleetdeco.fr", "exemple.test", "localhost", "deploy-preview-1--autre.netlify.app.pirate.example"]) {
    assert.notEqual(turnstileSiteKey(host), "1x00000000000000000000AA", host);
  }
});

test("demande retenue : un repère de session est posé pour que la page de confirmation ne soit pas comptée par Umami ; une demande normale l'efface", async () => {
  const session = new Map();
  const { bindLeadForm } = loadModule({ registerQuote() {} }, "styleetdeco.fr", session);
  const form = makeForm(fields);
  bindLeadForm(form, deps(async () => new Response(JSON.stringify({ ok: true, kind: "devis", next: "/merci.html", held: true }), { status: 200 }), fakeGuard(["JETON-F-0123456789"]))); await form.submit();
  assert.ok(Number(session.get("styledeco-demande-retenue")) > Date.now());
  const form2 = makeForm(fields);
  bindLeadForm(form2, deps(async () => new Response(JSON.stringify({ ok: true, kind: "devis", next: "/merci.html" }), { status: 200 }), fakeGuard(["JETON-G-0123456789"]))); await form2.submit();
  assert.equal(session.has("styledeco-demande-retenue"), false);
});

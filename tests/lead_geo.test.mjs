// Restriction géographique des envois : désactivée par défaut, France et Espagne autorisées, pays inconnu toujours autorisé.
import test from "node:test";
import assert from "node:assert/strict";
import { handleLead } from "../netlify/functions/lead.mjs";
import { evaluateGeo, geoAllowed } from "../netlify/lib/lead-geo.mjs";

const NOW = () => new Date("2026-12-03T10:00:00+01:00");
const ENV = { RESEND_API_KEY: "re_test_factice", LEAD_TO_EMAIL: "pro@example.test", LEAD_FROM_EMAIL: "Style <devis@example.test>" };
const ORIGIN = "https://styleetdeco.fr";
const request = (body) => new Request(`${ORIGIN}/.netlify/functions/lead`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) });
const devis = { "form-name": "lead_contact", submission_id: "geo-test-0001-abcd", name: "Marie Exemple-Durand", phone: "06 12 34 56 78", email: "marie.exemple@example.com", city: "Perpignan", details: "Bonjour,\nsalon-séjour de 38 m²\n\n- murs et plafonds", lead_priority: "STANDARD", "bot-field": "" };
const rappelEtranger = { "form-name": "lead_perpignan", submission_id: "geo-test-0002-abcd", name: "John Smith", phone: "+44 7700 900123", lead_priority: "RAPPEL_30_MIN", "bot-field": "" };
const run = async (body, env, geo) => {
  const calls = [];
  const fetchImpl = async (...a) => { calls.push(a); return new Response(JSON.stringify({ id: "x" }), { status: 200 }); };
  const response = await handleLead(request(body), { env: { ...ENV, ...env }, fetchImpl, now: NOW, deploy: { context: "production" }, geo, sleep: async () => {} });
  return { response, calls };
};
const geo = (code) => ({ country: { code } });

test("défaut : aucun effet, quel que soit le pays (même étranger)", async () => {
  for (const g of [geo("FR"), geo("US"), null, undefined, {}]) {
    const { response, calls } = await run(devis, {}, g);
    assert.equal(response.status, 200); assert.ok(calls.length >= 1);
  }
});

test("enforce : France et Espagne passent, les autres pays sont bloqués sans aucun envoi", async () => {
  for (const [pays, attendu] of [["FR", 200], ["ES", 200], ["US", 403], ["DE", 403], ["NL", 403], ["AD", 403], ["GB", 403]]) {
    const { response, calls } = await run(devis, { LEAD_GEO_MODE: "enforce" }, geo(pays));
    assert.equal(response.status, attendu, pays);
    if (attendu === 403) { assert.equal(calls.length, 0, `${pays} : rien n'est envoyé`); assert.equal((await response.json()).error, "geo_blocked"); }
  }
});

test("enforce : pays inconnu ou géolocalisation indisponible = autorisé (aucune demande légitime perdue)", async () => {
  for (const g of [null, undefined, {}, { country: {} }, { country: { code: "" } }, { country: { code: "France" } }]) {
    const { response } = await run(devis, { LEAD_GEO_MODE: "enforce" }, g);
    assert.equal(response.status, 200, JSON.stringify(g));
  }
});

test("le pays de connexion n'est pas la nationalité du téléphone : un numéro étranger depuis la France passe", async () => {
  const { response } = await run(rappelEtranger, { LEAD_GEO_MODE: "enforce" }, geo("FR"));
  assert.equal(response.status, 200);
});

test("observe : journalise sans bloquer", async () => {
  const logs = []; const original = console.warn; console.warn = (...a) => logs.push(a.join(" "));
  try { const { response, calls } = await run(devis, { LEAD_GEO_MODE: "observe" }, geo("US")); assert.equal(response.status, 200); assert.ok(calls.length >= 1); } finally { console.warn = original; }
  assert.ok(logs.some((l) => l.includes("pays non autorisé (US)")));
  assert.ok(!logs.join("\n").includes("Marie"), "aucune donnée personnelle journalisée");
});

test("liste des pays configurable, valeurs invalides ignorées", () => {
  assert.deepEqual(geoAllowed({}), ["FR", "ES"]);
  assert.deepEqual(geoAllowed({ LEAD_GEO_ALLOWED: "fr, es ,ad,XX1,," }), ["FR", "ES", "AD"]);
  assert.equal(evaluateGeo({ LEAD_GEO_MODE: "enforce", LEAD_GEO_ALLOWED: "FR,ES,AD" }, geo("ad")).block, false);
  assert.equal(evaluateGeo({ LEAD_GEO_MODE: "n'importe quoi" }, geo("US")).mode, "off");
});

test("le blocage ne concerne que les envois : la fonction ne sert pas de pages (consultation et robots d'indexation inchangés)", async () => {
  const r = await handleLead(new Request(`${ORIGIN}/.netlify/functions/lead`, { method: "GET" }), { env: { ...ENV, LEAD_GEO_MODE: "enforce" }, deploy: { context: "production" }, geo: geo("US") });
  assert.equal(r.status, 405);
});

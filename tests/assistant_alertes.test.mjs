import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { handleAdmin } from "../netlify/lib/assistant-admin-core.mjs";
import { APPAREILS_MAX, adresseValable, alerter, clePublique, inscrire } from "../netlify/lib/assistant-alertes.mjs";
import { handleAssistant } from "../netlify/lib/assistant-core.mjs";
import { magasinMemoire } from "../netlify/lib/assistant-store.mjs";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sitesite-template");
const LUNDI = new Date("2026-12-28T10:00:00.000Z");
const IPHONE = "https://web.push.apple.com/QAbcdef-123";
const MDP = "mot-de-passe-factice";

const poste = (statut = 201) => {
  const envois = [];
  return { envois, envoi: async (adresse, options) => { envois.push({ adresse, ...options }); if (statut === "panne") throw new Error("réseau"); return new Response(null, { status: statut }); } };
};
const requete = (chemin, corps, cookie) => new Request(`https://www.styleetdeco.fr${chemin}`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: "https://www.styleetdeco.fr", Host: "www.styleetdeco.fr", ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify(corps),
});

test("alertes : seules les adresses des services d'envoi connus sont acceptées", () => {
  for (const bonne of [IPHONE, "https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-par02p.notify.windows.com/w/?token=a"]) assert.ok(adresseValable(bonne), bonne);
  for (const mauvaise of ["http://web.push.apple.com/a", "https://web.push.apple.com.exemple.net/a", "https://faux-push.apple.com/a", "https://exemple.net/fcm.googleapis.com", "https://web.push.apple.com:8443/a", "https://a@web.push.apple.com/a", "https://127.0.0.1/", "x", null, `${IPHONE}${"a".repeat(1600)}`]) assert.ok(!adresseValable(mauvaise), String(mauvaise));
});

test("alertes : l'envoi est vide, signé pour le bon service, et l'appareil disparu est oublié", async () => {
  const magasin = magasinMemoire();
  const { envois, envoi } = poste();
  assert.equal(await inscrire(magasin, IPHONE, { essai: true, envoi, maintenant: LUNDI }), true);
  await alerter(magasin, { envoi, maintenant: LUNDI });
  assert.equal(envois.length, 2);
  assert.equal(envois[1].body, undefined);
  const [, entete, contenu, signature, cle] = envois[1].headers.Authorization.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/);
  assert.equal(cle, await clePublique(magasin));
  const brut = Buffer.from(cle, "base64url");
  assert.equal(brut.length, 65);
  const publique = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: brut.subarray(1, 33).toString("base64url"), y: brut.subarray(33).toString("base64url") } });
  assert.ok(verify("sha256", Buffer.from(`${entete}.${contenu}`), { key: publique, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")));
  const lu = JSON.parse(Buffer.from(contenu, "base64url"));
  assert.equal(lu.aud, "https://web.push.apple.com");
  assert.ok(lu.exp > LUNDI.getTime() / 1000 && lu.exp <= LUNDI.getTime() / 1000 + 86400);
  assert.doesNotMatch(lu.sub, /@/); // aucune adresse e-mail n'est donnée au service d'envoi

  await alerter(magasin, { envoi: poste(503).envoi, maintenant: LUNDI });
  await alerter(magasin, { envoi: poste("panne").envoi, maintenant: LUNDI });
  assert.equal((await magasin.lister("alertes/")).length, 1);
  await alerter(magasin, { envoi: poste(410).envoi, maintenant: LUNDI });
  assert.equal((await magasin.lister("alertes/")).length, 0);
});

test("alertes : quelques appareils au plus, le plus ancien laisse sa place", async () => {
  const magasin = magasinMemoire();
  for (let i = 0; i <= APPAREILS_MAX; i += 1) await inscrire(magasin, `${IPHONE}${i}`, { maintenant: new Date(LUNDI.getTime() + i * 1000) });
  const { envois, envoi } = poste();
  await alerter(magasin, { envoi });
  assert.equal(envois.length, APPAREILS_MAX);
  assert.ok(!envois.some((e) => e.adresse === `${IPHONE}0`));
});

test("alertes : une par conversation, et jamais pour une demande refusée", async () => {
  const magasin = magasinMemoire();
  let alertes = 0;
  const deps = { env: {}, deploy: { context: "deploy-preview" }, geo: { country: { code: "FR" } }, ip: "203.0.113.7", magasin, maintenant: () => LUNDI, prevenir: () => { alertes += 1; } };
  const dire = async (message, conversationId, d = deps) => (await handleAssistant(requete("/api/assistant", { visiteur: "visiteur-0001", message, conversationId, page: "/", appareil: "telephone" }), d)).json();
  const { conversationId } = await dire("Bonjour");
  await dire("Une chambre", conversationId);
  assert.equal(alertes, 1);
  await dire("");
  await dire("Hello", undefined, { ...deps, geo: { country: { code: "US" } } });
  assert.equal(alertes, 1);
  await dire("Autre conversation");
  assert.equal(alertes, 2);
  assert.ok((await dire("Sans alerte prévue", undefined, { ...deps, prevenir: undefined })).reponse);
});

test("alertes : s'activent et se coupent seulement avec le mot de passe", async () => {
  const magasin = magasinMemoire();
  const { envois, envoi } = poste();
  const deps = { env: { ASSISTANT_MOT_DE_PASSE: MDP }, deploy: { context: "production" }, ip: "203.0.113.7", magasin, maintenant: () => LUNDI, envoi };
  const gerer = async (corps, cookie) => { const r = await handleAdmin(requete("/api/assistant-admin", corps, cookie), deps); return { statut: r.status, cookie: r.headers.get("set-cookie"), ...(await r.json()) }; };
  assert.equal((await gerer({ action: "alertes", actives: true, essai: true, adresse: IPHONE })).statut, 401);
  assert.equal((await magasin.lister("alertes/")).length, 0);
  const cookie = (await gerer({ action: "connexion", motDePasse: MDP })).cookie.split(";")[0];
  const liste = await gerer({ action: "liste" }, cookie);
  assert.equal(liste.cleAlertes, await clePublique(magasin));
  assert.ok(!JSON.stringify(liste).includes(JSON.parse(magasin.fiches.get("reglages/alertes").texte).jwk.d));
  assert.equal((await gerer({ action: "alertes", actives: true, adresse: "https://exemple.net/a" }, cookie)).statut, 400);
  assert.equal((await gerer({ action: "alertes", actives: true, essai: true, adresse: IPHONE }, cookie)).parti, true);
  await gerer({ action: "alertes", actives: true, essai: false, adresse: IPHONE }, cookie); // page rouverte : pas de nouvelle alerte
  assert.deepEqual([envois.length, (await magasin.lister("alertes/")).length], [1, 1]);
  await gerer({ action: "alertes", actives: false, adresse: IPHONE }, cookie);
  assert.equal((await magasin.lister("alertes/")).length, 0);
});

test("alertes : le téléphone affiche un texte fixe et ouvre la page privée", async () => {
  const ecoutes = {};
  const vues = [];
  const ouvertes = [];
  const self = {
    addEventListener: (nom, f) => { ecoutes[nom] = f; },
    skipWaiting() {},
    clients: { claim() {}, matchAll: async () => [], openWindow: async (url) => ouvertes.push(url) },
    registration: { showNotification: async (...a) => vues.push(a) },
  };
  vm.runInNewContext(readFileSync(path.join(SITE, "messages/sw.js"), "utf8"), { self, URL });
  const attendre = async (nom, event) => { let p; ecoutes[nom]({ ...event, waitUntil: (x) => { p = x; } }); await p; };
  await attendre("push", { data: null });
  assert.match(vues[0][1].body, /Un visiteur écrit à l'assistant/);
  await attendre("notificationclick", { notification: { close() {} } });
  assert.deepEqual(ouvertes, ["/messages/"]);
  const manifeste = JSON.parse(readFileSync(path.join(SITE, "messages/app.webmanifest"), "utf8"));
  assert.deepEqual([manifeste.display, manifeste.start_url, manifeste.scope], ["standalone", "/messages/", "/messages/"]);
});

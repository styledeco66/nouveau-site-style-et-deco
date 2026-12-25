// Étape 4 : identification de l'entrepreneur sur les pages légales et dates du sitemap.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../sitesite-template", import.meta.url));
const read = (f) => readFileSync(join(ROOT, f), "utf8");

test("identité : le nom précède « entrepreneur individuel » sur les pages légales et En bref, sans l'ancienne graphie", () => {
  for (const page of ["legal/mentions-legales.html", "legal/politique-confidentialite.html", "en-bref/index.html"]) {
    const html = read(page);
    assert.match(html, /Nicolas Pluchart, entrepreneur individuel/, `${page} : nom et statut`);
    assert.doesNotMatch(html, /EI Style et Deco/, `${page} : ancienne graphie`);
    assert.match(html, /79325004400047/, `${page} : SIRET conservé`);
  }
});

const dateCivile = (s) => /^[1-9]\d{3}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;

test("dates civiles réelles, années bissextiles et changement d’année", () => {
  for (const s of ["2026-02-31","2026-02-29","2027-04-31","2026-13-01","2026-2-2",""]) assert.equal(dateCivile(s),false,s);
  for (const s of ["2027-01-01","2028-02-29","2026-12-17"]) assert.equal(dateCivile(s),true,s);
});

test("sitemap : 25 adresses uniques, chacune avec sa date AAAA-MM-JJ (page intérieure dédiée aux annonces exclue, lot E02-L1)", () => {
  const xml = read("sitemap.xml");
  const entrees = [...xml.matchAll(/<loc>(https:\/\/styleetdeco\.fr\/[^<]*)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)];
  assert.equal(entrees.length, 25);
  assert.equal(new Set(entrees.map((e) => e[1])).size, 25, "adresses uniques");
  for (const [, url, date] of entrees) {
    assert.ok(dateCivile(date), `${url} : date`);
  }
});

test("mentions légales : immatriculation et TVA affichées ; la clé de TVA correspond au SIREN", () => {
  const html = read("legal/mentions-legales.html");
  assert.match(html, /Immatriculation au RNE : 793250044</);
  const tva = html.match(/N° de TVA intracommunautaire : (FR\d{2})(\d{9})</);
  assert.ok(tva, "numéro de TVA intracommunautaire");
  assert.equal(tva[2], "793250044", "le numéro de TVA contient le SIREN");
  assert.equal(Number(tva[1].slice(2)), (12 + 3 * (793250044 % 97)) % 97, "clé de TVA française");
  assert.match(html, /Dernière mise à jour : 17\/12\/2026/);
});

test("données structurées : nom légal ajouté au nœud de l'entreprise, nom commercial et identifiant inchangés", () => {
  const blocs = [...read("index.html").matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const noeud = blocs.flatMap((b) => b["@graph"] || [b]).find((n) => n["@id"] === "https://styleetdeco.fr/#business");
  assert.equal(noeud["@type"], "HousePainter");
  assert.equal(noeud.name, "Style & Déco");
  assert.equal(noeud.legalName, "Nicolas Pluchart");
  assert.equal(noeud.identifier.value, "79325004400047");
});

const noeudEntreprise = () => {
  const blocs = [...read("index.html").matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  return blocs.flatMap((b) => b["@graph"] || [b]).find((n) => n["@id"] === "https://styleetdeco.fr/#business");
};

test("zone d'intervention : les communes déclarées sont exactement celles de la carte interactive, Saint-Cyprien et Perpignan en tête", () => {
  const carte = [...read("perpignan.html").matchAll(/<g class="pt[^"]*" data-c="([^"]+)"/g)].map((m) => m[1]);
  const villes = noeudEntreprise().areaServed.filter((z) => z["@type"] === "City").map((z) => z.name);
  assert.deepEqual(villes.slice(0, 2), ["Saint-Cyprien", "Perpignan"]);
  assert.deepEqual([...villes].sort(), [...carte].sort());
  assert.equal(new Set(villes).size, villes.length, "pas de doublon");
  assert.ok(noeudEntreprise().areaServed.some((z) => z["@type"] === "AdministrativeArea" && z.name === "Pyrénées-Orientales"));
});

test("horaires de contact et profils : du lundi au vendredi de 8 h à 18 h, profils sur leur adresse exacte, aucun horaire d'ouverture d'établissement", () => {
  const n = noeudEntreprise();
  const heures = n.contactPoint.hoursAvailable;
  assert.deepEqual(heures.dayOfWeek, ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);
  assert.equal(heures.opens, "08:00:00");
  assert.equal(heures.closes, "18:00:00");
  assert.equal(n.contactPoint.telephone, n.telephone);
  assert.ok(!("openingHoursSpecification" in n), "pas d'horaires d'ouverture au public : l'entreprise intervient chez ses clients");
  assert.equal(n.sameAs[0], "https://www.google.com/maps?cid=3698755901832647189", "Google Maps reste en premier");
  for (const url of n.sameAs) assert.match(url, /^https:\/\/[^\s]+$/);
  assert.equal(new Set(n.sameAs).size, n.sameAs.length);
  assert.ok(n.sameAs.length >= 6);
});

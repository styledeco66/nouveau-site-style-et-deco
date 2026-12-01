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

test("sitemap : 14 adresses uniques, chacune avec sa date AAAA-MM-JJ", () => {
  const xml = read("sitemap.xml");
  const entrees = [...xml.matchAll(/<loc>(https:\/\/styleetdeco\.fr\/[^<]*)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)];
  assert.equal(entrees.length, 14);
  assert.equal(new Set(entrees.map((e) => e[1])).size, 14, "adresses uniques");
  for (const [, url, date] of entrees) {
    assert.match(date, /^2026-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/, `${url} : date`);
  }
});

test("mentions légales : immatriculation et TVA affichées ; la clé de TVA correspond au SIREN", () => {
  const html = read("legal/mentions-legales.html");
  assert.match(html, /Immatriculation au RNE : 793250044</);
  const tva = html.match(/N° de TVA intracommunautaire : (FR\d{2})(\d{9})</);
  assert.ok(tva, "numéro de TVA intracommunautaire");
  assert.equal(tva[2], "793250044", "le numéro de TVA contient le SIREN");
  assert.equal(Number(tva[1].slice(2)), (12 + 3 * (793250044 % 97)) % 97, "clé de TVA française");
  assert.match(html, /Dernière mise à jour : 01\/12\/2026/);
});

test("données structurées : nom légal ajouté au nœud de l'entreprise, nom commercial et identifiant inchangés", () => {
  const blocs = [...read("index.html").matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const noeud = blocs.flatMap((b) => b["@graph"] || [b]).find((n) => n["@id"] === "https://styleetdeco.fr/#business");
  assert.equal(noeud["@type"], "HousePainter");
  assert.equal(noeud.name, "Style & Déco");
  assert.equal(noeud.legalName, "Nicolas Pluchart");
  assert.equal(noeud.identifier.value, "79325004400047");
});

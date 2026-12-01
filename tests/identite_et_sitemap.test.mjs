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

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Page Perpignan : photo d'ouverture allégée, bouton SMS et devis visible sur téléphone.
const SITE = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "sitesite-template");
const read = (f) => readFileSync(path.join(SITE, f), "utf8");
const page = read("perpignan.html");
const css = read("assets/css/style.css");

test("ouverture mobile : appel, puis devis, puis SMS", () => {
  const debut = page.indexOf('<div class="heros__actions">');
  const zone = page.slice(debut, page.indexOf("</div>", debut));
  const ordre = ["js-appel", "js-devis heros__devis--mobile", "btn-sms"].map((c) => zone.indexOf(c));
  assert.ok(ordre.every((i) => i > 0) && ordre[0] < ordre[1] && ordre[1] < ordre[2], ordre.join());
});

test("SMS : bon numéro, message modifiable sans mention d'une annonce, page Perpignan seulement", () => {
  const liens = [...page.matchAll(/href="(sms:[^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
  assert.equal(liens.length, 2);
  for (const lien of liens) {
    assert.ok(lien.startsWith("sms:+33650756242?&body="));
    assert.equal(decodeURIComponent(lien.split("body=")[1]), "Bonjour, je voudrais un devis de peinture à Perpignan. Mon projet : ");
  }
  const autres = readdirSync(SITE, { recursive: true }).filter((f) => f.endsWith(".html") && f !== "perpignan.html" && read(f).includes('href="sms:'));
  assert.deepEqual(autres, []);
  assert.match(css, /\n\.btn-sms\{display:none\}\n@media \(max-width:720px\) and \(hover:none\) and \(pointer:coarse\)\{\n  \.btn-sms\{display:inline-flex\}/);
});

test("photo d'ouverture mobile : version allégée partout, sous 60 Ko", () => {
  assert.doesNotMatch(page, /chambre-941/);
  assert.equal(page.match(/chambre-720\.avif/g).length, 3);
  for (const ext of ["avif", "webp"]) assert.ok(statSync(path.join(SITE, `assets/images/ambiance-hero-mobile-chambre-720.${ext}`)).size < 60_000, ext);
});

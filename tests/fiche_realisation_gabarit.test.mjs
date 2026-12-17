import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Gabarit commun des fiches de réalisations : en une colonne (téléphone, petite tablette), le titre et
// l'introduction passent avant l'encadré « Ce chantier en bref ». Toute fiche construite avec
// `.heros--fiche` reçoit la règle ; ce test garde les fiches existantes et les futures dans le gabarit.

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sitesite-template");
const RACINE = path.join(SITE, "realisations");
const fiches = readdirSync(RACINE, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(path.join(RACINE, d.name, "index.html")))
  .map((d) => d.name);

test("il existe des fiches de réalisations à contrôler", () => {
  assert.equal(fiches.length, 8);
  assert.ok(fiches.includes("peinture-appartement-saint-cyprien"));
});

for (const slug of fiches) {
  test(`fiche ${slug} : titre et introduction avant l'encadré, gabarit .heros--fiche`, () => {
    const html = readFileSync(path.join(RACINE, slug, "index.html"), "utf8");
    assert.match(html, /<section class="heros heros--page heros--fiche"/, "la fiche doit utiliser .heros--fiche");
    const h1 = html.indexOf("<h1");
    const sous = html.indexOf('class="heros__sous"');
    const carte = html.indexOf('class="fiche-carte"');
    assert.ok(h1 > 0 && sous > h1 && carte > sous, "ordre du code : titre, introduction, encadré");
  });
}

test("la feuille de style place l'encadré après le titre et l'introduction en une colonne", () => {
  const css = readFileSync(path.join(SITE, "assets", "css", "style.css"), "utf8");
  const bloc = css.match(/@media \(max-width: 1000px\)\s*\{\s*\.heros--fiche \.fiche-carte\s*\{\s*order:\s*(\d+)\s*\}\s*\}/);
  assert.ok(bloc, "règle .heros--fiche .fiche-carte absente du point de rupture 1000 px");
  // titre = 2, introduction = 3, boutons = 4 : l'encadré doit venir après
  assert.ok(Number(bloc[1]) > 4, "l'ordre de l'encadré doit dépasser celui des boutons");
});

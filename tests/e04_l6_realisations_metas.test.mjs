// E04-L6 : titre et description de la page Réalisations (décision du dirigeant du 04/12) ;
// les sols, présents dans 2 des 6 chantiers, sont désormais nommés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../sitesite-template/", import.meta.url));
const page = readFileSync(join(ROOT, "realisations/index.html"), "utf8");
const TITRE = "Réalisations : peinture, ravalement de façade et sols | Style &amp; Déco";
const DESC = "Chantiers de peinture, de ravalement de façade et de pose de sol à Perpignan et dans les Pyrénées-Orientales : photos et déroulé des travaux.";

test("Réalisations : titre, partage et données structurées reprennent le nouveau titre", () => {
  assert.ok(page.includes(`<title>${TITRE}</title>`));
  assert.ok(page.includes(`<meta property="og:title" content="${TITRE}" />`));
  assert.ok(page.includes(`<meta name="twitter:title" content="${TITRE}" />`));
  assert.ok(page.includes(`"name": "${TITRE.replace("&amp;", "&")}"`));
});

test("Réalisations : description, partage et données structurées reprennent la nouvelle description", () => {
  assert.ok(page.includes(`<meta name="description" content="${DESC}" />`));
  assert.ok(page.includes(`<meta property="og:description" content="${DESC}" />`));
  assert.ok(page.includes(`<meta name="twitter:description" content="${DESC}" />`));
  assert.ok(page.includes(`"description": "${DESC}"`));
});

test("Réalisations : le titre visible reste « Nos réalisations »", () => {
  const h1 = [...page.matchAll(/<h1[^>]*>(.*?)<\/h1>/gs)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
  assert.deepEqual(h1, ["Nos réalisations"]);
});

test("les anciens titre et description de Réalisations ne sont plus publiés", () => {
  const fichiers = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); statSync(f).isDirectory() ? walk(f) : f.endsWith(".html") && fichiers.push(f); } };
  walk(ROOT);
  for (const f of fichiers) {
    const t = readFileSync(f, "utf8");
    assert.ok(!t.includes("Nos réalisations de peinture et de ravalement de façade"), f);
    assert.ok(!t.includes("photographies et déroulé des travaux"), f);
  }
});

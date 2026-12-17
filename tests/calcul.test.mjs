import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const root = fileURLToPath(new URL("../sitesite-template/", import.meta.url));
const { mesurer } = createRequire(import.meta.url)("../sitesite-template/assets/js/surfaces.js");
const lire = f => readFileSync(join(root, f), "utf8");
const piece = { longueur: "4", largeur: "3", hauteur: "2,5", ouvertures: "3", murs: true, plafond: true };

test("métré : exemple du guide, virgule française, champs optionnels, murs ou plafond seuls", () => {
  assert.deepEqual(mesurer(piece), { murs: 32, plafond: 12, total: 44 });
  assert.equal(mesurer({ ...piece, hauteur: " 2.5 ", ouvertures: "", plafond: false }).total, 35);
  assert.equal(mesurer({ ...piece, ouvertures: ",5" }).total, 46.5);
  assert.deepEqual(mesurer({ ...piece, murs: false, hauteur: "", ouvertures: "55" }), { murs: 0, plafond: 12, total: 12 });
});
test("métré : valeurs invalides, dimensions manquantes, déduction impossible et aucune paroi", () => {
  for (const valeur of ["-1", "0", "1e3", "2,4,0", "NaN", "Infinity", "", "2m", "101"]) {
    assert.ok(mesurer({ ...piece, longueur: valeur }).erreur, valeur);
  }
  for (const ouvertures of ["-1", "35", "36", "3,4m²"]) assert.ok(mesurer({ ...piece, ouvertures }).erreur);
  assert.ok(mesurer({ ...piece, plafond: false, murs: false }).erreur);
});

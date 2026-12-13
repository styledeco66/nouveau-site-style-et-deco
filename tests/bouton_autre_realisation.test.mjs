import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Le bouton « Voir le chantier » est un <span> : la règle des textes de la carte (.autre-real__texte span)
// lui donnait la couleur pâle. Une règle plus précise doit le garder en blanc.
test("bouton « Voir le chantier » : texte blanc sur orange", () => {
  const css = readFileSync(new URL("../sitesite-template/assets/css/style.css", import.meta.url), "utf8");
  assert.match(css, /\.autre-real__texte \.btn--orange\{color:#fff\}/);
});

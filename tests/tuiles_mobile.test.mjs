// Cartes de prestations de l'accueil : sur téléphone, photo plein cadre et texte blanc compact en bas sur un dégradé noir neutre ; ordinateur inchangé.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const css = readFileSync(join(fileURLToPath(new URL("../sitesite-template", import.meta.url)), "assets/css/style.css"), "utf8");

test("cartes de prestations : règles du téléphone dans une requête max-width 720 px, règles ordinateur inchangées", () => {
  assert.ok(css.includes(".tuile{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);background:var(--pierre);border-radius:16px;overflow:hidden}"), "carte ordinateur inchangée");
  assert.ok(css.includes(".tuile img{width:100%;height:100%;min-height:280px;object-fit:cover}"), "photo ordinateur inchangée");
  const debut = css.indexOf("Cartes de prestations de l'accueil sur téléphone");
  assert.ok(debut > 0, "bloc présent");
  const fin = css.indexOf("/* Contrôle anti-robot des formulaires", debut);
  assert.ok(fin > debut);
  const bloc = css.slice(debut,fin);
  assert.doesNotMatch(css.slice(fin), /\.tuile(?:s|__|[: .{])/, "aucun remplacement ultérieur des règles des cartes");
  assert.match(bloc, /^[^@]*@media \(max-width: 720px\)\{/, "le bloc est une requête téléphone");
  assert.equal([...bloc.matchAll(/@media/g)].length, 1, "une seule requête, rien hors du téléphone");
  assert.match(bloc, /\.tuiles \.tuile img\{position:absolute;inset:0;[^}]*object-fit:cover;z-index:-1\}/, "photo en fond, positionnée explicitement (même rendu dans Safari et Chrome)");
  assert.match(bloc, /linear-gradient\(to bottom,rgba\(0,0,0,0(?:\.0)?\) 0px,/, "dégradé noir neutre, nul en haut de la zone de texte");
  assert.doesNotMatch(bloc, /rgba\(7,26,49/, "pas de bleu nuit dans le dégradé");
  assert.equal([...bloc.matchAll(/\.tuile:nth-child\((\d)\) \.tuile__corps\{/g)].map((m) => m[1]).join(""), "1234", "opacité réglée pour chacune des quatre cartes");
  assert.match(bloc, /\.tuiles \.tuile h3\{[^}]*color:#fff/, "titres blancs");
  assert.match(bloc, /\.tuiles \.tuile \.lien\{color:#fff/, "liens blancs (le soulignement orange est conservé)");
  assert.doesNotMatch(bloc, /\.btn|\.coches svg|text-decoration/, "boutons, coches et soulignement orange non modifiés");
  assert.equal([...css.matchAll(/Cartes de prestations de l'accueil sur téléphone/g)].length, 1);
});

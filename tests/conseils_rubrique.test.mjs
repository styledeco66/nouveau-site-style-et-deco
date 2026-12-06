// Rubrique Conseils : page /conseils/, deux guides reliés, lien « Conseils » dans tous les pieds de page.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../sitesite-template", import.meta.url));
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const pages = (dir = "") => readdirSync(join(ROOT, dir)).flatMap((n) => {
  const rel = dir ? `${dir}/${n}` : n;
  if (n === "node_modules" || n === "assets") return [];
  return statSync(join(ROOT, rel)).isDirectory() ? pages(rel) : rel.endsWith(".html") ? [rel] : [];
});
const GUIDES = ["conseils/traces-plafond-peinture/index.html", "conseils/peinture-arrachee-autocollant-mur/index.html"];
const texte = (html) => html.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("pied de page : toute page qui en a un contient le lien « Conseils » vers /conseils/ (pied de référence : accueil)", () => {
  const avecPied = pages().filter((f) => read(f).includes('<footer class="pied">'));
  assert.ok(avecPied.length >= 17, "pages avec pied de page");
  for (const f of avecPied) assert.ok(read(f).includes('<span><a href="/conseils/">Conseils</a></span>'), `${f} : lien Conseils absent du pied de page`);
});

test("/conseils/ liste les deux guides et chaque guide a un fil d'Ariane Accueil, Conseils (lien), guide, balisé à l'identique", () => {
  const index = read("conseils/index.html");
  for (const g of GUIDES) {
    const url = "/" + g.replace("index.html", "");
    assert.ok(index.includes(`href="${url}"`), `${url} listé`);
    const html = read(g);
    assert.match(html, /<li><a href="\/">Accueil<\/a><\/li><li><a href="\/conseils\/">Conseils<\/a><\/li><li aria-current="page">/);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const fil = ld["@graph"].find((b) => b["@type"] === "BreadcrumbList").itemListElement;
    assert.deepEqual(fil.map((i) => i.name).slice(0, 2), ["Accueil", "Conseils"]);
    assert.equal(fil.length, 3);
    assert.ok(html.includes("Guide conseil"));
  }
});

test("liens contextuels entre les deux guides", () => {
  assert.ok(read(GUIDES[0]).includes('href="/conseils/peinture-arrachee-autocollant-mur/"'));
  assert.ok(read(GUIDES[1]).includes('href="/conseils/traces-plafond-peinture/"'));
});

test("guide autocollant : six questions du lecteur, cinq photos présentes, aucun fait inconnu ni norme dans le texte public", () => {
  const html = read(GUIDES[1]);
  for (const id of ["examiner", "contour", "etendue", "impression", "mur-entier", "termine", "produits", "zone-reparee"]) assert.ok(html.includes(`id="${id}"`), id);
  const imgs = [...html.matchAll(/<img [^>]*src="\.\.\/\.\.\/assets\/images\/conseils\/([^"]+)"/g)].map((m) => m[1]);
  assert.equal(imgs.length, 5);
  assert.equal(new Set(imgs).size, 5, "cinq photos différentes, sans répétition");
  for (const i of imgs) assert.ok(existsSync(join(ROOT, "assets/images/conseils", i)), i);
  const principal = html.match(/<main[\s\S]*<\/main>/)[0];
  const t = texte(principal);
  // Les durées, températures et nombres de couches ne viennent que des fiches des fabricants (attribués) ; la ville du chantier, la surface et la durée du chantier restent inconnues.
  const sansFournisseur = t.replace(/Comptoir de l’Ours – CPP Lopez, (à )?Perpignan/g, "");
  assert.doesNotMatch(sansFournisseur, /DTU|€|\bm²|\bm2\b|Perpignan|Saint-Cyprien/i, "ville, surface : inconnues, non écrites (hors fournisseur)");
  assert.doesNotMatch(t, /\b(nous|avons)\b[^.]*\b(deux|trois|\d+) couches\b/i, "aucun nombre de couches attribué à notre chantier");
  assert.match(t, /c’est la recommandation du fabricant, pas le détail de notre chantier/, "le nombre de couches reste attribué au fabricant");
  assert.doesNotMatch(t, /Toupret|Farrow|Ball|Rafale/, "plus de références Toupret, Farrow & Ball ni Rafale");
  assert.match(t, /HALOPRIM/);
  assert.match(principal.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1], /Autocollant retiré, peinture arrachée/, "titre court et direct");
  assert.match(principal, /Après le retrait de l’enseigne[\s\S]*Après réparation et peinture/, "avant/après dans l'ouverture");
  assert.match(t, /Pour cette reprise, nous avons utilisé un enduit SEMIN 2 en 1, une impression HALOPRIM et une peinture de finition GORI Top Mat\. Nous nous fournissons auprès de Comptoir de l’Ours – CPP Lopez, à Perpignan ?\./);
  assert.match(t, /Sources et produits utilisés/);
  for (const href of [
    "https://www.semin.com/produits/peinture/degrossisseur/degrossissant-pr%C3%AAt-lemploi/semin-2-en-1-gl",
    "https://www.comptoirdelours.fr/products/haloprim-impression-opacifiante-a-base-de-copolymeres-acryliques-et-vinyliques-en-phase-aqueuse",
    "https://www.comptoirdelours.fr/cdn/shop/files/FT_HALOPRIM_2024_10098578-6e5d-4689-b29c-27b1f71e6a30.pdf",
    "http://gori.fr/goristyle-top-mat",
    "https://www.comptoirdelours.fr/pages/store/perpignan-cpp-lopez",
  ]) assert.ok(principal.includes(`href="${href}"`), href);
  assert.doesNotMatch(principal, /toupret|farrow|bricozor|cmesmat|batiproduits|lespace-2b/i, "sources officielles uniquement");
  assert.doesNotMatch(principal, /guide-etape|guide-parcours|guide-kicker/, "plus de pastilles ni de capsules d'étapes");
  assert.match(t, /Peut-on repeindre uniquement la zone réparée ?/);
  assert.match(t, /C’est possible, après avoir expliqué au client le risque de raccord visible/);
  assert.doesNotMatch(t, /15°|invisible reste très rare|doit être continue/, "formulations retirées du guide autocollant");
  assert.ok(principal.includes('href="/conseils/traces-plafond-peinture/"'));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const article = ld["@graph"].find((b) => b["@type"] === "Article");
  assert.equal(article.image.length, 5, "les cinq photos visibles sont déclarées");
});

test("guide plafond : plus de norme DTU ni de précision « sans sous-couche » dans le texte public", () => {
  const t = texte(read(GUIDES[0]).match(/<main[\s\S]*<\/main>/)[0]);
  assert.doesNotMatch(t, /DTU|sous-couche|Sources/);
});

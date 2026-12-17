// Rubrique Conseils : page /conseils/, guides reliés, lien « Conseils » dans tous les pieds de page.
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
const GUIDES = ["conseils/traces-plafond-peinture/index.html", "conseils/peinture-arrachee-autocollant-mur/index.html", "conseils/placo-neuf-avant-peinture/index.html", "conseils/preparer-mur-apres-detapissage/index.html"];
const texte = (html) => html.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("pied de page : toute page qui en a un contient le lien « Conseils » vers /conseils/ (pied de référence : accueil)", () => {
  const avecPied = pages().filter((f) => read(f).includes('<footer class="pied">'));
  assert.ok(avecPied.length >= 17, "pages avec pied de page");
  for (const f of avecPied) assert.ok(read(f).includes('<span><a href="/conseils/">Conseils</a></span>'), `${f} : lien Conseils absent du pied de page`);
});

test("/conseils/ liste les guides et chaque guide a un fil d'Ariane Accueil, Conseils (lien), guide, balisé à l'identique", () => {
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

test("guide autocollant : six questions du lecteur, six photos présentes, aucun fait inconnu ni norme dans le texte public", () => {
  const html = read(GUIDES[1]);
  for (const id of ["examiner", "contour", "etendue", "impression", "mur-entier", "termine", "zone-reparee", "documentation"]) assert.ok(html.includes(`id="${id}"`), id);
  const imgs = [...html.matchAll(/<img [^>]*src="\.\.\/\.\.\/assets\/images\/conseils\/([^"]+)"/g)].map((m) => m[1]);
  assert.equal(imgs.length, 6);
  assert.equal(new Set(imgs).size, 6, "six vues différentes, sans répétition de fichier");
  for (const i of imgs) assert.ok(existsSync(join(ROOT, "assets/images/conseils", i)), i);
  const principal = html.match(/<main[\s\S]*<\/main>/)[0];
  const t = texte(principal);
  // Les durées, températures et nombres de couches ne viennent que des fiches des fabricants (attribués) ; la ville du chantier, la surface et la durée du chantier restent inconnues.
  const sansFournisseur = t.replace(/CPP Lopez — Perpignan/g, "");
  assert.doesNotMatch(sansFournisseur, /DTU|€|\bm²|\bm2\b|Perpignan|Saint-Cyprien/i, "ville, surface : inconnues, non écrites (hors fournisseur)");
  assert.doesNotMatch(t, /\b(nous|avons)\b[^.]*\b(deux|trois|\d+) couches\b/i, "aucun nombre de couches attribué à notre chantier");
  assert.doesNotMatch(t, /Toupret|Farrow|Ball|Rafale/, "plus de références Toupret, Farrow & Ball ni Rafale");
  assert.match(t, /HALOPRIM/);
  assert.match(principal.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1], /Peinture arrachée sur un mur/, "titre court et direct");
  assert.ok(principal.indexOf("autocollant-avant-serre") < principal.indexOf('id="examiner"'), "la situation de départ ouvre le guide");
  assert.ok(principal.indexOf("autocollant-mur-apres") > principal.indexOf('id="termine"'), "le résultat est montré à côté de son explication");
  assert.match(t, /Pour ce chantier, nous avons utilisé l’enduit SEMIN 2 en 1 G&amp;L, l’impression HALOPRIM HB et la peinture GORI Top Mat\./);
  assert.equal((t.match(/CPP Lopez/g) || []).length, 1, "le fournisseur n'est mentionné qu'une fois");
  assert.match(t, /Produits utilisés et documentation/);
  // Règle rédactionnelle : explications dans le récit, produits et documentation regroupés à la fin, après l'appel à l'action.
  const corps = principal.slice(0, principal.indexOf('id="documentation"'));
  assert.ok(corps.includes("Un mur abîmé chez vous"), "la documentation vient après l'appel à l'action");
  assert.doesNotMatch(texte(corps), /fabricant|fiche technique|fiches techniques|SEMIN|HALOPRIM|GORI|tournevis|mouillé sur mouillé/i, "aucune référence produit ni fabricant dans le récit");
  assert.equal((principal.match(/Publié le/g) || []).length, 1, "signature et date à un seul emplacement");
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
  assert.deepEqual(article.image.map((u) => u.split("/").pop()), imgs, "les photos visibles sont déclarées");
});

test("guide plafond : plus de norme DTU ni de précision « sans sous-couche » dans le texte public", () => {
  const t = texte(read(GUIDES[0]).match(/<main[\s\S]*<\/main>/)[0]);
  assert.doesNotMatch(t, /DTU|sous-couche|Sources/);
});

test("direction graphique commune : feuille conseils.css, mention discrète, titre sur deux lignes avec une expression en orange", () => {
  const css = read("assets/css/conseils.css");
  assert.match(css, /\.guide-mention\b/);
  assert.match(css, /\.guide-h1 \.acc\{color:var\(--orange\)\}/, "expression orange du titre, contraste 4,9:1 sur bleu nuit");
  assert.doesNotMatch(css, /border-radius:999px/, "aucune capsule ni pastille");
  for (const f of ["conseils/index.html", ...GUIDES]) {
    const html = read(f);
    assert.match(html, /<link rel="stylesheet" href="(?:\.\.\/)+assets\/css\/conseils\.css\?v=[0-9a-f]{10}" \/>/, `${f} : feuille commune versionnée`);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${f} : un seul H1`);
    assert.match(html, /<h1 class="d guide-h1[^"]*"[^>]*>(?:(?!<\/h1>)[\s\S])*<span class="acc">/, `${f} : une expression du titre en orange`);
    assert.match(html, /<p class="guide-mention/, `${f} : mention « Guide conseil » discrète`);
    assert.doesNotMatch(html, /guide-kicker/, `${f} : plus de pastille`);
  }
  for (const f of GUIDES) assert.ok((read(f).match(/<h2[^>]*>[^<]*<span class="acc-h">/g) || []).length >= 3, `${f} : accents orange dans les sous-titres`);
  assert.doesNotMatch(texte(read(GUIDES[1]).match(/<h1[\s\S]*?<\/h1>/)[0]), /—/, "titre du guide autocollant sans tiret long");
});

test("documentation : tableau Usage / Produit ou Document / Documentation sur les guides, liens avec nom accessible", () => {
  for (const f of GUIDES) {
    const html = read(f);
    const bloc = html.match(/<div class="guide-docs"[\s\S]*?<\/table>/)[0];
    assert.match(bloc, /<th[^>]*>Usage<\/th><th[^>]*>(?:Produit|Document)<\/th><th[^>]*>Documentation<\/th>/, `${f} : trois colonnes`);
    const liens = [...bloc.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
    assert.ok(liens.length >= 2, `${f} : liens de documentation`);
    for (const a of liens) assert.match(a, /aria-label="[^"]+"/, `${f} : nom accessible ${a}`);
    assert.ok(html.indexOf('class="guide-docs"') > html.indexOf('class="conclusion"'), `${f} : documentation après l'appel à l'action`);
    assert.equal((html.match(/Publié le/g) || []).length, 1, `${f} : date unique`);
  }
  assert.equal((read(GUIDES[1]).match(/<tr role="row"><td/g) || []).length, 4, "enduit, impression, finition, fournisseur");
});

test("guide plafond : trois défauts, préparation, airless, deux jours, une seule section retouche, un seul bloc de devis", () => {
  const html = read(GUIDES[0]);
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  const ids = [...main.matchAll(/<section[^>]*aria-labelledby="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["titre-page", "defauts", "preparation", "airless", "duree", "termine", "retouche"]);
  for (const id of ["defauts", "preparation", "airless", "duree", "termine", "retouche"]) assert.ok(main.includes(`id="${id}"`), id);
  const t = texte(main).replace(/ ([,.])/g, "$1").replace(/\s+/g, " ");
  for (const m of ["traces de rouleau", "différences de brillance", "surépaisseurs", "lampe rasante", "airless", "Le premier jour", "Le second jour", "Cette durée est celle observée sur ce chantier"]) assert.ok(t.includes(m), m);
  assert.ok(t.includes("Après la reprise complète, le plafond présentait un aspect uniforme, sans les traces observées avant notre intervention."));
  assert.ok(!t.includes("À la fin, nous avons jugé"), "ancienne phrase de résultat");
  assert.equal((main.match(/Demand(ez un devis|er un devis)/g) || []).length, 1, "un seul bloc de devis");
  assert.ok(!/guide-suite/.test(main));
  assert.ok(!/Halosilane|HALOSILANE/.test(texte(main.slice(0, main.indexOf('class="guide-docs"')))), "produit cité seulement dans la documentation");
  assert.ok(main.includes('href="https://comptoirdelours.fr/cdn/shop/files/FT_HALOSILANE_2024.pdf"'), "lien direct de la fiche technique");
  assert.ok(!main.includes("/pages/fiches-techniques"), "plus de lien générique");
  assert.ok(main.indexOf('class="conclusion"') < main.indexOf('class="guide-docs"'));
});

test("guide placo neuf : réponse directe, questions du client, photos réelles du chantier, documentation officielle en fin de page, un seul bloc de devis", () => {
  const html = read(GUIDES[2]);
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  const ids = [...main.matchAll(/<section[^>]*aria-labelledby="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["titre-page", "controles", "joints", "niveau", "impression", "protection", "pret"]);
  const imgs = [...main.matchAll(/<img [^>]*src="\.\.\/\.\.\/assets\/images\/conseils\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imgs, ["placo-chantier-vue-1280.webp", "placo-chantier-joints-960.webp", "placo-schema-planeite.svg", "placo-mur-lumiere-900.webp", "placo-schema-joint.svg", "placo-plafond-croisements-800.webp", "placo-chantier-protection-960.webp"]);
  for (const i of imgs) assert.ok(existsSync(join(ROOT, "assets/images/conseils", i)), i);
  assert.ok(!/Illustration provisoire|placo-illustration/.test(html), "plus d’illustration provisoire");
  assert.equal((main.match(/<figcaption>/g) || []).length, imgs.length, "chaque photo a une légende");
  assert.ok(!/humidité[^.]{0,80}5\s*(&nbsp;|\u00a0)?%/.test(texte(main.slice(0, main.indexOf('class="guide-docs"')))), "le seuil de 5 % vaut pour le béton, pas pour le placo");
  const t = texte(main.slice(0, main.indexOf('class="guide-docs"')).replace(/<p class="guide-ref">[\s\S]*?<\/p>/, ""));
  assert.ok(!/DTU|GYPSO|THEOLAUR|CAPEB|FFB|SEMIN|HALOPRIM|GORI/.test(t), "documents et produits seulement en fin de page (hors référence discrète du schéma)");
  assert.ok(!/GYPSO|THEOLAUR/.test(html), "exemples de fabricants remplacés par les produits confirmés");
  assert.ok(main.includes("Schéma hors échelle"), "schéma de planéité hors échelle");
  assert.ok(main.includes("303_Plaquiste_peintre_qui_doit%20quoi_Fiche-technique_202305.pdf#page=1"), "référence discrète vers la page 1 de la fiche CAPEB Pays de la Loire");
  assert.equal((main.match(/Demander un devis/g) || []).length, 1);
  assert.equal((main.match(/class="guide-docs"/g) || []).length, 1, "une seule rubrique de documentation");
  const docs = main.slice(main.indexOf('class="guide-docs"'));
  assert.ok(docs.includes("<h2 id=\"documentation\">Produits utilisés et documentation</h2>"));
  assert.equal((docs.match(/<tr role="row"><td/g) || []).length, 7);
  for (const u of ["semin.com/produits/platrerie-isolation/enduits/enduit-en-poudre/ce-78-lent", "semin.com/modules/custom/import_product/fichiers/182737_ft_ce78_lent.pdf", "comptoirdelours.fr/products/haloprim-impression-opacifiante", "FT_HALOPRIM_2024_10098578", "gori.fr/goristyle-top-mat", "FT%20TOP%20MAT%2004%202025.pdf", "comptoirdelours.fr/pages/store/perpignan-cpp-lopez", "ffbatiment.fr/actualites-batiment/actualite-bam/supports-neufs-peinture-interieure-fiche-criteres-acceptation", "GuideInterface-mpi-mpd-2023-bat.pdf", "303_Plaquiste_peintre_qui_doit"]) assert.ok(docs.includes(u), u);
  for (const l of ["SEMIN CE 78 LENT", "HALOPRIM", "GORI Top Mat", "CPP Lopez"]) assert.ok(docs.includes(l), l);
  assert.ok(main.includes('href="/conseils/traces-plafond-peinture/"'));
  assert.ok(read(GUIDES[0]).includes('href="/conseils/placo-neuf-avant-peinture/"'), "le guide plafond renvoie vers le placo");
  assert.ok(read("sitemap.xml").includes("https://styleetdeco.fr/conseils/placo-neuf-avant-peinture/"));
});

test("présentation des photos : chaque image des guides a une légende et se place près de son explication", () => {
  for (const f of GUIDES) {
    const main = read(f).match(/<main[\s\S]*<\/main>/)[0];
    assert.equal((main.match(/<figcaption>/g) || []).length, (main.match(/<img /g) || []).length, `${f} : une légende par image`);
    assert.doesNotMatch(main, /class="guide-avap"/, `${f} : plus de grand avant/après en ouverture`);
  }
  const plafond = read(GUIDES[0]);
  assert.ok(plafond.indexOf("peinture-plafond-perpignan-avant-1280.webp\" alt") > plafond.indexOf('id="preparation"'), "la pièce protégée illustre la préparation");
  assert.ok(plafond.lastIndexOf("peinture-plafond-perpignan-apres-1280.webp") > plafond.indexOf('id="termine"'), "le résultat illustre la fin du chantier");
});

test("guide détapissage : guide pratique, photos gratuites Unsplash créditées, documentation Quelyd, SEMIN et HB en fin de page", () => {
  const html = read(GUIDES[3]);
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  const ids = [...main.matchAll(/<section[^>]*aria-labelledby="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["titre-page", "examiner", "colle", "fragile", "fixer", "choisir", "reprise-enduit", "apres-enduit", "direct"]);
  // Aucune photo reprise des réalisations, chaque photo d'un tiers porte auteur, licence et source.
  const imgs = [...main.matchAll(/<img [^>]*src="\.\.\/\.\.\/assets\/images\/([^"]+)"/g)].map((m) => m[1]);
  assert.equal(imgs.length, 4);
  for (const i of imgs) {
    assert.ok(i.startsWith("conseils/detapissage-"), i);
    assert.ok(existsSync(join(ROOT, "assets/images", i)), i);
  }
  const legendes = [...main.matchAll(/<figcaption>([\s\S]*?)<\/figcaption>/g)].map((m) => m[1]);
  assert.equal(legendes.length, imgs.length);
  for (const l of legendes) {
    assert.match(l, /href="https:\/\/unsplash\.com\/photos\/[^"]+"/, "source");
    assert.match(l, /href="https:\/\/unsplash\.com\/license"/, "licence");
    assert.match(l, /<span class="guide-credit">Photo <a [^>]+>[^<]+<\/a>/, "auteur, sur sa propre ligne");
    assert.match(l, /recadrée/, "mention du recadrage");
    assert.doesNotMatch(l, /notre chantier|nous avons/i, "aucune attribution à Style & Déco");
  }
  const renvoi = 'Sur un autre chantier, le papier était déjà retiré à notre arrivée. <a class="lien" href="/realisations/peinture-piece-de-vie-saint-cyprien/#platre-sejour">Voir le ratissage du séjour à Saint-Cyprien</a>.';
  assert.ok(main.includes(renvoi), "illustrations du guide et chantier explicitement distincts");
  assert.doesNotMatch(main.replace(renvoi, ""), /realisations\/|Saint-Cyprien|20 ans|Toupret|Tollens/);
  const recit = texte(main.slice(0, main.indexOf('class="guide-docs"')));
  assert.match(recit, /eau chaude et un décolleur à papier peint/, "geste confirmé par le dirigeant");
  assert.doesNotMatch(recit, /Dissoucol|Quelyd|SEMIN|HALOPRIM|HALOFIX|GORI|DTU|€|\bm²/, "ni marque, ni prix, ni surface dans le récit");
  // Seul geste confirmé par le dirigeant (10/12) : eau chaude et décolleur. Aucun autre geste attribué.
  assert.equal((recit.match(/nous utilisons/gi) || []).length, 1);
  assert.doesNotMatch(recit, /nous (avons|appliquons|lavons|ratissons)/i);
  // Formulations corrigées après vérification.
  assert.doesNotMatch(recit, /La colle se ramollit à l.eau|reprennent à la brosse dure|bloque aussi les dernières traces|rendre au mur sa planéité|Imprimer l.enduit/);
  const docs = main.slice(main.indexOf('class="guide-docs"'));
  for (const m of ["Quelyd", "SEMIN", "HB"]) assert.ok(docs.includes(`<td role="cell">${m} `), m);
  assert.equal((docs.match(/<tr role="row"><td /g) || []).length, 4, "seules les fiches liées aux gestes décrits");
  assert.ok(docs.includes("nous utilisons de l’eau chaude et du Dissoucol"), "produit confirmé, nommé en fin de page");
  assert.doesNotMatch(texte(main), /javel|volumes? d.eau/i, "conditions d’emploi renvoyées à la notice");
  assert.ok(main.includes("<h2 id=\"documentation\">Documentation</h2>"), "rubrique finale Documentation");
  assert.equal((main.match(/Demander un devis/g) || []).length, 1);
  for (const u of ["/perpignan.html", "/conseils/peinture-arrachee-autocollant-mur/", "/conseils/placo-neuf-avant-peinture/"]) assert.ok(main.includes(`href="${u}"`), u);
  assert.ok(read(GUIDES[1]).includes('href="/conseils/preparer-mur-apres-detapissage/"'), "le guide autocollant renvoie vers celui-ci");
  assert.ok(read("sitemap.xml").includes("https://styleetdeco.fr/conseils/preparer-mur-apres-detapissage/"));
});

test("rubrique Conseils : le mot « net » est banni des textes (règle du dirigeant)", () => {
  for (const f of ["conseils/index.html", ...GUIDES]) assert.doesNotMatch(texte(read(f)), /(?<![\p{L}-])(net|nets|nette|nettes)(?![\p{L}-])/iu, f);
});

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Google Favoris : lien direct officiel dans le pied de page des pages commerciales et de la rubrique Conseils, sans script tiers.
// Le script officiel (news.google.com/swg/js/v1/publisher.js) contacte Google à chaque affichage de page
// (cadre caché, scripts gstatic, journal play.google.com) avant tout clic : écarté pour la confidentialité.

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sitesite-template");
const LIEN = "https://www.google.com/preferences/favorites?q=styleetdeco.fr";
const PAGES = [
      "conseils/calcul-surface-peinture/index.html", "revetements-de-sol/index.html",
  "index.html",
  "perpignan.html",
  "peintre-saint-cyprien/index.html",
  "peintre-decorateur-saint-cyprien/index.html",
  "facade-saint-cyprien/index.html",
  "realisations/index.html",
  "realisations/ravalement-facade-maison-rodes/index.html",
  "en-bref/index.html",
  "realisations/peinture-appartement-saint-cyprien/index.html",
  "realisations/peinture-express-local-commercial-saint-nazaire/index.html",
  "realisations/peinture-interieure-maison-standing-perpignan/index.html",
  "realisations/peinture-piece-de-vie-saint-cyprien/index.html",
  "realisations/pose-sol-maison-estagel/index.html",
  "realisations/ravalement-facade-immeuble-perpignan/index.html",
  "realisations/sol-aspect-parquet-local-commercial-perpignan/index.html",
  "conseils/index.html",
  "conseils/peinture-arrachee-autocollant-mur/index.html",
  "conseils/placo-neuf-avant-peinture/index.html",
  "conseils/preparer-mur-apres-detapissage/index.html",
  "conseils/traces-plafond-peinture/index.html",
];

const toutesLesPages = (dir = SITE) =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) return n === "assets" ? [] : toutesLesPages(p);
    return n.endsWith(".html") ? [path.relative(SITE, p)] : [];
  });

test("favoris Google : un seul lien direct officiel, dans le pied de page des pages commerciales et Conseils", () => {
  for (const page of PAGES) {
    const html = readFileSync(path.join(SITE, page), "utf8");
    const pied = html.slice(html.indexOf('<footer class="pied">'));
    assert.equal(html.split(LIEN).length - 1, 1, `${page} : lien attendu une fois`);
    assert.match(pied, /<span class="pied__favoris"><a href="https:\/\/www\.google\.com\/preferences\/favorites\?q=styleetdeco\.fr" target="_blank" rel="noopener noreferrer">/, `${page} : lien hors du pied de page`);
    assert.match(pied, /Ajouter aux favoris Google<\/a>/, `${page} : libellé officiel « Ajouter aux favoris » attendu`);
  }
});

test("favoris Google : aucune autre page ne porte le lien (pages publicitaires, légales, confirmation)", () => {
  for (const page of toutesLesPages().filter((p) => !PAGES.includes(p))) {
    assert.ok(!readFileSync(path.join(SITE, page), "utf8").includes("preferences/favorites"), page);
  }
});

test("favoris Google : aucun script ni bouton Google chargé, CSP inchangée pour news.google.com", () => {
  for (const page of toutesLesPages()) {
    const html = readFileSync(path.join(SITE, page), "utf8");
    assert.ok(!/news\.google\.com|publisher\.js|google-add-preferred-source-btn/.test(html), page);
  }
  assert.ok(!readFileSync(path.join(SITE, "_headers"), "utf8").includes("news.google.com"));
});

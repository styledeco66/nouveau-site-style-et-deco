// Lot E04-L1 (validé par le dirigeant le 04/12/2026) : liens internes vers /ravalement-facade-perpignan/.
// Uniquement des liens et leurs ancres, dans des paragraphes existants : aucune classe, aucun composant ni menu modifié.
// - /realisations/ : lien vers la page ravalement Perpignan, lien vers Saint-Cyprien conservé avec une ancre précise ;
// - fiche de l'immeuble : ancre « ravalement de façade à Perpignan », lien vers la FAQ des syndics conservé ;
// - /facade-saint-cyprien/ : la zone d'intervention renvoie vers la page ravalement Perpignan (et non plus vers la FAQ) ;
// - /en-bref/ : la prestation « Rénovation de façades » renvoie vers les deux pages façade.
// L'accueil et /peintre-saint-cyprien/ restent inchangés jusqu'au suivi du 23/12/2026.
// Aucune dépendance, aucun accès réseau.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "sitesite-template");
const read = (file) => readFileSync(path.join(SITE, file), "utf8");
const RAV_HREF = "/ravalement-facade-perpignan/";
const lienRav = (html) => (html.match(/href="\/ravalement-facade-perpignan\/"/g) || []).length;

test("la page cible existe", () => {
  assert.ok(existsSync(path.join(SITE, "ravalement-facade-perpignan/index.html")));
  assert.ok(existsSync(path.join(SITE, "facade-saint-cyprien/index.html")));
});

test("changement 1 : /realisations/ renvoie vers les deux pages façade, avec la ville dans l'ancre", () => {
  const html = read("realisations/index.html");
  assert.ok(html.includes(
    `Découvrez aussi nos pages <a class="lien-clair" href="${RAV_HREF}">ravalement de façade à Perpignan</a> et <a class="lien-clair" href="/facade-saint-cyprien/">ravalement de façade à Saint-Cyprien</a>.`
  ));
  assert.ok(!html.includes(">notre service de ravalement de façade</a>"));
});

test("changement 2 : fiche de l'immeuble, ancre « ravalement de façade à Perpignan » et FAQ des syndics conservée", () => {
  const html = read("realisations/ravalement-facade-immeuble-perpignan/index.html");
  assert.ok(html.includes(`découvrez notre service de <a class="lien" href="${RAV_HREF}">ravalement de façade à Perpignan</a> et notre page`));
  assert.ok(html.includes('<a class="lien" href="/perpignan.html#faq-perpignan">comment se déroule le ravalement d\'un immeuble</a>'));
  assert.equal(lienRav(html), 1);
});

test("changement 3 : la zone d'intervention de la page façade renvoie vers la page ravalement Perpignan, sans répéter l'expression", () => {
  const html = read("facade-saint-cyprien/index.html");
  const zone = html.match(/<p class="zone-carte__texte">[\s\S]*?<\/p>/);
  assert.ok(zone, "paragraphe de la zone d'intervention");
  assert.ok(zone[0].includes(`Nous réalisons aussi le <a class="lien" href="${RAV_HREF}">ravalement de façade à Perpignan</a>.`));
  assert.equal((zone[0].match(/ravalement de façade à Perpignan/g) || []).length, 1);
  assert.ok(!zone[0].includes("#faq-perpignan"));
  // Le lien vers la page peintre à Saint-Cyprien est conservé.
  assert.ok(zone[0].includes('<a class="lien" href="/peintre-saint-cyprien/">peintre à Saint-Cyprien</a>'));
});

test("changement 4 : /en-bref/, la prestation « Rénovation de façades » renvoie vers les deux pages façade", () => {
  const html = read("en-bref/index.html");
  assert.ok(html.includes(
    `<li>Rénovation de façades : <a href="/facade-saint-cyprien/">ravalement à Saint-Cyprien</a> et <a href="${RAV_HREF}">ravalement à Perpignan</a></li>`
  ));
});

test("hors lot : l'accueil et /peintre-saint-cyprien/ ne lient pas la page ravalement, le menu « Façades » est inchangé", () => {
  for (const page of ["index.html", "peintre-saint-cyprien/index.html"]) assert.equal(lienRav(read(page)), 0, page);
  for (const page of ["realisations/index.html", "realisations/ravalement-facade-immeuble-perpignan/index.html", "facade-saint-cyprien/index.html", "en-bref/index.html"]) {
    assert.ok(/<a href="\/facade-saint-cyprien\/"[^>]*>Façades<\/a>/.test(read(page)), `menu « Façades » : ${page}`);
  }
});

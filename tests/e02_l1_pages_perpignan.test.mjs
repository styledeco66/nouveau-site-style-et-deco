// Lot E02-L1 (décision du dirigeant du 03/12/2026) : rôle des trois pages Perpignan.
// - /ravalement-facade-perpignan/ : indexable, reliée depuis la carte façade de /perpignan.html et depuis la fiche chantier ;
//   texte propre à Perpignan (moins de 30 % de texte commun avec /facade-saint-cyprien/, hors blocs communs du site).
// - /perpignan.html : page principale pour la peinture intérieure (aucun lien de la page ravalement vers la page dédiée).
// - /peinture-interieure-perpignan/ : réservée aux annonces, noindex,follow, hors sitemap, toujours servie (pas de redirection).
// Aucune dépendance, aucun accès réseau.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "sitesite-template");
const read = (file) => readFileSync(path.join(SITE, file), "utf8");
const RAV = "ravalement-facade-perpignan/index.html";
const INT = "peinture-interieure-perpignan/index.html";

test("carte « Peinture extérieure et façades » de /perpignan.html : lien vers le ravalement à Perpignan", () => {
  const html = read("perpignan.html");
  assert.match(html, /Voir aussi notre page <a class="lien" href="\/ravalement-facade-perpignan\/">ravalement de façade à Perpignan<\/a>\./);
  assert.doesNotMatch(html, /ravalement de façade à Saint-Cyprien<\/a>/);
  // Le menu « Façades » (toutes les pages) n'est pas concerné par le lot.
  assert.equal((html.match(/<a href="\/facade-saint-cyprien\/">Façades<\/a>/g) || []).length, 2);
});

test("fiche chantier de l'immeuble : le lien « ravalement de façade à Perpignan » mène à la page Perpignan", () => {
  const html = read("realisations/ravalement-facade-immeuble-perpignan/index.html");
  // Ancre précisée par le lot E04-L1 (ville ajoutée).
  assert.match(html, /<a class="lien" href="\/ravalement-facade-perpignan\/">ravalement de façade à Perpignan<\/a>/);
  assert.doesNotMatch(html, /href="\/facade-saint-cyprien\/">ravalement de façade<\/a>/);
});

test("seule la page intérieure dédiée aux annonces est en noindex ; elle reste servie, canonique sur elle-même, hors sitemap", () => {
  const html = read(INT);
  assert.match(html, /<meta name="robots" content="noindex,follow" \/>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/styleetdeco\.fr\/peinture-interieure-perpignan\/" \/>/);
  assert.match(html, /name="lead_perpignan"/, "formulaire inchangé");
  assert.ok(!read("sitemap.xml").includes("/peinture-interieure-perpignan/"));
  assert.doesNotMatch(read("_redirects"), /peinture-interieure-perpignan/, "aucune redirection de la page");
  assert.doesNotMatch(read("robots.txt"), /Disallow:\s*\S/, "robots.txt n'interdit rien (AdsBot compris)");
  for (const file of ["index.html", "perpignan.html", RAV, "peintre-saint-cyprien/index.html", "facade-saint-cyprien/index.html", "en-bref/index.html", "realisations/index.html"]) {
    assert.doesNotMatch(read(file), /noindex/i, `${file} doit rester indexable`);
  }
});

test("la page ravalement ne renvoie plus vers la page intérieure dédiée ; elle renvoie vers /perpignan.html", () => {
  const html = read(RAV);
  assert.doesNotMatch(html, /href="\/peinture-interieure-perpignan\/"/);
  assert.match(html, /Pour la peinture intérieure et une vue d'ensemble de nos travaux, consultez notre page <a class="lien" href="\/perpignan\.html">peintre à Perpignan<\/a>\./);
});

test("page ravalement : titre, H1, description et formulaire inchangés", () => {
  const html = read(RAV);
  assert.match(html, /<title>Ravalement de façade à Perpignan \(66000\) \| Style &amp; Déco<\/title>/);
  assert.match(html, /<h1 class="d" id="titre-heros"[^>]*>Ravalement de façade à <span class="nb">Perpignan<\/span> \(66000\)/);
  assert.match(html, /<meta name="robots" content="index,follow,max-image-preview:large" \/>/);
  assert.match(html, /name="lead_perpignan"/);
  assert.equal((html.match(/<li class="etape-bloc/g) || []).length, 8, "toujours 8 étapes illustrées");
  assert.equal((html.match(/<span class="case"/g) || []).length, 5, "toujours 5 points de diagnostic");
});

test("page ravalement : moins de 30 % de texte commun avec la page façade de Saint-Cyprien (hors blocs communs du site)", () => {
  const COMMUNS = /^(Assurés|Ils nous ont|Demandez votre devis)/;
  const sections = (file) => {
    const body = read(file).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/g, " ");
    return body.split(/(?=<section)/).filter((s) => s.startsWith("<section")).map((s) => {
      const h = (s.match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/) || [, ""])[1].replace(/<[^>]+>/g, "").trim();
      const words = s.replace(/<[^>]+>/g, " ").replace(/&#39;|&rsquo;/g, "'").toLowerCase().match(/[\p{L}\p{N}_]+/gu) || [];
      return { h, words };
    });
  };
  const shingles = (w) => new Set(w.slice(0, Math.max(0, w.length - 4)).map((_, i) => w.slice(i, i + 5).join(" ")));
  const ref = new Set(sections("facade-saint-cyprien/index.html").flatMap(({ words }) => [...shingles(words)]));
  let total = 0;
  let communs = 0;
  for (const { h, words } of sections(RAV)) {
    if (COMMUNS.test(h)) continue;
    const s = shingles(words);
    total += s.size;
    for (const x of s) if (ref.has(x)) communs += 1;
  }
  assert.ok(total > 500, "corps de page mesuré");
  assert.ok(communs / total < 0.3, `texte commun : ${Math.round((100 * communs) / total)} %`);
});

test("redirections O1 : /réalisations/ (avec accent) et l'ancienne adresse enduit-marmorino", () => {
  const r = read("_redirects");
  assert.match(r, /^\/r%C3%A9alisations \/realisations\/ 301$/m);
  assert.match(r, /^\/r%C3%A9alisations\/\* \/realisations\/:splat 301$/m);
  assert.match(r, /^\/realisations\/enduit-marmorino\/ \/realisations\/peinture-interieure-maison-standing-perpignan\/ 301$/m);
  assert.match(r, /^\/realisations\/enduit-marmorino \/realisations\/peinture-interieure-maison-standing-perpignan\/ 301$/m);
});

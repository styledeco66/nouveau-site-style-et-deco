// Lot 3A : intégrité des photographies (références, dimensions, alt, confidentialité, poids).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../sitesite-template", import.meta.url));
const IMAGES = join(ROOT, "assets/images");
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
const htmlFiles = walk(ROOT).filter((f) => f.endsWith(".html"));
const read = (f) => readFileSync(f, "utf8");
const IMG_EXT = /\.(?:webp|jpe?g|png|avif|gif|svg)$/i;

function localRefs(file, text) {
  const refs = [];
  for (const m of text.matchAll(/(?:src|href|srcset|content)="([^"]+)"|url\("([^")]+)"\)/g)) {
    for (const part of (m[1] || m[2]).split(",")) {
      const u = part.trim().split(/\s+/)[0].split("?")[0];
      if (!IMG_EXT.test(u)) continue;
      if (u.startsWith("https://styleetdeco.fr/")) refs.push(join(ROOT, u.slice("https://styleetdeco.fr/".length)));
      else if (u.startsWith("/")) refs.push(join(ROOT, u));
      else if (!/^(https?:|data:)/.test(u)) refs.push(resolve(dirname(file), u));
    }
  }
  return refs;
}

test("toutes les images référencées (HTML, CSS, sitemap) existent", () => {
  const files = [...htmlFiles, join(ROOT, "assets/css/style.css"), join(ROOT, "sitemap.xml")];
  for (const f of files) {
    for (const ref of localRefs(f, read(f))) assert.ok(existsSync(ref), `${relative(ROOT, f)} → ${relative(ROOT, ref)} introuvable`);
  }
});

test("les fichiers retirés (JPEG avec GPS, ancien logo) ne sont plus servis ni référencés", () => {
  const removed = ["peinture-plafond-perpignan-avant.jpg", "peinture-plafond-perpignan-apres.jpg",
    "chantier-st-cyprien.jpg", "logo-fin.webp", "real-1-2.webp", "real-2.webp", "real-3.webp", "real-4.webp"];
  for (const n of removed) assert.ok(!existsSync(join(IMAGES, n)), `${n} ne doit plus être déployé`);
  const corpus = [...htmlFiles, join(ROOT, "assets/css/style.css"), join(ROOT, "sitemap.xml")].map(read).join("\n");
  for (const n of removed) assert.ok(!corpus.includes(`/${n}`), `${n} encore référencé`);
  const redirects = read(join(ROOT, "_redirects"));
  for (const n of removed) {
    const line = redirects.split("\n").find((l) => l.startsWith(`/assets/images/${n} `));
    assert.ok(line, `redirection 301 manquante pour ${n}`);
    const target = line.split(/\s+/)[1];
    assert.ok(existsSync(join(ROOT, target)), `cible de redirection absente : ${target}`);
  }
});

test("aucune image publiée ne contient de coordonnées GPS ou d'EXIF de localisation", () => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/check-image-metadata.mjs", import.meta.url))], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("chaque <img> a un alt et des dimensions ; un texte alternatif non vide est descriptif (vide seulement pour une image décorative)", () => {
  for (const f of htmlFiles) {
    for (const [tag] of read(f).matchAll(/<img\b[^>]*>/gs)) {
      assert.match(tag, /\balt="/, `${relative(ROOT, f)} : alt manquant`);
      assert.match(tag, /\bwidth="\d+"/, `${relative(ROOT, f)} : width manquant`);
      assert.match(tag, /\bheight="\d+"/, `${relative(ROOT, f)} : height manquant`);
      const alt = tag.match(/\balt="([^"]*)"/)[1];
      if (alt !== "") assert.ok(alt.length >= 12 && alt.length <= 200, `alt trop court/long : ${alt}`);
    }
  }
});

test("l'image principale du premier écran est chargée en priorité et les autres photos sont différées", () => {
  const html = read(join(ROOT, "index.html"));
  assert.match(html, /<div class="heros__fond[^>]*>\s*(?:<picture>(?:<source[^>]*>)*)?<img[^>]*class="is-on"[^>]*fetchpriority="high"/);
});

test("poids : aucune image servie ne dépasse 260 Ko (hors logo/favicons déjà légers)", () => {
  for (const f of readdirSync(IMAGES)) assert.ok(statSync(join(IMAGES, f)).size <= 260_000, `${f} dépasse 260 Ko`);
});

test("chaque source AVIF est suivie de son repli WebP, pour le même écran et le même nom de fichier", () => {
  let sources = 0;
  for (const f of htmlFiles) {
    const html = read(f);
    for (const m of html.matchAll(/<source media="([^"]+)" type="image\/avif" srcset="([^"]+)\.avif"[^>]*>/g)) {
      const suite = html.slice(m.index + m[0].length);
      assert.ok(suite.startsWith(`<source media="${m[1]}" srcset="${m[2]}.webp"`), `${relative(ROOT, f)} : repli WebP absent après ${m[2]}.avif`);
      sources += 1;
    }
    assert.equal((html.match(/\.avif"/g) || []).length, (html.match(/type="image\/avif"/g) || []).length, `${relative(ROOT, f)} : AVIF hors <source> typée`);
  }
  assert.ok(sources > 0, "aucune source AVIF trouvée");
});

test("bandeau défilant : photos différées dans la page, puis chargées par le script dès que la page est prête", () => {
  const app = read(join(ROOT, "assets/js/app.js"));
  assert.match(app, /\$\$\("\.defile img\[loading='lazy'\]"\)/, "le script doit cibler les photos différées du bandeau");
  assert.match(app, /im\.loading = "eager"/, "le script doit lancer leur chargement");
  assert.match(app, /addEventListener\("load", chargerDefile\)/, "le chargement part à la fin du chargement de la page");
  for (const page of ["index.html", "perpignan.html", "peintre-saint-cyprien/index.html", "facade-saint-cyprien/index.html", "peinture-interieure-perpignan/index.html", "ravalement-facade-perpignan/index.html", "realisations/index.html"]) {
    const zone = read(join(ROOT, page)).match(/<div class="defile"[\s\S]*?\n {2}<\/div>/)[0];
    const images = zone.match(/<img\b[^>]*>/g);
    assert.equal(images.length, 22, `${page} : photos du bandeau`);
    images.forEach((tag, rang) => {
      // les deux premières, visibles dès l'arrivée sur le bandeau, se chargent d'emblée ; les 20 autres sont différées
      if (rang < 2) assert.doesNotMatch(tag, /\bloading=/, `${page} : les deux premières photos du bandeau ne doivent pas être différées`);
      else assert.match(tag, /\bloading="lazy"/, `${page} : photo du bandeau non différée`);
      assert.match(tag, /\bwidth="\d+"/);
      assert.match(tag, /\bheight="\d+"/);
    });
  }
});

test("carte : fond externe différé, communes et trajets conservés dans la page", () => {
  const fond = "assets/images/carte/fond-carte-roussillon-v1.svg";
  assert.match(read(join(ROOT, fond)), /<style>\.c-terre\{fill:#EEF1F5\}/, "le fond doit porter ses propres couleurs");
  for (const page of ["perpignan.html", "peintre-saint-cyprien/index.html", "facade-saint-cyprien/index.html", "peinture-interieure-perpignan/index.html", "ravalement-facade-perpignan/index.html"]) {
    const html = read(join(ROOT, page));
    assert.match(html, /<img class="carte__fond" src="[./]*assets\/images\/carte\/fond-carte-roussillon-v1\.svg"[^>]*loading="lazy"/, page);
    assert.ok(!html.includes('class="c-eau"'), `${page} : fond de carte encore dans la page`);
    assert.equal((html.match(/class="trajet(?: trajet--defaut)?"/g) || []).length, 25, `${page} : trajets`);
    assert.equal((html.match(/<g class="pt[ "]/g) || []).length, 26, `${page} : communes`);
  }
});

test("sitemap : aucune image décorative présentée comme réalisation, titres sans lieu non confirmé", () => {
  const xml = read(join(ROOT, "sitemap.xml"));
  assert.ok(!xml.includes("banniere-facade"), "image décorative dans le sitemap");
  const home = xml.slice(xml.indexOf("<loc>https://styleetdeco.fr/</loc>"), xml.indexOf("perpignan.html"));
  assert.ok(!/Perpignan|m²/.test(home), "titre d'image d'accueil avec lieu non confirmé");
});

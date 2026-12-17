// Étape 6 : réponses de conseil rattachées à leurs chantiers (maillage interne par le contexte).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../sitesite-template", import.meta.url));
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const cible = (href) => join(ROOT, href, "index.html");

test("Perpignan : la question sur le ratissage est visible, balisée à l'identique et renvoie vers le chantier de Saint-Cyprien", () => {
  const html = read("perpignan.html");
  const question = "Quand faut-il ratisser un mur avant de le peindre ?";
  const m = html.match(new RegExp(`<details><summary>${question.replace("?", "\\?")}</summary><p>([\\s\\S]*?)</p></details>`));
  assert.ok(m, "question visible");
  assert.match(m[1], /<a class="lien" href="\/realisations\/peinture-piece-de-vie-saint-cyprien\/">/);
  assert.ok(existsSync(cible("/realisations/peinture-piece-de-vie-saint-cyprien")));
  const blocs = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((b) => JSON.parse(b[1]));
  const faq = blocs.find((b) => b["@type"] === "FAQPage");
  const q = faq.mainEntity.find((e) => e.name === question);
  assert.ok(q, "question balisée");
  assert.equal(q.acceptedAnswer.text, m[1].replace(/<[^>]+>/g, ""));
  assert.match(m[1], /^Le ratissage est recommandé lorsque les murs présentent des irrégularités, des défauts de surface ou nécessitent une préparation approfondie avant peinture\. Il consiste à appliquer un enduit sur l'ensemble du support afin d'obtenir une surface plus régulière et homogène\. Sa nécessité dépend de l'état des murs et du niveau de finition recherché\. Nous déterminons la préparation adaptée lors de l'étude de votre projet\./);
  assert.equal(faq.mainEntity.length, 9);
  assert.equal([...html.matchAll(/<details\b/g)].length, 9);
});

test("accueil : la réponse sur les finitions renvoie vers la maison de standing de Perpignan, sans nouvelle question", () => {
  const html = read("index.html");
  const m = html.match(/<details><summary>Quelles finitions recommandez-vous \?<\/summary><p>([\s\S]*?)<\/p><\/details>/);
  assert.ok(m);
  assert.match(m[1], /^Ça dépend des pièces et de la lumière\. Mat pour atténuer visuellement les petites irrégularités, velours pour l'équilibre, satiné pour zones sollicitées\./);
  assert.match(m[1], /<a class="lien" href="\/realisations\/peinture-interieure-maison-standing-perpignan\/">la maison de 300 m² à Perpignan<\/a> : enduits décoratifs Marmorino et papiers peints panoramiques\.$/);
  assert.ok(existsSync(cible("/realisations/peinture-interieure-maison-standing-perpignan")));
  assert.equal([...html.matchAll(/<details\b/g)].length, 9);
});

test("Perpignan : le déroulement d'un ravalement d'immeuble reprend uniquement les étapes documentées sur le chantier et renvoie vers lui", () => {
  const html = read("perpignan.html");
  const question = "Comment se déroule le ravalement de la façade d'un immeuble ?";
  const m = html.match(new RegExp(`<details><summary>${question.replace("?", "\\?")}</summary><p>([\\s\\S]*?)</p></details>`));
  assert.ok(m, "question visible");
  assert.match(m[1], /<a class="lien" href="\/realisations\/ravalement-facade-immeuble-perpignan\/">le ravalement d'un immeuble à Perpignan<\/a> étape par étape\.$/);
  const chantier = read("realisations/ravalement-facade-immeuble-perpignan/index.html").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  for (const fait of ["échafaudage", "entreprise spécialisée", "haute pression", "anti-mousse", "armatures", "anticorrosion", "primaire fixateur", "deux couches", "D2", "chaque matin"]) {
    assert.ok(chantier.includes(fait), `fait non documenté sur le chantier : ${fait}`);
    assert.ok(m[1].includes(fait), `fait absent de la réponse : ${fait}`);
  }
  assert.doesNotMatch(m[1], /garantie|prix|€|délai de \d|jours|semaines/i, "aucun engagement ni chiffre ajouté");
});

const texte = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("Perpignan : la réponse sur le papier peint est visible, balisée à l'identique, fondée sur des chantiers publiés et sans engagement", () => {
  const html = read("perpignan.html");
  const question = "Posez-vous et déposez-vous du papier peint ?";
  const m = html.match(new RegExp(`<details><summary>${question.replace("?", "\\?")}</summary><p>([\\s\\S]*?)</p></details>`));
  assert.ok(m, "question visible");
  const blocs = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((b) => JSON.parse(b[1]));
  const q = blocs.find((b) => b["@type"] === "FAQPage").mainEntity.find((e) => e.name === question);
  assert.ok(q, "question balisée");
  assert.equal(q.acceptedAnswer.text, m[1].replace(/<[^>]+>/g, ""));
  assert.match(m[1], /<a class="lien" href="\/realisations\/peinture-interieure-maison-standing-perpignan\/">les papiers peints panoramiques d'une maison de 300 m² à Perpignan<\/a> étape par étape\.$/);
  const maison = texte(read("realisations/peinture-interieure-maison-standing-perpignan/index.html"));
  const piece = texte(read("realisations/peinture-piece-de-vie-saint-cyprien/index.html"));
  assert.ok(maison.includes("papiers peints panoramiques"));
  for (const fait of ["impression", "ratissé"]) assert.ok(piece.includes(fait), `fait non documenté sur le chantier de Saint-Cyprien : ${fait}`);
  assert.ok(texte(read("en-bref/index.html")).includes("Pose et dépose de papier peint"), "pose et dépose confirmées dans la fiche de synthèse");
  assert.doesNotMatch(m[1], /garantie|prix|€|délai de \d|jours|semaines/i, "aucun engagement ni chiffre ajouté");
});

test("Perpignan : les cartes de prestation renvoient vers les chantiers qui les illustrent (Saint-Nazaire, Estagel, papiers peints)", () => {
  const html = read("perpignan.html");
  for (const [href, ancre] of [
    ["/realisations/peinture-express-local-commercial-saint-nazaire/", "remise en peinture express d'un local commercial à Saint-Nazaire"],
    ["/realisations/pose-sol-maison-estagel/", "ragréage et pose de sol dans une maison à Estagel"],
    ["/realisations/peinture-interieure-maison-standing-perpignan/", "maison de standing de 300 m² à Perpignan"],
  ]) {
    assert.ok(html.includes(`<a class="lien" href="${href}">${ancre}</a>`), `lien manquant : ${ancre}`);
    assert.ok(existsSync(cible(href)), href);
  }
  assert.match(html, /<p>Dépose et pose de papier peint, y compris de papiers peints panoramiques\.<\/p>/);
});

test("page façade et fiches : liens de rééquilibrage vers la galerie, le chantier, la page ravalement Perpignan et les réponses de la page Perpignan", () => {
  const facade = read("facade-saint-cyprien/index.html");
  assert.ok(facade.includes('<a class="lien" href="/realisations/ravalement-facade-immeuble-perpignan/">notre chantier de ravalement à Perpignan</a>'));
  assert.ok(facade.includes('<a class="lien" href="/realisations/">toutes nos réalisations</a>'));
  // Lot E04-L1 : la page façade renvoie vers la page ravalement Perpignan (et non plus vers la FAQ de Perpignan).
  assert.ok(facade.includes('<a class="lien" href="/ravalement-facade-perpignan/">ravalement de façade à Perpignan</a>'));
  assert.ok(!facade.includes('href="/perpignan.html#faq-perpignan"'));
  assert.match(read("perpignan.html"), /<section class="sec" id="faq-perpignan"/);
  for (const [fiche, ancre] of [
    ["realisations/ravalement-facade-immeuble-perpignan/index.html", "comment se déroule le ravalement d'un immeuble"],
    ["realisations/peinture-interieure-maison-standing-perpignan/index.html", "nos réponses à Perpignan"],
    ["realisations/peinture-piece-de-vie-saint-cyprien/index.html", "notre réponse sur le ratissage"],
  ]) assert.ok(read(fiche).includes(`<a class="lien" href="/perpignan.html#faq-perpignan">${ancre}</a>`), `${fiche} : ${ancre}`);
});

test("conversion : barre du bas à trois boutons (appel, rappel, devis) et bouton devis du menu sur toutes les pages à barre", () => {
  const pages = ["index.html", "perpignan.html", "peintre-saint-cyprien/index.html", "facade-saint-cyprien/index.html", "en-bref/index.html", "realisations/index.html", "legal/mentions-legales.html", "legal/politique-confidentialite.html",
    "realisations/ravalement-facade-immeuble-perpignan/index.html", "realisations/peinture-interieure-maison-standing-perpignan/index.html", "realisations/peinture-piece-de-vie-saint-cyprien/index.html",
    "realisations/peinture-appartement-saint-cyprien/index.html",
    "realisations/pose-sol-maison-estagel/index.html", "realisations/sol-aspect-parquet-local-commercial-perpignan/index.html", "realisations/peinture-express-local-commercial-saint-nazaire/index.html"];
  for (const page of pages) {
    const html = read(page);
    const bar = html.match(/<div class="barre-mobile js-barre-mobile">([\s\S]*?)<\/div>/)[1];
    const roles = [...bar.matchAll(/<(a|button)\b[^>]*class="btn [^"]*(js-appel|js-ouvrir-rappel|js-devis)[^"]*"/g)].map((m) => m[2]);
    assert.deepEqual(roles, ["js-appel", "js-ouvrir-rappel", "js-devis"], `${page} : barre du bas`);
    assert.match(bar, /<button class="btn btn--rappel js-ouvrir-rappel" type="button">Être rappelé<\/button>/, page);
    assert.ok(html.includes("js-dialog") && html.includes("js-flottant"), `${page} : la fenêtre de rappel existe`);
    assert.doesNotMatch(bar, /30 ?min|demain|lundi/i, `${page} : aucun engagement d'horaire ajouté dans la barre`);
  }
  const css = read("assets/css/style.css");
  assert.match(css, /\.barre-mobile\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
  assert.match(css, /\.flottant \.btn\{background:var\(--nuit\)/);
});

test("rubrique Conseils : bouton « Être rappelé » identique à celui de l'accueil, sur les pages actuelles et à venir", () => {
  const flottant = (html) => html.match(/<div class="flottant js-flottant">.*<\/div>/)[0];
  const modele = flottant(read("index.html"));
  const dossiers = readdirSync(join(ROOT, "conseils"), { withFileTypes: true }).filter((d) => d.isDirectory());
  const pages = ["conseils/index.html", ...dossiers.map((d) => `conseils/${d.name}/index.html`)];
  assert.ok(pages.length >= 4);
  for (const page of pages) {
    const html = read(page);
    assert.equal(flottant(html), modele, `${page} : même libellé que l'accueil`);
    assert.doesNotMatch(html, /\.flottant\b[^{}\n]*\{/, `${page} : aucun style propre à la page sur le bouton`);
  }
  assert.doesNotMatch(read("assets/css/conseils.css"), /flottant/);
});

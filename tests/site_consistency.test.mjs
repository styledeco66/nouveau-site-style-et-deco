import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Cohérence de l'identité, des données structurées, des métadonnées et du maillage (lot 2).
// Aucune dépendance, aucun accès réseau.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "sitesite-template");
const ORIGIN = "https://styleetdeco.fr";
const BIZ = `${ORIGIN}/#business`;
const SITE_ID = `${ORIGIN}/#website`;
const PUBLIC_PAGES = {
  "index.html": `${ORIGIN}/`,
  "perpignan.html": `${ORIGIN}/perpignan.html`,
  "peintre-saint-cyprien/index.html": `${ORIGIN}/peintre-saint-cyprien/`,
  "facade-saint-cyprien/index.html": `${ORIGIN}/facade-saint-cyprien/`,
  "artisan-peintre-perpignan/index.html": `${ORIGIN}/artisan-peintre-perpignan/`,
  "peinture-interieure-perpignan/index.html": `${ORIGIN}/peinture-interieure-perpignan/`,
  "ravalement-facade-perpignan/index.html": `${ORIGIN}/ravalement-facade-perpignan/`,
  "en-bref/index.html": `${ORIGIN}/en-bref/`,
};
// Lot E02-L1 (décision du dirigeant, 03/12/2026) : page réservée aux annonces, non indexée et hors sitemap.
const ANNONCES_SEULEMENT = ["peinture-interieure-perpignan/index.html", "artisan-peintre-perpignan/index.html"];
const OTHER_PAGES = ["merci.html", "merci-rappel.html", "lead-rate-limited.html", "legal/mentions-legales.html", "legal/politique-confidentialite.html"];

const read = (file) => readFileSync(path.join(SITE, file), "utf8");
const decode = (text) =>
  text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
const squash = (text) => decode(text).replace(/\s+/g, " ").trim();
const plain = (html) => squash(html.replace(/<[^>]+>/g, " ")).replace(/\s+([,.])/g, "$1");
const visibleText = (html) =>
  squash(html.split("</head>")[1].replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " "));

const jsonLd = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
const nodesOf = (html) => jsonLd(html).flatMap((block) => (block["@graph"] ? block["@graph"] : [block]));
const allNodes = () =>
  Object.keys(PUBLIC_PAGES).flatMap((file) => nodesOf(read(file)).map((node) => ({ file, node })));
const typesOf = (node) => [].concat(node["@type"]);

test("tous les blocs JSON-LD sont du JSON valide et utilisent le contexte schema.org", () => {
  for (const file of Object.keys(PUBLIC_PAGES)) {
    const blocks = jsonLd(read(file));
    assert.ok(blocks.length >= 1, file);
    for (const block of blocks) assert.equal(block["@context"], "https://schema.org", file);
  }
});

test("une seule identité d'entreprise : HousePainter @id stable, définie une seule fois, sur l'accueil", () => {
  const businesses = allNodes().filter(({ node }) => typesOf(node).some((type) => ["HousePainter", "LocalBusiness", "Organization"].includes(type)));
  assert.equal(businesses.length, 1, "aucune autre entité d'entreprise (Perpignan, façade, Saint-Cyprien)");
  assert.equal(businesses[0].file, "index.html");
  assert.equal(businesses[0].node["@id"], BIZ);
  assert.deepEqual(typesOf(businesses[0].node), ["HousePainter"]);
});

test("l'entité utilise le nom commercial « Style & Déco » et ses variantes secondaires", () => {
  const { node } = allNodes().find(({ node }) => node["@id"] === BIZ);
  assert.equal(node.name, "Style & Déco");
  assert.deepEqual(node.alternateName, ["Style et Deco", "Style et Déco"]);
  const site = allNodes().find(({ node }) => node["@id"] === SITE_ID).node;
  assert.equal(site.name, "Style & Déco");
  assert.deepEqual(site.alternateName, ["Style et Deco", "Style et Déco"]);
});

test("les coordonnées du balisage correspondent au texte visible des pages", () => {
  const { node } = allNodes().find(({ node }) => node["@id"] === BIZ);
  assert.equal(node.telephone, "+33650756242");
  const home = read("index.html");
  assert.ok(home.includes("tel:+33650756242"));
  assert.ok(home.includes(`mailto:${node.email}`));
  const legal = squash(read("legal/mentions-legales.html"));
  assert.ok(legal.includes(`${node.address.streetAddress}, ${node.address.postalCode} ${node.address.addressLocality}`), "adresse = mentions légales");
  assert.ok(legal.includes(node.identifier.value), "SIRET = mentions légales");
  assert.equal(node.address.addressCountry, "FR");
});

test("aucune donnée non confirmée ni interdite : prix, avis notés, géolocalisation, prestations non exercées", () => {
  for (const { file, node } of allNodes()) {
    for (const forbidden of ["openingHours", "priceRange", "aggregateRating", "review", "geo"]) {
      assert.ok(!(forbidden in node), `${file} : ${forbidden} ne doit pas être renseigné sans confirmation`);
    }
    assert.ok(!typesOf(node).some((type) => ["Review", "AggregateRating", "Offer"].includes(type) && type !== "Offer"), file);
  }
  const text = Object.keys(PUBLIC_PAGES).map(read).join(" ");
  assert.doesNotMatch(text, /nettoyage de toiture|nettoyage toiture/i, "prestation non exercée");
});

test("la zone d'intervention du balisage se limite aux communes de la carte interactive (confirmées le 01/12/2026), plus le département", () => {
  const { node } = allNodes().find(({ node }) => node["@id"] === BIZ);
  const carte = [...read("perpignan.html").matchAll(/<g class="pt[^"]*" data-c="([^"]+)"/g)].map((m) => m[1]);
  const noms = node.areaServed.map((area) => area.name);
  assert.deepEqual(noms.slice(0, 2), ["Saint-Cyprien", "Perpignan"]);
  assert.equal(noms.at(-1), "Pyrénées-Orientales");
  assert.deepEqual([...noms.slice(0, -1)].sort(), [...carte].sort());
});

test("sameAs : le profil Google reste en premier, suivi des seuls profils vérifiés (hasMap inchangé)", () => {
  const { node } = allNodes().find(({ node }) => node["@id"] === BIZ);
  const google = "https://www.google.com/maps?cid=3698755901832647189";
  assert.deepEqual(node.sameAs, [
    google,
    "https://saint-cyprien.com/commerce/style-deco/",
    "https://www.tourisme-saint-cyprien.com/commerce-service/style-deco/",
    "https://www.pagesjaunes.fr/pros/65555328",
    "https://www.choisir-mon-artisan.fr/artisans/nicolas-pluchart-saint-cyprien",
    "https://www.manikalo.fr/pros/style-deco/",
    "https://www.houzz.fr/professionnels/peintre-et-poseur-de-revetements-muraux/style-et-deco-pfvwfr-pf~508883836",
    "https://travauxsereins.fr/artisans/style-et-deco",
    "https://www.facebook.com/style.deco66/",
    "https://www.instagram.com/styleetdeco66/",
    "https://www.tiktok.com/@lerefletdevosenvies",
    "https://www.youtube.com/@Styleetdeco",
  ]);
  assert.equal(node.hasMap, google);
  assert.ok(read("index.html").includes(`href="${google}"`));
});

test("chaque @id référencé existe dans le site ; chaque prestation du catalogue est définie une fois", () => {
  const defined = new Set();
  const referenced = new Set();
  const visit = (value, isDefinition = false) => {
    if (Array.isArray(value)) return value.forEach((item) => visit(item));
    if (!value || typeof value !== "object") return;
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === "@id") referenced.add(value["@id"]);
    else if (value["@id"] && value["@type"]) defined.add(value["@id"]);
    for (const [key, child] of Object.entries(value)) if (!key.startsWith("@")) visit(child);
  };
  const seen = new Map();
  for (const { file, node } of allNodes()) {
    if (node["@id"] && !node["@id"].endsWith("#webpage") && !node["@id"].endsWith("#breadcrumb")) {
      seen.set(node["@id"], (seen.get(node["@id"]) || 0) + 1);
    }
    visit(node);
  }
  for (const id of referenced) assert.ok(defined.has(id), `@id référencé mais non défini : ${id}`);
  for (const [id, count] of seen) assert.equal(count, 1, `@id défini plusieurs fois : ${id}`);
  const business = allNodes().find(({ node }) => node["@id"] === BIZ).node;
  const catalog = business.hasOfferCatalog.itemListElement.map((offer) => offer.itemOffered["@id"]);
  assert.equal(catalog.length, new Set(catalog).size);
  for (const id of catalog) assert.ok(defined.has(id), id);
});

test("les prestations balisées sont exactement les prestations confirmées et sont présentes dans le texte visible de l'accueil", () => {
  const services = allNodes().filter(({ node }) => typesOf(node).includes("Service")).map(({ node }) => node.name);
  assert.deepEqual(services, [
    "Peinture intérieure",
    "Peinture extérieure",
    "Rénovation de façades",
    "Enduits de préparation et de finition, dont enduits projetés mécaniquement",
    "Enduits décoratifs",
    "Bandes et joints de plaques de plâtre",
    "Rénovation après dégât des eaux",
    "Parquets et revêtements de sol",
    "Sols souples et revêtements LVT",
    "Pose et dépose de papier peint",
  ]);
  const home = visibleText(read("index.html"));
  for (const phrase of ["Peinture intérieure", "Peinture extérieure", "Enduits décoratifs", "Parquet & revêtements de sol", "enduits projetés mécaniquement", "bandes et joints de plaques de plâtre", "rénovation de façades", "dégât des eaux", "revêtements LVT"]) {
    assert.ok(home.toLowerCase().includes(phrase.toLowerCase()), `visible sur l'accueil : ${phrase}`);
  }
});

test("chaque page publique a un WebPage dont l'URL est sa canonique, et un fil d'Ariane (sauf l'accueil)", () => {
  for (const [file, url] of Object.entries(PUBLIC_PAGES)) {
    const html = read(file);
    assert.ok(html.includes(`<link rel="canonical" href="${url}" />`), `${file} : canonique`);
    const nodes = nodesOf(html);
    const page = nodes.find((node) => typesOf(node).includes("WebPage"));
    assert.equal(page.url, url, file);
    assert.equal(page["@id"], `${url}#webpage`);
    assert.equal(page.isPartOf["@id"], SITE_ID);
    assert.ok(page.about.some((entry) => entry["@id"] === BIZ));
    const crumbs = nodes.filter((node) => typesOf(node).includes("BreadcrumbList"));
    if (file === "index.html") assert.equal(crumbs.length, 0);
    else {
      assert.equal(crumbs.length, 1, file);
      const items = crumbs[0].itemListElement;
      assert.deepEqual(items.map((item) => item.position), [1, 2]);
      assert.equal(items[0].item, `${ORIGIN}/`);
      assert.equal(items[1].item, url);
      assert.equal(page.breadcrumb["@id"], crumbs[0]["@id"]);
    }
  }
});

test("les FAQ balisées reprennent mot pour mot le texte visible de la page", () => {
  for (const file of ["index.html", "perpignan.html"]) {
    const html = read(file);
    const visible = visibleText(html);
    const faq = jsonLd(html).find((block) => block["@type"] === "FAQPage");
    assert.ok(faq.mainEntity.length >= 5, file);
    for (const question of faq.mainEntity) {
      assert.ok(visible.includes(squash(question.name)), `${file} : question « ${question.name} »`);
      assert.ok(visible.includes(squash(question.acceptedAnswer.text)), `${file} : réponse à « ${question.name} »`);
    }
  }
});

test("aucune page publique n'est bloquée à l'indexation, sauf la page réservée aux annonces ; la page de confirmation reste noindex", () => {
  for (const file of Object.keys(PUBLIC_PAGES).filter((f) => !ANNONCES_SEULEMENT.includes(f))) {
    const html = read(file);
    assert.match(html, /<meta name="robots" content="index,follow,max-image-preview:large" \/>/, file);
    assert.doesNotMatch(html, /noindex/i, file);
  }
  assert.match(read("merci.html"), /<meta name="robots" content="noindex,follow" \/>/);
  const headers = read("_headers");
  assert.doesNotMatch(headers, /X-Robots-Tag/i);
  const robots = read("robots.txt");
  assert.match(robots, /User-agent: \*\s+Allow: \//);
  assert.doesNotMatch(robots, /Disallow:\s*\S/);
});

test("le sitemap liste exactement les URL canoniques publiques et indexables", () => {
  const sitemap = read("sitemap.xml");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  for (const [file, url] of Object.entries(PUBLIC_PAGES)) {
    if (ANNONCES_SEULEMENT.includes(file)) assert.ok(!locs.includes(url), `${url} : page réservée aux annonces hors sitemap`);
    else assert.ok(locs.includes(url), url);
  }
  assert.ok(!locs.some((loc) => /\/merci(-rappel)?\.html/.test(loc)));
  for (const loc of locs) {
    const file = loc.replace(ORIGIN, "").replace(/\/$/, "/index.html").replace(/^\//, "") || "index.html";
    assert.ok(existsSync(path.join(SITE, file === "index.html" || file.endsWith(".html") ? file : `${file}index.html`)), loc);
  }
});

test("les prestations non exercées ne sont pas annoncées et les formulations commerciales sensibles ont disparu", () => {
  const all = [...Object.keys(PUBLIC_PAGES), ...OTHER_PAGES].map(read).join("\n");
  const visible = squash(all.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " "));
  const retired = [
    "Avis clients vérifiés",
    "25 à 35 € HT",
    "Garantie décennale sur les travaux de façade",
    "assurance décennale couvrant tous les travaux",
    "Artisan peintre certifié",
    "sans surcoût de déplacement",
    "sans frais de déplacement supplémentaires",
    "8 à 12 ans",
    "aides au ravalement pour les façades",
    "intervenant quotidiennement",
    "garantir une longévité maximale",
  ];
  for (const phrase of retired) assert.ok(!visible.includes(phrase), `formulation retirée encore présente : ${phrase}`);
});

test("maillage interne : tous les liens locaux pointent vers une page ou une ancre existante", () => {
  const files = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? files(full) : [full];
    });
  const pages = files(SITE).filter((file) => file.endsWith(".html"));
  const anchorsOf = (file) => new Set([...readFileSync(file, "utf8").matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
  for (const page of pages) {
    const html = readFileSync(page, "utf8");
    for (const [, href] of html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)) {
      if (/^(?:https?:|mailto:|tel:|sms:|javascript:)/.test(href)) continue;
      const [target, hash] = href.split("#");
      let file = page;
      if (target) {
        file = target.startsWith("/") ? path.join(SITE, target) : path.resolve(path.dirname(page), target);
        if (file.endsWith("/") || (!path.extname(file) && existsSync(path.join(file, "index.html")))) file = path.join(file, "index.html");
        assert.ok(existsSync(file), `${path.relative(SITE, page)} → ${href} introuvable`);
      }
      if (hash && existsSync(file)) assert.ok(anchorsOf(file).has(hash) || hash === "top", `${path.relative(SITE, page)} → ${href} : ancre absente`);
    }
  }
});

test("les formulaires, la fonction d'envoi, les CSS/JS et les en-têtes ne sont pas concernés par le lot 2", () => {
  for (const file of ["index.html", "perpignan.html"]) {
    const html = read(file);
    assert.match(html, /action="\/\.netlify\/functions\/lead"/);
    assert.match(html, /assets\/js\/lead-form\.js\?v=[0-9a-f]{10}/);
  }
});

test("horaires de contact : lundi-vendredi 8 h-18 h, identiques dans le texte visible et dans le balisage, sans horaires d'ouverture d'établissement (aucun accueil du public)", () => {
  const business = allNodes().find(({ node }) => node["@id"] === BIZ).node;
  assert.ok(!("openingHoursSpecification" in business), "l'entreprise intervient chez les clients : pas d'horaires d'ouverture au public");
  const specs = [].concat(business.contactPoint.hoursAvailable || []);
  assert.ok(specs.length >= 1, "horaires de contact balisés");
  for (const spec of specs) {
    assert.match(spec.opens, /^08:00(:00)?$/);
    assert.match(spec.closes, /^18:00(:00)?$/);
    assert.deepEqual([].concat(spec.dayOfWeek).sort(), ["Friday", "Monday", "Thursday", "Tuesday", "Wednesday"].sort());
  }
  assert.match(plain(read("index.html")), /Du lundi au vendredi, de 8 h à 18 h/);
});

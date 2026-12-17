import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Lot E03-L1 : balisage seulement. La pose et dépose de papier peint rejoint les prestations déclarées,
// et les profils Facebook, Instagram et TikTok vérifiés rejoignent sameAs. Rien ne change à l'affichage.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(path.join(ROOT, "sitesite-template", f), "utf8");
const BIZ = "https://styleetdeco.fr/#business";
const graphe = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .flatMap((m) => { const d = JSON.parse(m[1]); return d["@graph"] || [d]; });
const texte = (html) => html.slice(html.indexOf("</head>")).replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("papier peint : prestation définie une fois, rattachée à l'entreprise et présente au catalogue", () => {
  const noeuds = graphe(read("index.html"));
  const services = noeuds.filter((n) => n["@id"] === "https://styleetdeco.fr/#service-papier-peint");
  assert.equal(services.length, 1);
  assert.equal(services[0]["@type"], "Service");
  assert.equal(services[0].name, "Pose et dépose de papier peint");
  assert.deepEqual(services[0].provider, { "@id": BIZ });
  const catalogue = noeuds.find((n) => n["@id"] === BIZ).hasOfferCatalog.itemListElement.map((o) => o.itemOffered["@id"]);
  assert.equal(catalogue.length, 10);
  assert.equal(catalogue.at(-1), "https://styleetdeco.fr/#service-papier-peint");
});

test("papier peint : la prestation balisée est bien affichée sur le site", () => {
  assert.ok(texte(read("en-bref/index.html")).includes("Pose et dépose de papier peint"));
  assert.ok(/papier peint/i.test(texte(read("index.html"))));
});

test("sameAs : les quatre réseaux vérifiés s'ajoutent à la fin, sans doublon ni horaires d'ouverture", () => {
  const n = graphe(read("index.html")).find((x) => x["@id"] === BIZ);
  assert.deepEqual(n.sameAs.slice(-4), [
    "https://www.facebook.com/style.deco66/",
    "https://www.instagram.com/styleetdeco66/",
    "https://www.tiktok.com/@lerefletdevosenvies",
    "https://www.youtube.com/@Styleetdeco",
  ]);
  assert.equal(n.sameAs.length, 12);
  assert.deepEqual(n.sameAs.slice(-6, -4), [
    "https://www.houzz.fr/professionnels/peintre-et-poseur-de-revetements-muraux/style-et-deco-pfvwfr-pf~508883836",
    "https://travauxsereins.fr/artisans/style-et-deco",
  ]); // E07 : Houzz et Travaux Sereins, avant les quatre réseaux
  assert.ok(!("openingHoursSpecification" in n), "les horaires restent des horaires de contact");
});

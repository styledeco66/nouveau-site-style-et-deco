// Lot E04-L2 (préparation validée par le dirigeant le 04/12/2026) : quatre passages de /perpignan.html.
// Uniquement du texte et des liens, dans des éléments existants : titre, description, H1, H2 et design inchangés.
// 1. Introduction : « Entreprise de peinture basée à Saint-Cyprien, Style & Déco intervient à Perpignan… ».
// 2. Section plafond : « Sur un autre chantier à Perpignan, nous avons ratissé tous les plafonds d'une maison de 300 m² habitables… » (formulation du 04/12).
// 3. Carte « Peinture intérieure » : le chantier de Perpignan en premier, celui de Saint-Nazaire ensuite.
// 4. FAQ prix : conseil pour comparer les devis, identique dans le texte visible et dans le balisage FAQPage.
//    La phrase « Notre devis détaille ces postes » reste à confirmer et n'est pas publiée.
// Aucune dépendance, aucun accès réseau.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(path.join(ROOT, "sitesite-template", "perpignan.html"), "utf8");
const MAISON = "/realisations/peinture-interieure-maison-standing-perpignan/";
const CONSEIL = "Pour comparer plusieurs devis, vérifiez que chacun précise la préparation prévue (rebouchage, ratissage, impression), les produits, la protection des lieux et le délai de démarrage.";

test("titre, description et H1 inchangés", () => {
  assert.ok(html.includes("<title>Artisan Peintre en Bâtiment à Perpignan (66000) | Style &amp; Déco</title>"));
  assert.match(html, /<h1[^>]*>Artisan peintre à Perpignan<\/h1>/);
  assert.ok(html.includes("Artisan peintre à Perpignan : peinture intérieure et extérieure, rénovation des murs et plafonds, enduits et revêtements de sol. Devis gratuit, réponse sous 24 h."));
});

test("changement 1 : l'introduction cite « entreprise de peinture » et le nom de l'entreprise", () => {
  assert.ok(html.includes('<p class="heros__sous">Entreprise de peinture basée à Saint-Cyprien, Style &amp; Déco intervient à Perpignan pour vos travaux de peinture intérieure et extérieure,'));
  assert.ok(!html.includes("Basés à Saint-Cyprien, nous intervenons à Perpignan"));
});

test("changement 2 : section plafond, la maison de 300 m² est présentée comme un autre chantier", () => {
  const section = html.match(/<section[^>]*aria-labelledby="titre-plafond"[\s\S]*?<\/section>/);
  assert.ok(section, "section plafond");
  assert.ok(section[0].includes(
    `<p>Exemple d'une réalisation : la pièce est entièrement protégée avant la mise en peinture du plafond. Sur un autre chantier à Perpignan, nous avons <a class="lien" href="${MAISON}">ratissé tous les plafonds d'une maison de 300 m² habitables</a>, puis appliqué un primaire et une peinture blanche mate. Un plafond qui marque à la lumière ? <a class="lien" href="/conseils/traces-plafond-peinture/">Pourquoi un plafond marque à la lumière et comment choisir entre retouche et reprise</a>.</p>`
  ));
});

test("changement 3 : carte « Peinture intérieure », le chantier de Perpignan avant celui de Saint-Nazaire", () => {
  const carte = html.match(/<h3>Peinture intérieure<\/h3>[\s\S]*?<\/article>/);
  assert.ok(carte, "carte Peinture intérieure");
  const perpignan = carte[0].indexOf(`Voir notre chantier : <a class="lien" href="${MAISON}">peinture des murs et plafonds d'une maison de 300 m² à Perpignan</a>.`);
  const nazaire = carte[0].indexOf('Voir aussi notre chantier : <a class="lien" href="/realisations/peinture-express-local-commercial-saint-nazaire/">');
  assert.ok(perpignan > -1, "lien Perpignan");
  assert.ok(nazaire > perpignan, "Saint-Nazaire conservé, en second");
  assert.equal((carte[0].match(/class="service__lien"/g) || []).length, 2);
});

test("changement 4 : FAQ prix, même conseil dans le texte visible et dans le balisage FAQPage", () => {
  assert.ok(html.includes(`<summary>Combien coûte un chantier de peinture à Perpignan ?</summary><p>Le tarif dépend de la surface, de l'état des supports, de la préparation nécessaire et de la finition choisie. ${CONSEIL} Nous vous répondons`));
  const blocs = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const faq = blocs.find((b) => b["@type"] === "FAQPage");
  assert.ok(faq, "balisage FAQPage");
  const q = faq.mainEntity.find((e) => e.name === "Combien coûte un chantier de peinture à Perpignan ?");
  assert.ok(q.acceptedAnswer.text.includes(CONSEIL));
  assert.ok(!html.includes("Notre devis détaille ces postes"), "phrase à confirmer non publiée");
});

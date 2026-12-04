// Lot E04-L3 (validé par le dirigeant le 04/12/2026, changement de texte seul).
// Page ravalement Perpignan : « façadier » apparaît dans le texte visible (E04-A01, constat 7),
// dans le paragraphe existant de la zone d'intervention ; titre, description, H1 et lien vers Saint-Cyprien inchangés.
// Hors lot : les redirections des anciennes adresses (registre) et les titres et descriptions.
// Aucune dépendance, aucun accès réseau.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(path.join(ROOT, "sitesite-template", "ravalement-facade-perpignan", "index.html"), "utf8");

test("titre, description et début du H1 de la page ravalement Perpignan inchangés", () => {
  assert.ok(html.includes("<title>Ravalement de façade à Perpignan (66000) | Style &amp; Déco</title>"));
  assert.ok(html.includes('content="Ravalement de façade à Perpignan : nettoyage, réparation des fissures et des balcons, peinture de façade. Artisan façadier, devis gratuit, réponse sous 24 h."'));
  // Début du H1 inchangé (sa fin, « Devis 24 h » devenu « Devis détaillé », relève du lot E04-L4).
  assert.ok(html.includes('id="titre-heros" style="font-size:clamp(32px, 3.6vw, 48px);max-width:20ch">Ravalement de façade à <span class="nb">Perpignan</span> (66000) <span class="h-suite">'));
});

test("« façadier » figure dans le paragraphe de la zone d'intervention, lien vers Saint-Cyprien conservé", () => {
  const zone = html.match(/<p class="zone-carte__texte">[\s\S]*?<\/p>/);
  assert.ok(zone, "paragraphe de la zone d'intervention");
  assert.ok(zone[0].includes('Peintre et façadier implanté à <a class="lien" href="/peintre-saint-cyprien/">Saint-Cyprien</a>, Style &amp; Déco intervient à Perpignan et dans différentes communes'));
  assert.ok(!html.includes("Implantés à <a"));
});

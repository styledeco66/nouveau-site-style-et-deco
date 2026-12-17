// Lot E04-L4 (validé par le dirigeant le 04/12/2026) : textes seulement, design inchangé.
// 1. H1 des deux pages façade : « Devis détaillé » remplace « Devis 24 h » ; « Réponse sous 24 h » reste près du formulaire.
// 2. Ravalement à Perpignan : la préparation et la peinture suivent l'exposition ; la météo peut modifier le planning.
// 3. Façade Saint-Cyprien : les deux légendes disent que les photos montrent l'immeuble de Perpignan.
// 4. En bref : liste précise des prestations de sols.
// Aucune dépendance, aucun accès réseau.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SITE = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "sitesite-template");
const read = (f) => readFileSync(path.join(SITE, f), "utf8");
const FACADES = ["ravalement-facade-perpignan/index.html", "facade-saint-cyprien/index.html"];

test("changement 1 : « Devis détaillé » dans le H1 des deux pages façade, « Réponse sous 24 h » près du formulaire", () => {
  for (const f of FACADES) {
    const html = read(f);
    const h1 = html.match(/<h1[^>]*>[\s\S]*?<\/h1>/)[0];
    assert.ok(h1.includes("Diagnostic, Traitement &amp; Devis détaillé</span></h1>"), f);
    assert.ok(!html.includes("Devis 24 h"), `${f} : plus aucune mention « Devis 24 h »`);
    const contact = html.match(/<section[^>]*id="contact"[\s\S]*?<\/section>/)[0];
    assert.ok(contact.includes("Réponse sous 24 h"), `${f} : « Réponse sous 24 h » dans la section du formulaire`);
  }
});

test("changement 2 : Ravalement à Perpignan, exposition et météo", () => {
  assert.ok(read(FACADES[0]).includes(
    "Ces contraintes fragilisent les revêtements lorsque la préparation et le système de peinture ne sont pas adaptés. Nous adaptons la préparation et la peinture à l'exposition de votre façade. La météo peut aussi modifier le planning du chantier.</p>"
  ));
});

test("changement 3 : Façade Saint-Cyprien, les deux légendes nomment l'immeuble de Perpignan", () => {
  const html = read(FACADES[1]);
  assert.ok(html.includes("<figcaption>Balcon en cours de reprise sur l'immeuble de Perpignan : armature métallique apparente et protections en place.</figcaption>"));
  assert.equal((html.match(/<figcaption>Immeuble à Perpignan<\/figcaption>/g) || []).length, 2);
  assert.ok(!html.includes("<figcaption>Balcons après ravalement</figcaption>"));
  // Les autres pages gardent leur galerie inchangée.
  assert.ok(read("ravalement-facade-perpignan/index.html").includes("<figcaption>Balcons après ravalement</figcaption>"));
});

test("changement 4 : En bref, prestations de sols détaillées", () => {
  const html = read("en-bref/index.html");
  assert.ok(html.includes("<li><a href=\"/revetements-de-sol/\">Sols</a> : pose de parquet massif, de parquet contrecollé, de stratifié, de sols souples dont le LVT, et de plinthes ; ragréage, ponçage et ravivage des parquets qui s’y prêtent ; peinture de sols intérieurs</li>"));
  assert.ok(!html.includes("<li>Parquets, sols souples et revêtements LVT</li>"));
  assert.ok(!/béton ciré/i.test(html));
});

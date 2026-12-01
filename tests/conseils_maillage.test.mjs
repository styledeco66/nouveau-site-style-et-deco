// Étape 6 : réponses de conseil rattachées à leurs chantiers (maillage interne par le contexte).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
  assert.equal(faq.mainEntity.length, 8);
  assert.equal([...html.matchAll(/<details\b/g)].length, 8);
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

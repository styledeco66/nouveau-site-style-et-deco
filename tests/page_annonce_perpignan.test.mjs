// Page réservée aux annonces Google : /artisan-peintre-perpignan/.
// Elle réutilise les formulaires et la mesure du site : aucun circuit de contact à part.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const SITE = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "sitesite-template");
const read = (file) => readFileSync(path.join(SITE, file), "utf8");
const PAGE = "artisan-peintre-perpignan/index.html";
const MODELE = "peinture-interieure-perpignan/index.html";
const html = read(PAGE);
const forms = (text) => text.match(/<form\b[\s\S]*?<\/form>/g) || [];
const champs = (form) => ({
  balise: form.match(/<form\b[^>]*>/)[0],
  noms: [...form.matchAll(/<(?:input|textarea)\b[^>]*\bname="([^"]+)"/g)].map((m) => m[1]),
  caches: [...form.matchAll(/<input type="hidden"[^>]*>/g)].map((m) => m[0]),
});

test("réservée aux annonces : non indexée, hors plan du site, aucun lien depuis le site", () => {
  assert.match(html, /<meta name="robots" content="noindex,follow" \/>/);
  assert.ok(!read("sitemap.xml").includes("artisan-peintre-perpignan"));
  assert.doesNotMatch(read("robots.txt"), /artisan-peintre-perpignan/, "Google Ads doit pouvoir lire la page");
  const autres = readdirSync(SITE, { recursive: true }).filter((f) => f.endsWith(".html") && f.replaceAll("\\", "/") !== PAGE);
  for (const file of autres) {
    assert.doesNotMatch(read(file), /artisan-peintre-perpignan/, file);
    assert.doesNotMatch(read(file), /page-annonce\.css/, file);
  }
});

test("mot-clé et secteur dès le titre, un seul H1", () => {
  assert.equal(html.match(/<h1\b/g).length, 1);
  assert.equal(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1].replace(/<[^>]+>/g, ""), "Artisan peintre à Perpignan");
});

test("les trois formulaires sont exactement ceux de la page existante", () => {
  const [ici, modele] = [forms(html).map(champs), forms(read(MODELE)).map(champs)];
  assert.equal(ici.length, 3);
  assert.deepEqual(ici, modele);
  assert.ok(ici.every((f) => f.balise.includes('name="lead_perpignan"') && f.balise.includes('action="/.netlify/functions/lead"')));
  const scripts = (text) => [...text.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts(html), scripts(read(MODELE)));
});

test("SMS : toujours vers le mobile, message reconnaissable, compté comme une intention seulement", () => {
  const sms = [...html.matchAll(/href="sms:([^"]+)"/g)].map((m) => m[1]);
  assert.equal(sms.length, 2);
  for (const lien of sms) {
    assert.ok(lien.startsWith("+33650756242?&amp;body="));
    assert.match(decodeURIComponent(lien.split("body=")[1]), /^Bonjour, j'ai vu votre annonce Google\./);
  }
  assert.match(read("assets/js/audience.js"), /a\[href\^="sms:"\][\s\S]{0,200}track\("clic-sms"\)/);
  const ads = read("assets/js/google-ads-measurement.js");
  assert.doesNotMatch(ads, /sms:/);
  assert.match(ads, /const CALLBACK_LABEL = "L6XzCPqVxdEdEOfb9MNE";/);
  assert.match(ads, /const CALL_LABEL = "";/, "numéro de transfert désactivé tant que l'essai n'est pas réussi");
});

test("preuves : avis recopiés à l'identique de la page existante, promesses autorisées", () => {
  const avis = html.match(/<blockquote class="carte-avis">[\s\S]*?<\/blockquote>/g);
  assert.equal(avis.length, 3);
  avis.forEach((bloc) => assert.ok(read(MODELE).includes(bloc)));
  assert.doesNotMatch(html.replace(/&nbsp;/g, " "), /devis (?:gratuit )?(?:sous|en) 24/i);
  assert.doesNotMatch(html, /ambiance-/, "photos de chantiers réels uniquement");
});

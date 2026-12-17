import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const site = new URL('../sitesite-template/', import.meta.url);
const lire = nom => readFileSync(new URL(nom, site), 'utf8');
const css = lire('assets/css/style.css');

function luminance(couleur) {
  const valeurs = couleur.match(/[a-f\d]{2}/gi).map(c => parseInt(c,16) / 255)
    .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  return .2126 * valeurs[0] + .7152 * valeurs[1] + .0722 * valeurs[2];
}
function contraste(a,b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y)+.05) / (Math.min(x,y)+.05);
}

test('les libellés de petite taille passent à 4,5 y compris sur les fonds teintés', () => {
  const couleurs = Object.fromEntries([...css.matchAll(/--([\w-]+):#([0-9A-Fa-f]{6});/g)].map(([,k,v])=>[k,v]));
  for (const fond of ['blanc','pierre','orange-pale']) {
    assert.ok(contraste(couleurs['orange-fonce'],couleurs[fond]) >= 4.5, fond);
  }
  assert.ok(contraste(couleurs['orange-action'],couleurs.blanc) >= 4.5);
  for (const classe of ['btn--orange','btn--primary','btn.js-devis']) {
    assert.ok(css.includes('.'+classe+'{background:var(--orange-action);color:#fff;'));
  }
});

test('les comparatifs ont un nom et restent atteignables au clavier', () => {
  for (const page of ['facade-saint-cyprien','ravalement-facade-perpignan']) {
    const html=lire(page+'/index.html');
    assert.match(html, /class="comparatif-boite" role="region" aria-labelledby="titre-produits" tabindex="0"/);
    assert.equal(html.match(/id="titre-produits"/g)?.length,1);
  }
});

test('la carte Rodès laisse lire le texte visible et précise le changement de contexte', () => {
  const html=lire('realisations/ravalement-facade-maison-rodes/index.html');
  const carte = html.match(/<a class="video-chantier"[^>]*>[\s\S]*?<\/a>/)[0];
  assert.doesNotMatch(carte, /aria-label(?:ledby)?=/);
  assert.match(carte,/Regarder la vidéo[\s\S]*voix de synthèse[\s\S]*nouvel onglet/);
});

test('les petites images allégées renvoient à une grande photo intacte et distincte', () => {
  const page = new URL('realisations/index.html',site);
  const html=readFileSync(page,'utf8');
  let reduites = 0;
  for (const [,grand,petit] of html.matchAll(/<button class="vignette" [^>]+data-src="([^"]+)"[^>]*><img [^>]+src="([^"]+)"/g)) {
    const originale=statSync(new URL(grand,page)).size;
    if (petit===grand) continue;
    assert.match(petit,/^\/assets\/images\/vignettes\//);
    const poids=statSync(new URL(petit.slice(1),site)).size;
    assert.ok(poids>0 && poids < originale);
    reduites++;
  }
  assert.ok(reduites>=15);
});

test('les notes collectives et individuelles se distinguent et les deux diagnostics sont nommés', () => {
  for (const nom of ['index.html','perpignan.html','peintre-saint-cyprien/index.html','peinture-interieure-perpignan/index.html','facade-saint-cyprien/index.html','ravalement-facade-perpignan/index.html','realisations/index.html']) {
    const html=lire(nom);
    assert.match(html, /class="note-g"><strong><span data-google-rating>[\d,]+<\/span><\/strong><div><span class="etoiles" aria-hidden="true">★★★★★/,nom);
    assert.doesNotMatch(html, /class="etoiles" aria-label="5 étoiles"/,nom);
    if(nom.includes('facade-')) assert.match(html,/class="fiche-diag js-fiche-diag" role="group" aria-label="Points contrôlés lors du diagnostic"/);
  }
  assert.match(lire('index.html'),/class="etoiles" role="img" aria-label="5 étoiles sur 5"/);
});

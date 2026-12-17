import { verifierCarte, verifierSite } from "../scripts/video-externe.mjs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const root = new URL("../sitesite-template/", import.meta.url);
const file = (name) => new URL(name.replace(/^\//, ""), root);
const html = (path) => readFileSync(file(path + "index.html"), "utf8");
const graph = (s) => JSON.parse(s.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@graph"];
const slug = "peinture-appartement-saint-cyprien";
const site = "https://styleetdeco.fr";
const url = "/realisations/" + slug + "/";
const dir = "/assets/images/realisations/" + slug + "/";
const page = html(url);
const gallery = html("/realisations/");
const photos = [...page.matchAll(/<figure><img [^>]+src="\.\.\/\.\.([^"]+)" alt="([^"]+)"[^>]*><figcaption>([^<]+)<\/figcaption><\/figure>/g)];
const home = html("/");
const names = ["ravalement-facade-immeuble-perpignan", slug, "peinture-interieure-maison-standing-perpignan", "sol-aspect-parquet-local-commercial-perpignan", "pose-sol-maison-estagel", "peinture-express-local-commercial-saint-nazaire", "peinture-piece-de-vie-saint-cyprien", "ravalement-facade-maison-rodes"];

test("appartement en deuxième position dans les huit cartes, titres, actions et données structurées", () => {
  const cards = [...gallery.matchAll(/<article class="cas (cas--inverse )?js-cas" id="(cas-[^"]+)">([\s\S]*?)<\/article>/g)];
  const items = graph(gallery)[0].mainEntity.itemListElement;
  assert.equal(cards.length, names.length);
  assert.equal(cards[1][2], "cas-appartement");
  assert.equal(items.length, names.length);
  for (const [k, key] of names.entries()) {
    const route = "/realisations/" + key + "/";
    const [,, ,body] = cards[k];
    assert.equal(Boolean(cards[k][1]), k % 2 === 1);
    assert.ok(body.includes('<h2><a href="'+route+'">'));
    assert.equal(body.split('href="'+route+'"').length, 3);
    assert.equal(items[k].url,site+route);
    assert.equal(items[k].position,k+1);
  }
  assert.equal(items[1].name,page.match(/<h1 [^>]*>([^<]+)</)[1]);
  assert.ok(cards[1][3].includes('>'+items[1].name+'</a></h2>'));
  const buttons = [...cards[1][3].matchAll(/<button class="vignette"[^>]+aria-pressed="(true|false)" data-src="\.\.([^"]+)" data-legende="([^"]+)"/g)];
  assert.deepEqual(buttons.map(b=>b[1]),["false","false","false","true"]);
  assert.equal(new Set(buttons.map(b=>b[2])).size,4);
  for(const [, ,path,legend] of buttons){
    assert.ok(path.startsWith(dir));
    assert.ok(photos.some(f=>f[1].replace("-1600.", "-960.")===path && f[3]===legend));
  }
});

test("lien direct depuis l’accueil, la prestation locale et En bref, bandeaux synchronisés", () => {
  assert.ok(home.match(/<div class="real__autres">[\s\S]*?<li><a class="lien" href="([^"]+)"/)[1]===url);
  assert.ok(html("/en-bref/").includes('href="'+url+'"'));
  assert.ok(html("/peintre-saint-cyprien/").includes('href="'+url+'#enduit-sur-crepi"'));
  for(const p of [home,gallery]){
    const figures = [...p.match(/class="piste piste--longue">([\s\S]*?)<\/div>/)[1].matchAll(/<figure( aria-hidden="true")?><img [^>]*src="[^"]*?(\/assets\/[^"]+)" alt="([^"]*)"/g)];
    assert.equal(figures.length,24);
    assert.match(figures[0][2],/ravalement-facade-perpignan/);
    assert.equal(figures[1][2],dir+"sejour-renove-960.webp");
    assert.ok(figures[1][3].includes("Saint-Cyprien"));
    assert.equal(figures[13][2],figures[1][2]);
    assert.ok(figures[13][1]);
    assert.equal(figures[13][3],"");
  }
  assert.ok(page.includes('href="/peintre-saint-cyprien/#prestations"'));
  assert.ok(page.includes('href="/conseils/calcul-surface-peinture/#calcul"'));
});

test("cinq étapes, onze illustrations, fil d’Ariane, image principale et sitemap cohérents", () => {
  assert.equal((page.match(/class="recit__etape"/g)||[]).length,5);
  assert.equal(photos.length,11);
  for (const k of [1,2,3]) assert.equal(new Set(photos.map(f=>f[k])).size,11);
  const [web,pic,crumbs] = graph(page);
  assert.equal(web.url,site+url);
  assert.ok(page.includes('rel="canonical" href="'+web.url+'"'));
  assert.equal(web.primaryImageOfPage["@id"], pic["@id"]);
  assert.equal(web.about["@id"],site+"/#business");
  assert.equal(crumbs.itemListElement.at(-1).item,web.url);
  assert.equal(pic.contentLocation.name,"Saint-Cyprien");
  assert.equal(pic.contentUrl,site+dir+"sejour-renove-1600.webp");
  assert.ok(photos.some(f=>site+f[1]===pic.contentUrl && pic.caption===f[3]));
  for(const key of ["og:image","twitter:image"])assert.ok(page.includes(key+'" content="'+pic.contentUrl+'"'));
  assert.doesNotMatch(page,/VideoObject|<video\b|<iframe\b|IMG_\d+|file:\/\/|\/Users\//);
  const xml = readFileSync(file("sitemap.xml"),"utf8");
  const part = xml.split("<url>").filter(x=>x.includes("<loc>"+web.url+"</loc>"));
  assert.equal(part.length,1);
  const declared = [...part[0].matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map(m=>m[1]);
  assert.deepEqual(declared.sort(), [...photos.map(f=>site+f[1]),site+dir+"video-lissage-720.webp"].sort());
  assert.equal(photos.filter(f=>f[0].includes('loading="lazy"')).length,11);
});

test("les quinze photos et la miniature du chantier sont des WebP sans données EXIF, XMP ni autre bloc annexe", () => {
  const thumbs="/assets/images/vignettes/";
  const paths = [dir,thumbs].flatMap(d=>readdirSync(file(d)).filter(f=>d===dir || f.startsWith(slug+"-")).map(f=>d+f));
  assert.equal(paths.filter(p=>p!==dir+"video-lissage-720.webp").length,15);
  assert.equal(paths.length,16);
  for (const path of paths){
    assert.ok((page+gallery).includes(path));
    const b=readFileSync(file(path));
    assert.ok(b.length < (path.startsWith(thumbs)?16000:150000),path);
    assert.equal(b.toString("ascii",0,4),"RIFF");
    assert.equal(b.toString("ascii",8,12),"WEBP");
    assert.equal(b.readUInt32LE(4)+8,b.length);
    let at=12;
    while(at<b.length){
      const size=b.readUInt32LE(at+4);
      assert.ok(["VP8 ","VP8L","VP8X","ALPH"].includes(b.toString("ascii",at,at+4)),path);
      at+=8+size+(size%2);
    }
    assert.equal(at,b.length);
  }
});

test("film de 59 secondes du bon chantier, miniature et bouton identiques au modèle de Rodès", () => {
  verifierSite(fileURLToPath(root), true);
  const base = html("/realisations/ravalement-facade-maison-rodes/");
  const styles = x => x.match(/<style>[\s\S]*?\.video-chantier\{[\s\S]*?<\/style>/)[0];
  assert.equal(styles(page), styles(base));
  const lien = "https://www.youtube.com/shorts/ccE4PsFgaFM";
  const carte = page.split('id="video-appartement"')[1].split('</section>')[0];
  assert.equal(page.split(lien).length,2);
  assert.ok(carte.includes('href="'+lien+'" target="_blank" rel="noopener noreferrer"'));
  assert.ok(page.includes('href="#video-appartement"'));
  assert.ok(page.indexOf('id="video-appartement"') < page.indexOf('id="recit"'));
  assert.match(carte,/loading="lazy"[\s\S]*video-chantier__lecture[\s\S]*0:59[\s\S]*59 secondes[\s\S]*btn btn--orange[\s\S]*Regarder sur YouTube/);
  assert.ok(readFileSync(file(dir+"video-lissage-720.webp")).length<30000);
  assert.doesNotMatch(page,/1:29|1 min 29|CVSarQ_q3Vw|data-attente-youtube|paroles explicites|<iframe|<video|\.mp4/i);
  assert.throws(()=>verifierCarte(page.replace(lien,"https://www.youtube.com/shorts/CVSarQ_q3Vw"),true));
  assert.throws(()=>verifierCarte(page.replace('video-chantier__lecture"','bouton-absent"'),true));
});

test("repli photo de l’appartement, sans lien de film, annonce ni miniature inutilisée", () => {
  const page = html(url)
    .replace(/  <style>[\s\S]*?<\/style>\n/, "")
    .replace(/  <section class="sec real video-section"[\s\S]*?<\/section>\n\n/, "")
    .replace('<main id="haut">','<main id="haut" data-reportage="photos">')
    .replace('href="#video-appartement">Voir la vidéo et les étapes','href="#recit">Voir le chantier étape par étape');
  verifierCarte(page,true);
  assert.match(page, /<main id="haut" data-reportage="photos">/);
  assert.match(page, /href="#recit"/);
  assert.ok(page.includes("joint acrylique") && page.includes("deux couches de peinture"));
  assert.equal(graph(page)[0].description.replace("&","&amp;"),page.match(/name="description" content="([^"]+)"/)[1]);
  assert.doesNotMatch(page,/video-appartement|video-lissage|lecture locale|en vidéo|data-attente-youtube|paroles explicites/i);
  for(const erreur of ['<iframe></iframe>','<video></video>', 'Vidéo à venir', '<a href="#video-appartement">Film</a>', '<a href="https://youtu.be/aaaaaaaaaaa">Lien</a>', '<div data-attente-youtube></div>']){
    assert.throws(()=>verifierCarte(page.replace("</main>",erreur+"</main>"),true),/Présentation|reportage photo/);
  }
  assert.throws(()=>verifierCarte(page.replace('href="#recit"','href="#absent"'),true),/reportage photo/);
  assert.throws(()=>verifierCarte(page.replace('data-reportage="photos"',''),true),/Miniature/);
});

test("une carte d’attente, un lecteur ou le film de Rodès ne peuvent pas remplacer le film de l’appartement", () => {
  const exemple = html("/realisations/ravalement-facade-maison-rodes/")
    .replaceAll("video-rodes","video-appartement").replaceAll("video-apres-720.webp","video-lissage-720.webp");
  assert.throws(()=>verifierCarte(exemple,true));
  const carte = '<section id="video-appartement"><a class="video-chantier" href="https://www.youtube.com/shorts/abcdefghijk" target="_blank" rel="noopener noreferrer"><img src="video-lissage-720.webp" alt=""><span class="video-chantier__lecture">nouvel onglet</span></a></section>';
  verifierCarte(carte,true);
  assert.throws(()=>verifierCarte(carte.replace("abcdefghijk","CVSarQ_q3Vw"),true), /unique lien/);
  assert.throws(()=>verifierCarte(carte.replace("video-lissage-720.webp","absent.webp"),true),/Miniature/);
  assert.throws(()=>verifierCarte(carte.replace("<a ","<a data-attente-youtube "),true),/Publication bloquée/);
  assert.throws(()=>verifierCarte(carte+"<iframe></iframe>",true),/Présentation/);
});

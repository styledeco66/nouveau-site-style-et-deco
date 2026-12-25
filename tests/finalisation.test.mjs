import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
const dir = new URL('../sitesite-template/', import.meta.url);
const read = f => readFileSync(new URL(f, dir), 'utf8');
// La page privée « Messages » n'est pas une page du site : voir tests/assistant.test.mjs.
const pages = readdirSync(dir,{recursive:true}).filter(p=>p.endsWith('.html')&&!p.startsWith('messages/')).sort();
const ld = html => [...html.matchAll(/<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>JSON.parse(m[1]));
function scripts(html){
  assert.doesNotMatch(html,/<[a-z][^>]*\son[a-z]+\s*=|\s(?:href|src|action)\s*=\s*['"]?\s*javascript:/i);
  const tags=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.equal(tags.length,(html.match(/<script\b/ig)||[]).length);
  for (const [,attrs,body] of tags) {
    if (/^\s*type="application\/ld\+json"\s*$/.test(attrs)) JSON.parse(body);
    else {
      assert.match(attrs,/\ssrc="(?:\.\.?\/|\/)+assets\/js\/[\w.-]+\.js(?:\?v=[a-f0-9]+)?"/);
      assert.equal(body.trim(),'');
    }
  }
}
function delai(html){
  const txt=html.replace(/<[^>]*>/g, m=>m.startsWith('<meta') ? ' '+m+' ' : ' ').replace(/&nbsp;|&#160;|&#8239;/gi,' ').replace(/\s+/g,' ');
  assert.doesNotMatch(txt,/\bdevis (?:gratuit )?(?:(?:garanti|remis|envoyé|disponible|fourni|chiffré) )?(?:(?:en|sous|dans les) )?(?:moins de )?24 ?h/i);
}
test('Pages complètes — scripts locaux, données JSON et formulation du délai',()=>{
  assert.equal(pages.filter(p=>!/^google[0-9a-f]*\.html$/.test(p)).length,30);
  for (const page of pages) { try{scripts(read(page));delai(read(page))}catch(e){throw Error(page+' '+e.message.slice(0,175),{cause:e})} }
});
test('Les contrôles détectent aussi des exemples volontairement défectueux',()=>{
  for (const s of ['<script>x()</script>','<img onerror="x()">','<script src="https://example.org/a.js"></script>','<script type="application/ld+json">x()</script>'])assert.throws(()=>scripts(s));
  for (const s of ['<b>Devis</b> gratuit sous 24&nbsp;h','<meta content="devis en 24h">','{"description":"devis envoyé sous 24 h"}'])assert.throws(()=>delai(s));
  delai('Devis gratuit, réponse sous 24 h');
});
test('Affectation des téléphones et absence du fixe de l’office',()=>{
  let total=0,pro=0,hebergeur=0;
  for (const page of pages){
    const html=read(page);
    assert.doesNotMatch(html.replace(/[ \u00a0\u202f.-]/g,''),/(?:0|\+33)468210133/);
    for(const [,n] of html.matchAll(/href="tel:([^"]+)"/g)){
      if(n==='+14156911573'){assert.equal(page,'legal/mentions-legales.html');hebergeur++}
      else {assert.equal(n,'+33650756242',page);total++}
    }
    for (const obj of ld(html))JSON.stringify(obj,(k,v)=>{if(k==='telephone'){assert.equal(v,'+33650756242');pro++}return v});
  }
  assert.deepEqual([total,pro,hebergeur],[179,2,1]);
  assert.equal((read('realisations/peinture-appartement-saint-cyprien/index.html').match(/href="tel:/g)||[]).length,7);
  assert.doesNotMatch(read('en-bref/index.html'),/Disponible maintenant|sous 30 min/i);
});
test('Guide de calcul et quatre guides publiés — identité et concordance des dates',()=>{
  const sitemap=read('sitemap.xml');
  const guides=pages.filter(f=>/^conseils\/[^/]+\/index\.html$/.test(f));
  assert.equal(guides.length,5);
  for(const f of guides){
    const html=read(f);
    const article=ld(html).flatMap(x=>x['@graph']||[x]).find(n=>n.author);
    assert.equal(article.author.name,'Nicolas Pluchart');
    assert.match(html,/Par Nicolas Pluchart, artisan peintre/);
    const date=sitemap.split('<loc>https://styleetdeco.fr/'+f.replace('index.html','')+'</loc>')[1].match(/<lastmod>(.*?)<\/lastmod>/)[1];
    assert.equal(article.dateModified||article.datePublished,date);
    assert.ok(html.includes('<time datetime="'+date+'">'));
    if(f.includes('calcul-surface-peinture')&&html.includes('Version de travail du')) assert.equal(article.datePublished,undefined);
    else {
      assert.match(article.datePublished,/^\d{4}-\d{2}-\d{2}$/);
      assert.ok(html.includes('Publié le <time datetime="'+article.datePublished+'">'));
      assert.ok(article.datePublished<=date);
    }
  }
  for(const f of ['legal/mentions-legales.html','legal/politique-confidentialite.html']){
    const d=sitemap.split('<loc>https://styleetdeco.fr/'+f+'</loc>')[1].match(/<lastmod>(.*?)<\/lastmod>/)[1];
    assert.ok(read(f).includes(d.split('-').reverse().join('/')),f);
  }
});
test('Sols — preuve reproduite, quatre questions, liens contextuels, une demande de devis',()=>{
  const html=read('revetements-de-sol/index.html');
  assert.equal((html.match(/<summary>/g)||[]).length,4);
  const excerpt=html.match(/<blockquote><p>«&nbsp;(.+?)&nbsp;»/)[1];
  assert.ok(read('../tests/fixtures/avis-complets.json').includes(excerpt));
  for(const s of ['pose-sol-maison-estagel/#ancien-carrelage','sol-aspect-parquet-local-commercial-perpignan/#pose-poteaux','/conseils/calcul-surface-peinture/','/peintre-saint-cyprien/','/perpignan.html'])assert.ok(html.split('<main')[1].split('</main>')[0].includes(s),s);
  assert.equal((html.match(/id="demande-devis"/g)||[]).length,1);
  assert.match(html,/lead_sols/);
});
test('Logo adapté à la densité et régions de façade nommées distinctement',()=>{
  let logos=0;
  for(const f of pages){
    for(const [tag] of read(f).matchAll(/<img\b[^>]*src="[^"]*logo-fin-640\.webp"[^>]*>/g)){
      assert.match(tag,/srcset="[^"]*logo-fin-320\.webp 320w, [^"]*logo-fin-640\.webp 640w"/);
      assert.match(tag,/sizes="/);logos++;
    }
  }
  assert.equal(logos,33);
  assert.equal((read('realisations/peinture-appartement-saint-cyprien/index.html').match(/<img\b[^>]*src="[^"]*logo-fin-640\.webp"[^>]*>/g)||[]).length,1);
  for(const f of ['facade-saint-cyprien/index.html','ravalement-facade-perpignan/index.html']){
    const names=[...read(f).matchAll(/role="region" aria-label(?:ledby)?="([^"]+)"/g)].map(m=>m[1]);
    assert.ok(names.length>=3);assert.equal(names.length,new Set(names).size);
  }
});
import { run as controlerAvis } from '../scripts/google-reviews.mjs';

function ressources(html) {
  for (const [balise] of html.matchAll(/<(?:img|source|video|audio|picture|iframe|object|embed|track|script|link|use|image)\b[^>]*>/gi)) {
    if (/^<link\b/i.test(balise)&&/\srel="canonical"/i.test(balise))continue;
    assert.doesNotMatch(balise, /\b(?:href|src|srcset|imagesrcset|data|poster)\s*=\s*(?:["'][^"'<>]*?)?(?:https?:)?\/\//i, balise);
  }
  assert.doesNotMatch(html,/(?:url\(\s*|@import\s+)["']?(?:https?:)?\/\//i);
}
test('Ressources locales sur toutes les pages et les feuilles de style',()=>{
  for (const f of [...pages,...readdirSync(new URL('assets/css/',dir)).filter(x=>x.endsWith('.css')).map(x=>'assets/css/'+x)]) ressources(read(f));
  for (const v of ['<img width="220" height="100" src="https://example.org/a.png">','<source srcset="/a.png 1x, //example.org/b.png 2x">','<iframe src="//example.org"></iframe>','a{background:url(https://example.org/a.jpg)}'])assert.throws(()=>ressources(v));
});
test('Avis — cohérence du fichier de référence local avec toutes les pages',()=>{
  assert.deepEqual(controlerAvis({check:true}),[]);
});
test('Sitemap — dernière modification au plus tard aujourd’hui en France',()=>{
  const aujourdHui=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const dates=[...read('sitemap.xml').matchAll(/<lastmod>(.*?)<\/lastmod>/g)];
  assert.equal(dates.length,25);
  for (const [,d] of dates) assert.ok(d<=aujourdHui,d);
});
test('Longueur maximale des détails et sélecteurs des cartes après les règles mobiles',()=>{
  const js=read('assets/js/app.js');
  assert.match(js,/\bvar limites\s*=\s*\{[^}]*\bdetails\s*:\s*3000\s*[,}]/);
  const css=read('assets/css/style.css'), pos=css.indexOf('/* Contrôle anti-robot des formulaires');
  assert.ok(pos>0);
  const carte=/\.tuile(?:s|__|(?=[^a-z0-9_-]))/i;
  assert.match('.tuile, .autre {color:red}',carte);
  assert.doesNotMatch(css.slice(pos),carte);
});

test('Publication — date effective du guide, mention de l’assurance sur les pages commerciales',()=>{
  const guide=read('conseils/calcul-surface-peinture/index.html');
  assert.doesNotMatch(guide,/Version de travail du/);
  assert.match(guide, /Publié le <time datetime="\d{4}-\d{2}-\d{2}">/);
  const faq=read('perpignan.html');
  const mention='Pour les travaux concernés, l’attestation décennale doit être jointe au devis et à la facture.';
  assert.ok(faq.split('</head>')[0].includes(mention));
  assert.ok(faq.split('</head>')[1].includes(mention));
  for (const f of ['index.html','perpignan.html','peintre-saint-cyprien/index.html','revetements-de-sol/index.html','realisations/peinture-appartement-saint-cyprien/index.html']) {
    assert.doesNotMatch(read(f),/attestations?[^<>]{0,80}sur demande/i);
  }
});

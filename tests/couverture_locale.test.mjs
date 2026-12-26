// Contrat de la version de travail. Ne collecte aucune donnée externe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const {projet,pourDevis}=createRequire(import.meta.url)('../sitesite-template/assets/js/surfaces.js');
const root=fileURLToPath(new URL('../sitesite-template/',import.meta.url));
const lire=p=>readFileSync(join(root,p),'utf8');
const host='https://styleetdeco.fr';
const url=f=>'/'+f.replace(/(^|\/)index\.html$/,'$1');
// La page privée « Messages » (noindex, hors sitemap) n'est pas une page du site : voir tests/assistant.test.mjs.
const liste=readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.html')&&!/^(?:google\w+\.html|messages\/)/.test(f));
const pages=new Map(liste.map(f=>[url(f),lire(f)]));
const ld=h=>[...h.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>JSON.parse(m[1])).flatMap(j=>j['@graph']||[j]);
const exceptions=['/404.html','/lead-rate-limited.html','/merci-rappel.html','/merci.html','/peinture-interieure-perpignan/'];
const sitemap=lire('sitemap.xml');
const locs=[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
const canon=h=>h.match(/<link rel="canonical" href="(.*?)"/)?.[1];
const indexables=[...pages].filter(([,h])=>!/<meta name="robots" content="[^"]*noindex/.test(h));
test('sitemap exhaustif, directives, adresses et identifiants de toutes les pages',()=>{
 assert.equal(liste.length,30);
 assert.deepEqual([...pages.keys()].filter(k=>!indexables.some(([a])=>a===k)).sort(),exceptions);
 assert.deepEqual(locs.slice().sort(),indexables.map(([k])=>host+k).sort());
 assert.equal(locs.length,25);
 assert.equal(new Set(indexables.map(([,h])=>h.match(/<title>(.+?)<\/title>/)[1])).size,25);
 for(const [k,h] of indexables){
  assert.equal(canon(h),host+k,k);
  assert.equal([...h.matchAll(/<link rel="canonical"/g)].length,1,k);
  assert.equal([...h.matchAll(/<h1\b/g)].length,1,k);
  assert.match(h,/<meta name="description"\s+content="[^"]+"/,k);
 }
 assert.equal(lire('robots.txt').includes('Sitemap: '+host+'/sitemap.xml'),true);
});
test('JSON-LD complet, fil visible et URL des guides, entreprise unique et stables destinations de service',()=>{
 let b=0;
 for(const [k,h] of pages){
   const blocks=ld(h);
   assert.equal((h.match(/application\/ld\+json/g)||[]).length,[...h.matchAll(/<script\b[^>]*type="application\/ld\+json"/g)].length,k);
   if(!exceptions.includes(k)&&!k.startsWith('/legal/')) assert.ok(blocks.length,k);
   for(const node of blocks){
     assert.ok(node['@type'],k);
     if(node['@type']==='HousePainter')b++;
     if(node['@type']==='BreadcrumbList'){
       assert.equal(node.itemListElement.at(-1).item,canon(h),k);
       node.itemListElement.forEach((v,i)=>{assert.equal(v.position,i+1,k);assert.ok(locs.includes(v.item)||(k==='/peinture-interieure-perpignan/'&&v.item===host+k&&i===node.itemListElement.length-1),k+' '+v.item)});
     }
     if(node.primaryImageOfPage?.contentUrl)assert.ok(h.includes('property="og:image" content="'+node.primaryImageOfPage.contentUrl+'"'),k);
   }
 }
 assert.equal(b,1);
 const sv=ld(pages.get('/')).filter(n=>n['@type']==='Service');
 assert.equal(sv.length,10);
 assert.equal(sv.filter(n=>n.url===host+'/revetements-de-sol/').length,2);
 const listeGuides=ld(pages.get('/conseils/')).find(n=>n.mainEntity?.['@type']==='ItemList').mainEntity.itemListElement;
 assert.equal(listeGuides.length,5);
 listeGuides.forEach(({position,url},i)=>{
   assert.equal(position,i+1);
   const html=pages.get(new URL(url).pathname);
   assert.equal(canon(html),url);
   const article=ld(html).find(t=>t['@type']==='Article');
   assert.ok(article && article.author && article.headline && article.dateModified && html.includes('datetime="'+article.dateModified+'"'),url);
 });
});
test('chaque lien interne aboutit, aucun fragment manquant ni identifiant HTML dupliqué',()=>{
 const ids=new Map();
 for(const [k,h] of pages){
  const values=[...h.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(values.length,new Set(values).size,k+' doublons '+values.filter((v,i)=>values.indexOf(v)!==i));
  ids.set(k,new Set(values));
 }
 const errors=[];
 for(const [k,h] of pages)for(const m of h.matchAll(/<a\b[^>]*?\shref="([^"]+)"/g)){
  const u=new URL(m[1],host+k);
  if(u.origin!==host)continue;
  if(!pages.has(u.pathname)){
   if(!existsSync(join(root,u.pathname))||u.pathname.endsWith('/'))errors.push(k+' → '+m[1]);
   continue;
  }
  if(u.hash&&!ids.get(u.pathname).has(decodeURIComponent(u.hash.slice(1))))errors.push(k+' → '+m[1]);
 }
 assert.deepEqual(errors,[]);
});
test('toutes les pages commerciales sont atteignables par de vrais liens HTML',()=>{
 const vus=new Set(['/']);
 for(const u of vus){
  for(const a of pages.get(u).matchAll(/<a\b[^>]*?\shref="([^"]+)"/g)){
   const t=new URL(a[1],host+u);
   if(t.origin===host&&pages.has(t.pathname)&&!exceptions.includes(t.pathname))vus.add(t.pathname);
  }
 }
 assert.deepEqual([...vus].sort(),indexables.map(([k])=>k).sort());
});
test('toutes les demandes avec détails ont un repli devis, tous les rappels rapides restent indépendants',()=>{
 let mixtes=0,rappels=0;
 for(const [k,h] of pages){
  for(const [f] of h.matchAll(/<form\b[\s\S]*?<\/form>/g)){
   assert.match(f,/action="\/\.netlify\/functions\/lead"/,k);
   if(f.includes('name="details"')){
    assert.match(f,/name="lead_priority" value="STANDARD"/,k);
    assert.ok(h.includes('id="demande-devis"'),k);
    mixtes++;
   }else{
    assert.match(f,/name="lead_priority" value="RAPPEL_30_MIN"/,k);
    rappels++;
   }
  }
  if(k.startsWith('/conseils/')){
   assert.match(h,/<main[\s\S]+?class="conclusion__actions">\s*<a class="btn btn--nuit js-devis" href="\/#demande-devis">Demander un devis<\/a>/,k);
   assert.ok(!h.includes('/perpignan.html#contact'),k);
  }
 }
 assert.deepEqual([mixtes,rappels],[17,34]);
 const appartement=pages.get('/realisations/peinture-appartement-saint-cyprien/');
 const formulaires=[...appartement.matchAll(/<form\b[\s\S]*?<\/form>/g)].map(([f])=>f);
 assert.equal(formulaires.length,2);
 assert.equal(formulaires.filter(f=>f.includes('name="details"')).length,1);
 for(const f of formulaires) assert.match(f,/name="form-name" value="lead_realisations"/);
 const sol=pages.get('/revetements-de-sol/');
 assert.equal((sol.match(/name="form-name" value="lead_sols"/g)||[]).length,2);
 assert.match(sol,/<a class="btn btn--orange js-devis sol-suite" href="#demande-devis">Demander un devis<\/a>/);
 assert.match(sol,/<div class="formulaire js-formulaire" id="demande-devis"|id="demande-devis" class="formulaire js-formulaire"/);
 assert.ok(!sol.includes('/perpignan.html#contact'));
});
test('chaque devis garde une réserve de saisie, quelle que soit la taille du relevé',()=>{
 for(const n of [1,2,12,17,18,24,25,37,40,120]){
   const lignes=Array.from({length:n},(_,i)=>(i+1)+' mur '+'.'.repeat(140));
   const b=pourDevis(lignes,'Surfaces à confirmer sur place.');
   assert.ok(b.texte.length<=1800 && b.texte.endsWith('Surfaces à confirmer sur place.'));
   assert.ok(b.compact?b.texte.includes(n+' relevés'):lignes.every(l=>b.texte.includes(l)));
 }
});
test('1 800 cas décimaux et ouvertures couvrant la totalité du support',()=>{
 for(let x=1;x<=60;x++)for(let y=1;y<=30;y++){
   const p={pan:true,panLargeur:String(x/10),panHauteur:String(y/10),panVide:String(x*y/100)};
   assert.equal(projet(p).champ,'panVide');
   assert.ok(projet({...p,panVide:String(x*y/100-.005)}).total>0);
 }
});
test('parcours vers les guides et depuis les deux villes sans confusion avec les pages publicitaires',()=>{
 for(const [k,g] of [['peinture-interieure-maison-standing-perpignan','placo-neuf-avant-peinture'],['peinture-piece-de-vie-saint-cyprien','preparer-mur-apres-detapissage']]){
  assert.ok(pages.get('/realisations/'+k+'/').split('<main')[1].split('</main>')[0].includes('href="/conseils/'+g+'/'));
 }
 for(const v of ['/perpignan.html','/peintre-saint-cyprien/']){
  const main=pages.get(v).split('<main')[1].split('</main>')[0];
  for(const u of ['/conseils/calcul-surface-peinture/', '/revetements-de-sol/'])assert.ok(main.includes('href="'+u),v+' '+u);
 }
});

test('Les deux FAQ distinguent la première réponse du délai de remise du devis',()=>{
 for(const page of ['/peintre-saint-cyprien/','/peinture-interieure-perpignan/']){
  assert.ok(pages.get(page).includes('Vous recevez une première réponse sous 24 h. Le délai de remise du devis dépend des travaux à chiffrer.'));
 }
});
test('Les teintes du sol et du séjour restent attribuées au bon chantier',()=>{
 assert.ok(pages.get('/revetements-de-sol/').includes('Séjour au sol clair et cuisine au sol aspect bois foncé'));
 assert.ok(sitemap.includes('Grand séjour ouvert aux murs grège'));
});

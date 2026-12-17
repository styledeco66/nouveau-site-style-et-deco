import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { projet, bilan }=createRequire(import.meta.url)('../sitesite-template/assets/js/surfaces.js');
const pan={pan:true,panLargeur:'3,60',panHauteur:'2,50',panVide:'0'};
const piece={longueur:'4',largeur:'3',hauteur:'2,5',ouvertures:'3',murs:true,plafond:true};
const sol={solSeul:true,sol:'12',murs:true,plafond:true};
test('un pan seul ne crée ni plafond, ni sol, même après un changement de mode',()=>{
  for (const p of [pan,{...piece,...pan},{...sol,...pan}]) {
    const r=projet(p);
    assert.deepEqual([r.total,r.plafond,r.solM2,r.brut],[9,0,null,false]);
    assert.equal(bilan([p]).solM2,null);
  }
  assert.equal(projet({...piece,...pan,pan:false}).total,44);
});
test('ouvertures absentes, nulles et mesurées',()=>{
  assert.equal(projet({...pan,panVide:''}).brut,true);
  assert.equal(projet({...pan,panVide:'1,8'}).total,7.2);
  assert.equal(bilan([pan,{...pan,panVide:''}]).brut,true);
});
test('pan seul et pièce se cumulent sans doublement',()=>{
  const r=bilan([piece,pan]);
  assert.deepEqual([r.murs,r.plafond,r.total,r.solM2],[41,12,53,12]);
  const s=bilan([sol,pan]);
  assert.deepEqual([s.murs,s.plafond,s.total,s.solM2],[null,12,null,12]);
});
test('ne pas chiffrer une surface incohérente',()=>{
  for(const panVide of ['10','-2','9','3e2','1.2,3','NaN']) assert.ok(projet({...pan,panVide}).erreur);
  for(const valeur of ['0','101','-1','','1,1,1','Infinity']) {
    assert.ok(projet({...pan,panLargeur:valeur}).erreur);
    assert.ok(projet({...pan,panHauteur:valeur}).erreur);
  }
});
test('120 murs, dont des valeurs décimales',()=>{
  for (let i=1;i<=120;i++){
    const p={pan:true,panLargeur:String(i/10),panHauteur:'2,5',panVide:String(i/100)};
    assert.ok(Math.abs(projet(p).total-i*0.24)<1e-10);
  }
});
test('exemple et formule visibles sans script',()=>{
  const html=readFileSync(new URL('../sitesite-template/conseils/calcul-surface-peinture/index.html',import.meta.url),'utf8');
  assert.match(html,/3,60 m × 2,50 m = 9 m²/);
});

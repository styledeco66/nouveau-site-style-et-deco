import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { projet, bilan } = createRequire(import.meta.url)("../sitesite-template/assets/js/surfaces.js");
const base = { longueur: "4", largeur: "3", hauteur: "2,5", ouvertures: "3", murs: true, plafond: true, solSeul:false };
const sol = { ...base, solSeul:true, sol:"12,5" };
test("deux pièces de 12 m², deux périmètres et deux surfaces distinctes",()=>{
  const a=projet(base), b=projet({...base,longueur:"6",largeur:"2"});
  assert.equal(a.solM2,b.solM2);
  assert.deepEqual([a.total,b.total],[44,49]);
});
test("54 géométries, calcul indépendant mur par mur",()=>{
  for(const [l,p] of [[4,3],[6,2],[5,5],[6.25,4],[6,6],[9,4]]) for(const h of [2.4,2.5,2.8]) for(const o of [2,3,6]){
    const res=projet({...base,longueur:String(l),largeur:String(p),hauteur:String(h),ouvertures:String(o)});
    assert.ok(Math.abs((l*h+p*h+l*h+p*h-o+l*p)-res.total)<1e-8);
  }
});
test("une ouverture inconnue reste distincte d’une ouverture nulle",()=>{
  const inconnu=projet({...base,ouvertures:" "}), aucun=projet({...base,ouvertures:"0"});
  assert.equal(inconnu.total,aucun.total);
  assert.equal(inconnu.brut,true);
  assert.equal(aucun.brut,false);
  assert.equal(projet({...base,ouvertures:"",murs:false}).brut,false);
});
test("les anciennes dimensions cachées sont ignorées et la surface au sol reste au sol",()=>{
  const r=projet({...sol,longueur:"impossible",ouvertures:"-2"});
  assert.deepEqual([r.total,r.murs,r.plafond,r.solM2],[null,null,12.5,12.5]);
  assert.equal(projet({...sol,plafond:false}).plafond,0);
  assert.equal(projet({...sol,murs:false}).total,12.5);
  assert.equal(projet({...base,sol:"-5"}).total,44);
});
test("aucune surface partielle de peinture présentée comme total",()=>{
  const r=bilan([base,sol]);
  assert.equal(r.incomplet,true);
  assert.deepEqual([r.solM2,r.plafond,r.total,r.murs],[24.5,24.5,null,null]);
  assert.equal(bilan([base,{...base,ouvertures:""}]).brut,true);
  assert.equal(bilan([base,{...sol,murs:false}]).total,56.5);
  assert.equal(bilan([base,{...sol,sol:""}]).erreur,true);
});
test("surfaces au sol et sélections impossibles",()=>{
  for(const v of ["","-2","0","3e2","abc","10001","1,5,4","Infinity"]) assert.ok(projet({...sol,sol:v}).erreur);
  assert.ok(projet({...sol,plafond:false,murs:false}).erreur);
  assert.equal(projet({...sol,sol:"10000"}).solM2,10000);
});
test("l’état des murs ne double pas la préparation",()=>{
  assert.equal(projet({...base,defauts:true}).total,44);
});

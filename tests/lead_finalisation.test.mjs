// Témoins synthétiques. Le transport des notifications est intégralement simulé.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { handleLead } from "../netlify/functions/lead.mjs";
const html = path => readFileSync(new URL("../sitesite-template/"+path,import.meta.url),"utf8");
const env = { CONTEXT:"production", LEAD_ALLOWED_ORIGINS:"https://site.test", LEAD_TURNSTILE_MODE:"off",
  RESEND_API_KEY:"TEST", LEAD_TO_EMAIL:"pro@example.test", LEAD_FROM_EMAIL:"atelier@example.test" };
const devis = { "form-name":"lead_contact", name:"Essai", phone:"0612345678", city:"Perpignan", email:"test@example.test", details:"Travaux de peinture", lead_priority:"STANDARD" };
const envoi = async (data,options={})=>{
  const messages=[];
  const request = new Request("https://site.test/.netlify/functions/lead",{
    method:"POST", headers:{origin:"https://site.test","content-type": options.native?"application/x-www-form-urlencoded":"application/json"},
    body:options.native ? new URLSearchParams(data) : JSON.stringify(data)
  });
  const result = await handleLead(request,{
    env:{...env,...options.env},geo:{country:{code:options.country||"FR"}}, now:()=>new Date("2026-12-17T10:00:00Z"),
    sleep:async()=>{},
    fetchImpl:async(_url,params)=>{
      messages.push(JSON.parse(params.body));
      return options.reponse ? options.reponse() : Response.json({id:"message-fictif"});
    }
  });
  return {result,messages};
};

test("validation des e-mails identique dans le formulaire et le traitement serveur",async()=>{
  const validation=html("assets/js/app.js").match(/function mailValide\(v\)\{[\s\S]*?\n  \}/);
  assert.ok(validation);
  const navigateur=vm.runInNewContext("("+validation[0]+")");
  const long="a".repeat(64)+"@"+"b".repeat(63)+"."+"c".repeat(63)+"."+"d".repeat(61);
  assert.equal(long.length,254);
  const bons=["essai@example.test","  x+test@sub.example.test  ","un.nom+chantier@a.b","o'neil@example.test",long];
  const mauvais=["a@b", "a@b.c.",".a@example.test","a.@example.test","a..b@example.test","a@.example.test","a@x..test",
    "a@-example.test","a@example-.test","a@example.t_est","émilie@example.test","a@éxample.test",
    "a".repeat(65)+"@example.test","a@"+"d".repeat(64)+".test",long+"x","a@ex.test\r\nBcc: q@example.test"];
  for(const [list,expected] of [[bons,true],[mauvais,false]]) for(const email of list){
    assert.equal(navigateur(email),expected,email);
    for(const lead_priority of ["STANDARD","RAPPEL_30_MIN"]){
      const {result,messages}=await envoi({...devis,email,lead_priority});
      assert.equal(result.status,expected?200:400,email);
      assert.equal(messages.length,expected?1:0,email);
      if(!expected)assert.equal((await result.json()).error,"invalid_email");
    }
  }
  assert.equal((await envoi({...devis,email:"",lead_priority:"RAPPEL_30_MIN"})).result.status,200);
  assert.equal((await envoi({...devis,email:""})).result.status,400);
  const bad=await envoi({...devis,email:"nom@example.test."},{native:true});
  assert.equal(bad.messages.length,0);
  assert.match(await bad.result.text(),/e-mail valide.*sans accent/);
});

function client({referrer="",url="https://site.test/#demande-devis",reply={ok:true,kind:"devis",next:"/merci.html"}}={}) {
  const events={}, calls=[], policies=[], ads=[], layer=[], redirects=[], agent={}, status={hidden:true}, button={disabled:false,setAttribute(){},removeAttribute(){}};
  const source = {...devis};
  const window={location:new URL(url),addEventListener:(type,fn)=>{events[type]=fn},
    StyleDecoAds:{registerQuote:x=>ads.push(x)},StyleDecoChatGPTAds:{registerQuote:x=>ads.push(x)}};
  vm.runInNewContext(html("assets/js/lead-form.js"), {URL,window,AbortSignal,document:{referrer,addEventListener(){}}});
  const form={ dataset:{},addEventListener:(type,fn)=>{agent[type]=fn},
    querySelector:key=>({".js-form-status":status,'[type="submit"]':button})[key]||null };
  window.StyleDecoLeadForm.bindLeadForm(form,{
    formData:()=>Object.entries(source),dataLayer:layer,redirect:x=>redirects.push(x),
    fetchImpl:async (_url,p)=>{calls.push(JSON.parse(p.body));policies.push(p.referrerPolicy);return Response.json(reply,{status:reply.ok?200:400})}
  });
  return {submit:()=>agent.submit({preventDefault(){}}),events,calls,policies,ads,layer,redirects,status,source,button};
}

test("un refus explicite d’e-mail par le serveur conserve la saisie et signale la cause",async()=>{
  const c=client({reply:{ok:false,error:"invalid_email"}});
  await c.submit();
  assert.match(c.status.textContent,/e-mail valide.*sans accent/);
  assert.equal(c.source.email,devis.email);
  assert.equal(c.button.disabled,false);
  assert.deepEqual(c.redirects,[]);
});

test("restauration en mémoire, la même demande n’est ni renvoyée ni recomptée",async()=>{
  const c=client();
  await c.submit();
  c.events.pageshow({persisted:true});
  assert.equal(c.button.disabled,false);
  await c.submit();
  assert.equal(c.calls.length,1);
  assert.equal(c.ads.length,2);
  assert.equal(c.layer.length,1);
  assert.match(c.status.textContent,/déjà/);
  c.source.city="Saint-Cyprien";
  await c.submit();
  assert.equal(c.calls.length,2);
  assert.notEqual(c.calls[0].submission_id,c.calls[1].submission_id);
});

test("libellés connus à la source et au retour au devis, sans transmettre d’URL",async()=>{
  for(const [path,id,nom] of [
    ["revetements-de-sol/","lead_sols","Revêtements de sol"],
    ["conseils/calcul-surface-peinture/","lead_calcul_surface","Calculateur de surface"],
    ["conseils/","lead_conseils","Conseils"],
    ["conseils/placo-neuf-avant-peinture/","lead_conseils","Conseils"]
  ]){
    const c=client({referrer:"https://site.test/"+path+"?nom=inconnu#autre"});
    await c.submit();
    assert.equal(c.calls[0]["form-name"],id+"_accueil");
    assert.deepEqual(c.policies,["origin"]);
    assert.doesNotMatch(JSON.stringify(c.calls[0]),/https:|nom=inconnu/);
    for(const lead_priority of ["STANDARD","RAPPEL_30_MIN"]) for(const suffix of ["","_accueil"]){
      const {result,messages}=await envoi({...devis,lead_priority,"form-name":id+suffix});
      assert.equal(result.status,200);
      for(const field of ["text","html"]){
        assert.ok(messages[0][field].includes(nom));
        if(suffix)assert.match(messages[0][field],/via l’accueil/);
      }
    }
  }
  for(const [referrer,url] of [["https://site.test.evil.test/conseils/"],["https://site.test/ailleurs/"],["https://site.test/conseils/confidentiel/"],["https://site.test/conseils/","https://site.test/"],["https://site.test/conseils/","https://site.test/perpignan.html#demande-devis"],[""]]){
    const c=client({referrer,url});await c.submit();assert.equal(c.calls[0]["form-name"],"lead_contact");
  }
  assert.equal((await envoi({...devis,"form-name":"lead_sols_inconnu"})).result.status,400);
});

test("la fiche de chaque origine transmet son code autorisé, même sans script",()=>{
  for(const [path,id] of [["revetements-de-sol/","lead_sols"],["conseils/calcul-surface-peinture/","lead_calcul_surface"],
    ...["","peinture-arrachee-autocollant-mur/","placo-neuf-avant-peinture/","preparer-mur-apres-detapissage/","traces-plafond-peinture/"].map(x=>["conseils/"+x,"lead_conseils"])]){
    const forms=html(path+"index.html").match(/<form\b[^>]*class="js-lead-form"[\s\S]*?<\/form>/g);
    assert.ok(forms?.length,path);
    for(const f of forms){
      assert.ok(f.includes('name="'+id+'"'),path);
      assert.ok(f.includes('name="form-name" value="'+id+'"'),path);
    }
  }
});

test("tri : deux catégories distinctes après réception, aucun journal de conversion ni détail personnel",async()=>{
  const ancien=console.info,logs=[];
  console.info=(...args)=>{if(args[0]==="lead_tri")logs.push(args)};
  try{
    const options={env:{LEAD_TURNSTILE_MODE:"quarantine",LEAD_GEO_MODE:"observe",LEAD_GEO_ALLOWED:"FR,ES"}};
    const payload={...devis,"form-name":"lead_sols",submission_id:"test-sols-haut"};
    await envoi(payload,{...options,env:{...options.env,CONTEXT:"branch-deploy"}});
    await envoi(payload,{...options,reponse:()=>Response.json({name:"error"},{status:422})});
    assert.equal(logs.length,0);
    for(const country of ["FR","US"]){
      const fields={...payload,submission_id:"essai-zone-"+country};
      const {result}=await envoi(fields,{...options,country});
      assert.equal((await result.json()).held,true);
      await envoi(fields,{...options,country});
      await envoi(fields,{...options,country,reponse:()=>Response.json({name:"invalid_idempotent_request"},{status:409})});
    }
    assert.deepEqual(logs,[
      ["lead_tri",{etat:"a_confirmer",demande:"devis",origine:"lead_sols"}],
      ["lead_tri",{etat:"a_verifier",demande:"devis",origine:"lead_sols"}]
    ]);
  }finally{console.info=ancien}
  for (const flag of ["held","replay"]){
    const c=client({reply:{ok:true,kind:"devis",next:"/merci.html",[flag]:true}});
    await c.submit();
    assert.deepEqual(c.layer,[]);assert.deepEqual(c.ads,[]);
    assert.deepEqual(c.redirects,["/merci.html"]);
  }
});

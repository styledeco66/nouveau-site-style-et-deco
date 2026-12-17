// Diagnostic local. Aucune entrée réelle, aucun transport réseau.
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { handleLead } from "../netlify/functions/lead.mjs";
const site = new URL("../sitesite-template/", import.meta.url);
const lire = nom => readFileSync(new URL(nom, site), "utf8");
const pages = readdirSync(site, { recursive:true }).filter(n => n.endsWith(".html")).map(n => [n, lire(n)]);
const formulaires = pages.flatMap(([n, html]) => [...html.matchAll(/<form\b[^>]*class="js-lead-form"[\s\S]*?<\/form>/g)].map(([f]) => [n, f]));
const devis = formulaires.filter(([,f]) => f.includes('name="details"'));

test("sans JavaScript, tous les formulaires présentent les seuls champs du parcours annoncé", () => {
  assert.ok(devis.length >= 14);
  assert.ok(formulaires.length >= 43);
  for (const [page, f] of formulaires) {
    assert.match(f, /method="POST" action="\/\.netlify\/functions\/lead"/, page);
    assert.match(f, /name="bot-field".*tabindex="-1"/, page);
    if (f.includes('data-fixed-mode="callback"')) {
      assert.match(f, /name="lead_priority" value="RAPPEL_30_MIN"/, page);
      assert.doesNotMatch(f, /name="(?:city|details)"/, page);
    } else {
      assert.match(f, /name="lead_priority" value="STANDARD"/, page);
      assert.match(f, /type="submit"[^>]*>Recevoir mon devis<\/button>/, page);
      for (const c of ["email","city","details","name","phone"]) assert.match(f, new RegExp('name="'+c+'"[^>]*required'),page);
      const html = lire(page);
      assert.match(html, /class="onglets"[^>]*hidden/,page);
      assert.match(html, /id="demande-devis" data-mode="devis"/,page);
      assert.match(html, /id="tab-devis" aria-selected="true"/,page);
      assert.doesNotMatch(html, /role="tabpanel" aria-labelledby="tab-rappel"/,page);
    }
  }
});

test("sans horloge disponible, les pages ne promettent pas une disponibilité immédiate", () => {
  for (const [page, html] of pages) {
    assert.doesNotMatch(html, /class="js-statut-titre">On décroche|class="js-statut-court">Disponible maintenant|class="js-promesse">sous 30|data-intro-callback="[^"]*30 min/,page);
  }
});

test("devis HTML sans jeton, tri actif, chaque origine conserve la description en texte et en HTML", async () => {
  const champs = { name:"Essai", phone:"0612345678", email:"essai@example.test", city:"Perpignan", details:"Préparer le plafond du séjour" };
  for (const [page, f] of devis) {
    const hidden = Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m=>m.slice(1,3)));
    const messages = [];
    const origin = "https://example.test";
    const req = new Request(origin+"/.netlify/functions/lead",{method:"POST", headers:{ origin },body:new URLSearchParams({...hidden,...champs})});
    const env = { CONTEXT:"production", LEAD_ALLOWED_ORIGINS:origin, LEAD_TURNSTILE_MODE:"quarantine", LEAD_GEO_MODE:"observe", LEAD_GEO_ALLOWED:"FR,ES", LEAD_CLIENT_CONFIRMATIONS:"on", LEAD_SCHEDULED_REMINDERS:"on", LEAD_TO_EMAIL:"contact@example.test", LEAD_FROM_EMAIL:"test@example.test", RESEND_API_KEY:"fake-key" };
    const result = await handleLead(req, {
      env, geo:{country:{code:"FR"}}, now:() => new Date("2026-12-17T22:00:00Z"),
      fetchImpl:async(_url, init)=>{ messages.push(JSON.parse(init.body)); return Response.json({id:"TEST"}); }
    });
    assert.equal(result.status,303,page);
    assert.match(result.headers.get("location"), /\/merci\.html$/, page);
    assert.equal(messages.length,1,page);
    assert.match(messages[0].text,/Préparer le plafond du séjour/,page);
    assert.match(messages[0].html,/Préparer le plafond du séjour/,page);
  }
});

test("notice cohérente avec l’absence de ville sur le rappel et le tri géographique combiné",() => {
  const html=lire("legal/politique-confidentialite.html");
  assert.doesNotMatch(html,/trois formulaires|aucune conséquence sur l’envoi|si renseignées, votre ville/);
  // Contrats de remplacement des six paragraphes de l’ancienne notice.
  assert.match(html,/demander un devis ou un rappel depuis plusieurs pages.+Netlify.+Resend/);
  assert.match(html,/Demande de devis<.+e-mail .obligatoire.+zone du chantier.+détails.+préremplie.+modifier/);
  assert.match(html,/Demande de rappel<.+champ e-mail.+laisser vide.+ville et les détails du projet ne sont pas transmis/);
  assert.match(html,/Données techniques d’un envoi<.+identifiant aléatoire.+doublons.+en mémoire.+photos jointes et écartées/);
  assert.match(html,/Notifications internes<.+rappel interne peut être programmé.+nom et votre numéro de téléphone/);
  assert.match(html,/Tri des demandes<.+vérification manuelle.+ne déclenchent aucune confirmation automatique.+ne déclenche pas de rappel programmé/);
  assert.match(html,/jusqu’à cinq photos/);
  assert.match(html,/pays seul/);
});

function envoi(champs, reponses, window, photos) {
  vm.runInNewContext(lire("assets/js/lead-form.js"), {window, AbortSignal});
  const listeners = {}, requetes = [], redirections = [];
  const form = {
    dataset:{}, addEventListener:(type,fn)=>{ listeners[type]=fn; },
    querySelector:()=>null
  };
  window.StyleDecoLeadForm.bindLeadForm(form,{
    formData:()=>Object.entries(champs),redirect:url=>redirections.push(url),dataLayer:[],
    photos:{collect:async()=>photos},
    fetchImpl: async(_url,init)=>{
      requetes.push(JSON.parse(init.body));
      const response=reponses.shift();
      return Response.json(response,{status:response.ok ? 200 : 503});
    }
  });
  return {form,requetes,redirections, envoyer:()=>listeners.submit({preventDefault(){}})};
}
test("après refus, pas d'empreinte personnelle dans le DOM et même identifiant malgré le renouvellement du jeton", async()=>{
  const champs = {name:"Donnée témoin",city:"Perpignan",lead_priority:"STANDARD","cf-turnstile-response":"jeton1"};
  const cas = envoi(champs,[{}, {}, {}, {}],{},[]);
  await cas.envoyer();
  assert.ok(!("submissionFingerprint" in cas.form.dataset));
  assert.doesNotMatch(JSON.stringify(cas.form.dataset),/Donnée|Perpignan|jeton/);
  champs["cf-turnstile-response"]="jeton2";
  await cas.envoyer();
  champs.city="Saint-Cyprien";
  await cas.envoyer();
  champs.lead_priority="RAPPEL_30_MIN";
  await cas.envoyer();
  const ids = cas.requetes.map(r=>r.submission_id);
  assert.equal(ids[0],ids[1]);
  assert.notEqual(ids[1],ids[2]);
  assert.notEqual(ids[2],ids[3]);
});

for (const prive of [false,true]) test("photos écartées imprimées avec leur nombre et le total, session "+(prive?"interdite":"autorisée"), async()=>{
  for (const [lost,total] of [[0,2],[1,1],[1,3],[2,4],[5,5]]) {
    const memo = new Map(), messages = [];
    const window = {
      get sessionStorage(){
        if(prive) throw Error("Stockage indisponible");
        return { getItem:k=>memo.get(k),setItem:(k,v)=>memo.set(k,v),removeItem:k=>memo.delete(k) };
      }
    };
    const cas=envoi({lead_priority:"STANDARD"},[{ok:true,kind:"devis",next:"/merci.html",photosLost:lost}],window,Array.from({length:total},(_,id)=>({id,data:"photo-fictive"})));
    await cas.envoyer();
    window.location=new URL(cas.redirections[0],"https://example.test");
    window.history={replaceState(_s,_t,url){window.location=new URL(url,window.location)}};
    const document={querySelector:()=>({after:n=>messages.push(n.textContent)}),createElement:()=>({setAttribute(){}})};
    const script=lire("assets/js/merci.js");
    vm.runInNewContext(script,{window,document});
    assert.equal(messages.length,lost?1:0);
    if(lost) assert.match(messages[0],new RegExp(lost+" (?:photo|photos) sur "+total+" "));
    vm.runInNewContext(script,{window,document});
    assert.equal(messages.length,lost?1:0,"message consommé une fois");
    assert.equal(window.location.hash,"");
  }
});

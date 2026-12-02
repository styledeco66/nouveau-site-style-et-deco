import assert from "node:assert/strict";
import { test } from "node:test";

import { config, handleLead } from "../netlify/functions/lead.mjs";

// Configuration et prospects factices ; seule l'adresse de blocage correspond à la règle du serveur.
const ENV = {
  LEAD_TURNSTILE_MODE: "off", // ces tests ne portent pas sur l'anti-robot (voir lead_turnstile.test.mjs)
  RESEND_API_KEY: "re_test_fake_key",
  LEAD_TO_EMAIL: "destinataire@example.test",
  LEAD_FROM_EMAIL: "Site <no-reply@example.test>",
  LEAD_ALLOWED_ORIGINS: "https://styleetdeco.fr",
};
const ORIGIN = "https://styleetdeco.fr";
const NOW = () => new Date("2026-09-20T10:00:00.000Z");

const validDevis = (overrides = {}) => ({
  "form-name": "lead_contact",
  submission_id: "3f2b8c1e-6a4d-4c55-9a51-0d5e2f7a9b10",
  name: "Marie Durand",
  phone: "06 12 34 56 78",
  email: "marie.durand@example.test",
  city: "Perpignan",
  details: "Peinture salon 25 m²",
  lead_priority: "STANDARD",
  subject: "sujet fourni par le client, ignoré",
  "bot-field": "",
  ...overrides,
});

const jsonRequest = (body, { origin = ORIGIN, method = "POST", headers = {} } = {}) =>
  new Request("https://styleetdeco.fr/.netlify/functions/lead", {
    method,
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      ...(origin ? { origin } : {}),
      ...headers,
    },
    body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

const makeFetch = (response = () => new Response(JSON.stringify({ id: "email_1" }), { status: 200 })) => {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return response();
  };
  fn.calls = calls;
  return fn;
};

const run = (request, { env = ENV, fetchImpl = makeFetch() } = {}) =>
  handleLead(request, { env, fetchImpl, now: NOW }).then((response) => ({ response, fetchImpl }));

test("adresse bloquée : aucun envoi sur les trois formulaires, en devis et rappel, JSON et sans JavaScript", async () => {
  for (const form of ["lead_hero", "lead_contact", "lead_perpignan"]) {
    for (const priority of ["STANDARD", "RAPPEL_30_MIN"]) {
      for (const email of ["boutrevor@outlook.com", "  BOUTREVOR@OUTLOOK.COM  ", "vinceweis@hotmail.com", "  VINCEWEIS@HOTMAIL.COM  ", "jdisanto@aexgroup.net", "  JDISANTO@AEXGROUP.NET  "]) {
        for (const html of [false, true]) {
          const payload = validDevis({ "form-name": form, lead_priority: priority, email });
          const request = html
            ? new Request(`${ORIGIN}/.netlify/functions/lead`, {
                method: "POST",
                headers: { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams(payload),
              })
            : jsonRequest(payload);
          const fetchImpl = makeFetch();
          const response = await handleLead(request, {
            env: { ...ENV, CONTEXT: "production", LEAD_CLIENT_CONFIRMATIONS: "on", LEAD_SCHEDULED_REMINDERS: "on" },
            fetchImpl,
            now: NOW,
          });
          assert.equal(response.status, 400);
          if (!html) assert.deepEqual(await response.json(), { ok: false, error: "invalid_request" });
          assert.equal(fetchImpl.calls.length, 0, "ni notification, ni confirmation, ni rappel");
        }
      }
    }
  }
});

test("signature de campagne : refus avec une nouvelle adresse et en rappel sans e-mail", async () => {
  for (const form of ["lead_hero", "lead_contact", "lead_perpignan"]) {
    for (const name of ["RobertJal", "  ROBERTJAL  "]) {
      for (const mode of ["devis", "rappel", "rappel_sans_email"]) {
        const payload = validDevis({
          "form-name": form,
          name,
          email: mode === "rappel_sans_email" ? "" : "nouvelle-adresse@example.test",
          lead_priority: mode === "devis" ? "STANDARD" : "RAPPEL_30_MIN",
        });
        const fetchImpl = makeFetch();
        const response = await handleLead(jsonRequest(payload), {
          env: { ...ENV, CONTEXT: "production", LEAD_CLIENT_CONFIRMATIONS: "on", LEAD_SCHEDULED_REMINDERS: "on" },
          fetchImpl,
          now: NOW,
        });
        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { ok: false, error: "invalid_request" });
        assert.equal(fetchImpl.calls.length, 0);
      }
    }
  }
});

test("le blocage du nom reste exact : un vrai prospect nommé Robert peut envoyer sa demande", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis({ name: "Robert Martin" })));
  assert.equal(response.status, 200);
  assert.equal(fetchImpl.calls.length, 1);
});

test("le blocage exact laisse passer une autre adresse du même fournisseur", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis({ email: "autre-prospect@outlook.com" })));
  assert.equal(response.status, 200);
  assert.equal(fetchImpl.calls.length, 1);
});

test("succès : envoie un e-mail via Resend et répond ok", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis()));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, kind: "devis", next: "/merci.html" });
  assert.equal(fetchImpl.calls.length, 1);
  const { url, init, body } = fetchImpl.calls[0];
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, "Bearer re_test_fake_key");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.equal(body.from, "Site <no-reply@example.test>");
  assert.deepEqual(body.to, ["destinataire@example.test"]);
  assert.equal(body.subject, "📩 DEMANDE DE DEVIS - Style & Deco");
  assert.equal(body.reply_to, "marie.durand@example.test");
  for (const value of ["Marie Durand", "06 12 34 56 78", "marie.durand@example.test", "Perpignan", "Peinture salon 25 m²", "lead_contact"]) {
    assert.ok(body.text.includes(value), `text contient ${value}`);
  }
  // HTML (design B) : le code technique du formulaire n'apparaît que dans le texte ; le HTML affiche son libellé lisible.
  for (const value of ["Marie Durand", "06 12 34 56 78", "marie.durand@example.test", "Perpignan", "Peinture salon 25 m²", "Accueil (formulaire de contact)"]) {
    assert.ok(body.html.includes(value), `html contient ${value}`);
  }
});

test("le sujet est fixé côté serveur : le champ subject du client est ignoré (hero/contact)", async () => {
  const { fetchImpl } = await run(jsonRequest(validDevis({ subject: "Injection\r\nBcc: x@example.test" })));
  assert.equal(fetchImpl.calls[0].body.subject, "📩 DEMANDE DE DEVIS - Style & Deco");
  assert.ok(!fetchImpl.calls[0].body.text.includes("Bcc:"));
});

const CALLBACK_SUBJECT = "[RAPPEL CLIENT] Nouveau rappel à effectuer";

test("rappel 30 min : nom et téléphone obligatoires, ville/détails optionnels, sujet prioritaire", async () => {
  const payload = validDevis({ lead_priority: "RAPPEL_30_MIN", email: undefined, city: undefined, details: undefined });
  const { response, fetchImpl } = await run(jsonRequest(payload));
  assert.equal(response.status, 200);
  assert.ok(fetchImpl.calls[0].body.subject.startsWith(CALLBACK_SUBJECT));

  for (const field of ["name", "phone"]) {
    const missing = await run(jsonRequest({ ...payload, [field]: "   " }));
    assert.equal(missing.response.status, 400, field);
    assert.equal(missing.fetchImpl.calls.length, 0, `aucun envoi si ${field} manque`);
  }
});

test("rappel : l'e-mail est FACULTATIF ; s'il est renseigné il doit être valide et sert de reply_to", async () => {
  const withoutEmail = await run(jsonRequest(validDevis({ lead_priority: "RAPPEL_30_MIN", email: undefined })));
  assert.equal(withoutEmail.response.status, 200);
  assert.ok(!("reply_to" in withoutEmail.fetchImpl.calls[0].body));
  assert.ok(!withoutEmail.fetchImpl.calls[0].body.text.includes("E-mail"));

  const empty = await run(jsonRequest(validDevis({ lead_priority: "RAPPEL_30_MIN", email: "  " })));
  assert.equal(empty.response.status, 200, "un e-mail vide ne bloque jamais un rappel");

  const withEmail = await run(jsonRequest(validDevis({ lead_priority: "RAPPEL_30_MIN" })));
  assert.equal(withEmail.response.status, 200);
  assert.equal(withEmail.fetchImpl.calls[0].body.reply_to, "marie.durand@example.test");
  assert.ok(withEmail.fetchImpl.calls[0].body.text.includes("marie.durand@example.test"));

  for (const email of ["pas-un-email", "a".repeat(300)]) {
    const { response, fetchImpl } = await run(jsonRequest(validDevis({ lead_priority: "RAPPEL_30_MIN", email })));
    assert.equal(response.status, 400, `un e-mail renseigné doit être valide (${email.slice(0, 12)})`);
    assert.equal(fetchImpl.calls.length, 0);
  }
});

test("devis : nom, e-mail, ville et détails obligatoires", async () => {
  for (const field of ["name", "email", "city", "details", "phone"]) {
    for (const blank of ["   ", undefined]) {
      const { response, fetchImpl } = await run(jsonRequest(validDevis({ [field]: blank })));
      assert.equal(response.status, 400, field);
      assert.equal((await response.json()).ok, false);
      assert.equal(fetchImpl.calls.length, 0, `aucun envoi si ${field} manque`);
    }
  }
});

test("devis : e-mail invalide rejeté, formats courants acceptés", async () => {
  const invalid = [
    "marie",
    "marie@",
    "@example.test",
    "marie@example",
    "marie durand@example.test",
    "marie@example.test, autre@example.test",
    "Marie <marie@example.test>",
    "marie@example.test\r\nBcc: x@example.test",
    "marie@@example.test",
    `${"a".repeat(250)}@example.test`,
  ];
  for (const form of ["lead_hero", "lead_contact", "lead_perpignan"]) {
    for (const email of invalid) {
      const { response, fetchImpl } = await run(jsonRequest(validDevis({ "form-name": form, email })));
      assert.equal(response.status, 400, `${form} : ${email}`);
      assert.equal(fetchImpl.calls.length, 0);
    }
  }
  for (const email of ["marie@example.test", "marie.durand+devis@sub.example.test", "M_D-66@example.fr"]) {
    const { response } = await run(jsonRequest(validDevis({ email })));
    assert.equal(response.status, 200, email);
  }
});

test("devis : l'e-mail est affiché dans la notification et utilisé comme reply_to, sans e-mail vers le prospect", async () => {
  for (const form of ["lead_hero", "lead_contact", "lead_perpignan"]) {
    const { response, fetchImpl } = await run(jsonRequest(validDevis({ "form-name": form, email: "  Marie.Durand@Example.test " })));
    assert.equal(response.status, 200, form);
    assert.equal(fetchImpl.calls.length, 1, "un seul e-mail : la notification interne");
    const body = fetchImpl.calls[0].body;
    assert.equal(body.reply_to, "Marie.Durand@Example.test");
    assert.deepEqual(body.to, ["destinataire@example.test"]);
    assert.ok(!("cc" in body) && !("bcc" in body));
    assert.ok(body.text.includes("E-mail : Marie.Durand@Example.test"));
    assert.ok(body.html.includes("Marie.Durand@Example.test"));
  }
});

test("devis : l'e-mail entre dans l'empreinte d'idempotence sans submission_id", async () => {
  const a = await run(jsonRequest(validDevis({ submission_id: undefined })));
  const b = await run(jsonRequest(validDevis({ submission_id: undefined, email: "autre@example.test" })));
  assert.notEqual(a.fetchImpl.calls[0].init.headers["Idempotency-Key"], b.fetchImpl.calls[0].init.headers["Idempotency-Key"]);
});

test("rappel : le téléphone reste obligatoire", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis({ lead_priority: "RAPPEL_30_MIN", phone: "" })));
  assert.equal(response.status, 400);
  assert.equal(fetchImpl.calls.length, 0);
});

test("téléphone invalide rejeté, formats français courants acceptés", async () => {
  for (const phone of ["abc", "12", "06 12 34 56 78 <script>", "0".repeat(40)]) {
    const { response } = await run(jsonRequest(validDevis({ phone })));
    assert.equal(response.status, 400, phone);
  }
  for (const phone of ["06 50 75 62 42", "0650756242", "+33 6 50 75 62 42", "06.50.75.62.42", "06-50-75-62-42"]) {
    const { response } = await run(jsonRequest(validDevis({ phone })));
    assert.equal(response.status, 200, phone);
  }
});

test("longueurs maximales imposées", async () => {
  for (const [field, length] of [["name", 101], ["city", 101], ["details", 3001], ["email", 255]]) {
    const { response } = await run(jsonRequest(validDevis({ [field]: "a".repeat(length) })));
    assert.equal(response.status, 400, field);
  }
});

test("formulaire inconnu rejeté", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis({ "form-name": "autre" })));
  assert.equal(response.status, 400);
  assert.equal(fetchImpl.calls.length, 0);
});

test("lead_perpignan : mêmes champs et mêmes règles que l'accueil (ville requise, sujet fixé par le serveur)", async () => {
  const payload = validDevis({ "form-name": "lead_perpignan", city: "Perpignan", subject: "texte du client, ignoré" });
  const { response, fetchImpl } = await run(jsonRequest(payload));
  assert.equal(response.status, 200);
  const body = fetchImpl.calls[0].body;
  assert.equal(body.subject, "📩 DEMANDE DE DEVIS - Perpignan");
  assert.ok(!body.text.includes("texte du client"));
  assert.ok(body.text.includes("Ville / Zone : Perpignan"));
  assert.equal(body.reply_to, "marie.durand@example.test");
  for (const missing of [{ city: "" }, { email: "" }, { details: "" }, { name: "" }]) {
    const r = await run(jsonRequest({ ...payload, ...missing }));
    assert.equal(r.response.status, 400, JSON.stringify(missing));
    assert.equal(r.fetchImpl.calls.length, 0);
  }
});

test("honeypot rempli : rien n'est envoyé et la réponse n'est pas un succès", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis({ "bot-field": "http://spam.example" })));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).ok, false);
  assert.equal(fetchImpl.calls.length, 0);
});

test("origine : refus si Origin absent, étranger ou lookalike", async () => {
  for (const origin of [null, "https://evil.example", "https://styleetdeco.fr.evil.example", "http://styleetdeco.fr", "null"]) {
    const { response, fetchImpl } = await run(jsonRequest(validDevis(), { origin }));
    assert.equal(response.status, 403, String(origin));
    assert.equal(fetchImpl.calls.length, 0);
  }
});

test("origine : repli sur Referer si Origin absent ; plusieurs origines configurables", async () => {
  const viaReferer = await run(jsonRequest(validDevis(), { origin: null, headers: { referer: "https://styleetdeco.fr/perpignan.html" } }));
  assert.equal(viaReferer.response.status, 200);

  const env = { ...ENV, LEAD_ALLOWED_ORIGINS: "https://styleetdeco.fr, https://preview.example.test" };
  const preview = await run(jsonRequest(validDevis(), { origin: "https://preview.example.test" }), { env });
  assert.equal(preview.response.status, 200);
});

test("origine autorisée par défaut si LEAD_ALLOWED_ORIGINS absent : domaine canonique uniquement", async () => {
  const env = { ...ENV };
  delete env.LEAD_ALLOWED_ORIGINS;
  const ok = await run(jsonRequest(validDevis()), { env });
  assert.equal(ok.response.status, 200);
  const ko = await run(jsonRequest(validDevis(), { origin: "https://evil.example" }), { env });
  assert.equal(ko.response.status, 403);
});

test("origine : sur un Deploy Preview Netlify (CONTEXT=deploy-preview), DEPLOY_PRIME_URL est accepté automatiquement, sans wildcard", async () => {
  const previewUrl = "https://deploy-preview-42--styledeco.netlify.app";
  const env = { ...ENV, CONTEXT: "deploy-preview", DEPLOY_PRIME_URL: previewUrl };

  const preview = await run(jsonRequest(validDevis(), { origin: previewUrl }), { env });
  assert.equal(preview.response.status, 200);

  // Un autre sous-domaine Netlify (pas celui de CE preview) reste refusé : pas de wildcard *.netlify.app.
  const otherPreview = await run(
    jsonRequest(validDevis(), { origin: "https://deploy-preview-999--styledeco.netlify.app" }),
    { env }
  );
  assert.equal(otherPreview.response.status, 403);

  // La liste explicite de production n'est pas affaiblie : un domaine hors liste reste refusé même avec DEPLOY_PRIME_URL défini.
  const stillForeign = await run(jsonRequest(validDevis(), { origin: "https://evil.example" }), { env });
  assert.equal(stillForeign.response.status, 403);
});

test("origine : sur un Deploy Preview, le contexte fourni par Netlify à la function suffit (sans CONTEXT ni DEPLOY_PRIME_URL)", async () => {
  // Cas réel constaté : variables CONTEXT / DEPLOY_PRIME_URL absentes à l'exécution ; LEAD_ALLOWED_ORIGINS du contexte preview obsolète.
  const previewUrl = "https://deploy-preview-9--iridescent-twilight-cce7df.netlify.app";
  const env = { ...ENV, LEAD_ALLOWED_ORIGINS: "https://deploy-preview-4--iridescent-twilight-cce7df.netlify.app" };
  const previewRequest = (origin) =>
    new Request(`${previewUrl}/.netlify/functions/lead`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(validDevis()),
    });
  const ok = await handleLead(previewRequest(previewUrl), { env, fetchImpl: makeFetch(), now: NOW, deploy: { context: "deploy-preview" } });
  assert.equal(ok.status, 200);
  // Un autre site, ou un autre preview, reste refusé même en deploy-preview.
  for (const origin of ["https://evil.example", "https://deploy-preview-3--autre.netlify.app", "https://styleetdeco.fr"]) {
    const refused = await handleLead(previewRequest(origin), { env, fetchImpl: makeFetch(), now: NOW, deploy: { context: "deploy-preview" } });
    assert.equal(refused.status, 403, origin);
  }
  // Hors contexte deploy-preview (production, branch deploy, contexte inconnu) : l'adresse du preview n'est jamais acceptée.
  for (const deploy of [{ context: "production" }, { context: "branch-deploy" }, {}, undefined]) {
    const refused = await handleLead(previewRequest(previewUrl), { env, fetchImpl: makeFetch(), now: NOW, deploy });
    assert.equal(refused.status, 403, JSON.stringify(deploy));
  }
  // L'origine propre de la requête n'est acceptée que si elle a la forme d'un preview Netlify.
  const fake = new Request("https://evil.example/.netlify/functions/lead", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify(validDevis()) });
  const spoof = await handleLead(fake, { env, fetchImpl: makeFetch(), now: NOW, deploy: { context: "deploy-preview" } });
  assert.equal(spoof.status, 403);
});

test("origine : DEPLOY_PRIME_URL est ignoré hors contexte deploy-preview (production, branch deploy, absent)", async () => {
  const previewUrl = "https://deploy-preview-42--styledeco.netlify.app";

  // Production : CONTEXT absent (comportement réel en production), DEPLOY_PRIME_URL tout de même présent.
  const prod = await run(jsonRequest(validDevis(), { origin: previewUrl }), {
    env: { ...ENV, DEPLOY_PRIME_URL: previewUrl },
  });
  assert.equal(prod.response.status, 403);

  // Production explicite : CONTEXT="production" avec DEPLOY_PRIME_URL présent ne gagne aucune origine.
  const explicitProd = await run(jsonRequest(validDevis(), { origin: previewUrl }), {
    env: { ...ENV, CONTEXT: "production", DEPLOY_PRIME_URL: previewUrl },
  });
  assert.equal(explicitProd.response.status, 403);

  // Branch deploy : CONTEXT="branch-deploy" avec DEPLOY_PRIME_URL présent ne gagne aucune origine.
  const branchUrl = "https://ma-branche--styledeco.netlify.app";
  const branch = await run(jsonRequest(validDevis(), { origin: branchUrl }), {
    env: { ...ENV, CONTEXT: "branch-deploy", DEPLOY_PRIME_URL: branchUrl },
  });
  assert.equal(branch.response.status, 403);

  // L'ancienne variable `URL` n'est plus utilisée pour cette autorisation automatique, même en deploy-preview.
  const urlIgnored = await run(jsonRequest(validDevis(), { origin: previewUrl }), {
    env: { ...ENV, CONTEXT: "deploy-preview", URL: previewUrl },
  });
  assert.equal(urlIgnored.response.status, 403);
});

test("méthodes autres que POST refusées (405)", async () => {
  const { response } = await run(jsonRequest(null, { method: "GET" }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
});

test("corps mal formé, type non supporté ou trop gros", async () => {
  const bad = await run(jsonRequest("{pas du json"));
  assert.equal(bad.response.status, 400);

  const wrongType = await run(jsonRequest("x", { headers: { "content-type": "text/plain" } }));
  assert.equal(wrongType.response.status, 415);

  const huge = await run(jsonRequest(validDevis({ details: "a".repeat(30000) })));
  assert.equal(huge.response.status, 413);
  assert.equal(huge.fetchImpl.calls.length, 0);
});

test("accepte application/x-www-form-urlencoded (formulaire sans JavaScript)", async () => {
  const body = new URLSearchParams({ ...validDevis(), "bot-field": "" }).toString();
  const request = new Request("https://styleetdeco.fr/.netlify/functions/lead", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN },
    body,
  });
  const { response, fetchImpl } = await run(request);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/merci.html");
  assert.equal(fetchImpl.calls.length, 1);
});

test("sans JavaScript, un échec renvoie une page HTML avec le message d'erreur exact (jamais de redirection succès)", async () => {
  const body = new URLSearchParams(validDevis()).toString();
  const request = new Request("https://styleetdeco.fr/.netlify/functions/lead", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN },
    body,
  });
  const fetchImpl = makeFetch(() => new Response("{}", { status: 500 }));
  const { response } = await run(request, { fetchImpl });
  assert.equal(response.status, 502);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.equal(response.headers.get("location"), null);
  const html = await response.text();
  assert.ok(html.replace(/<[^>]+>/g, "").includes("Votre demande n’a pas pu être envoyée. Réessayez dans quelques minutes ou appelez le 06 50 75 62 42."));
  assert.ok(html.includes('<a href="tel:+33650756242">06 50 75 62 42</a>'), "le numéro se touche pour appeler");
});

test("échec Resend (5xx, 4xx, réseau) : jamais de succès", async () => {
  for (const response of [() => new Response("{}", { status: 500 }), () => new Response("{}", { status: 422 }), () => new Response("{}", { status: 429 })]) {
    const result = await run(jsonRequest(validDevis()), { fetchImpl: makeFetch(response) });
    assert.equal(result.response.status, 502);
    assert.deepEqual(await result.response.json(), { ok: false, error: "delivery_failed" });
  }
  const network = async () => {
    throw new Error("réseau coupé");
  };
  network.calls = [];
  const result = await run(jsonRequest(validDevis()), { fetchImpl: network });
  assert.equal(result.response.status, 502);
  assert.equal((await result.response.json()).ok, false);
});

test("réponse Resend 200 sans identifiant d'e-mail : considérée comme un échec", async () => {
  const result = await run(jsonRequest(validDevis()), { fetchImpl: makeFetch(() => new Response("{}", { status: 200 })) });
  assert.equal(result.response.status, 502);
});

test("configuration manquante : échec explicite (500), aucun appel Resend", async () => {
  for (const key of ["RESEND_API_KEY", "LEAD_TO_EMAIL", "LEAD_FROM_EMAIL"]) {
    const env = { ...ENV };
    delete env[key];
    const { response, fetchImpl } = await run(jsonRequest(validDevis()), { env });
    assert.equal(response.status, 500, key);
    assert.equal((await response.json()).ok, false);
    assert.equal(fetchImpl.calls.length, 0);
  }
});

test("idempotence : Idempotency-Key dérivée du submission_id, stable entre deux tentatives", async () => {
  const first = await run(jsonRequest(validDevis()));
  const second = await run(jsonRequest(validDevis()));
  const key = first.fetchImpl.calls[0].init.headers["Idempotency-Key"];
  assert.match(key, /^lead-[A-Za-z0-9_-]{8,64}$/);
  assert.equal(key, second.fetchImpl.calls[0].init.headers["Idempotency-Key"]);

  const other = await run(jsonRequest(validDevis({ submission_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" })));
  assert.notEqual(key, other.fetchImpl.calls[0].init.headers["Idempotency-Key"]);
});

test("idempotence : submission_id absent ou invalide → clé dérivée du contenu et d'une fenêtre de 10 min", async () => {
  const payload = validDevis({ submission_id: undefined });
  const a = await run(jsonRequest(payload));
  const b = await run(jsonRequest(payload));
  const keyA = a.fetchImpl.calls[0].init.headers["Idempotency-Key"];
  assert.match(keyA, /^lead-[a-f0-9]{32}$/);
  assert.equal(keyA, b.fetchImpl.calls[0].init.headers["Idempotency-Key"]);

  const invalid = await run(jsonRequest(validDevis({ submission_id: "x\r\ny" })));
  assert.match(invalid.fetchImpl.calls[0].init.headers["Idempotency-Key"], /^lead-[a-f0-9]{32}$/);

  const differentContent = await run(jsonRequest(validDevis({ submission_id: undefined, details: "Autre projet" })));
  assert.notEqual(keyA, differentContent.fetchImpl.calls[0].init.headers["Idempotency-Key"]);

  const later = await handleLead(jsonRequest(payload), { env: ENV, fetchImpl: makeFetch(), now: () => new Date("2026-09-20T10:11:00.000Z") });
  assert.equal(later.status, 200);
});

test("minimisation : champs hors liste blanche non transmis, pas d'IP ni d'User-Agent dans l'e-mail", async () => {
  const request = jsonRequest(validDevis({ email_admin: "x@example.test", password: "secret", extra: "zzz" }), {
    headers: { "user-agent": "UA-SECRET-TEST", "x-forwarded-for": "203.0.113.9", "x-nf-client-connection-ip": "203.0.113.9" },
  });
  const { fetchImpl } = await run(request);
  const serialized = JSON.stringify(fetchImpl.calls[0].body);
  for (const leaked of ["x@example.test", "secret", "zzz", "UA-SECRET-TEST", "203.0.113.9", "3f2b8c1e"]) {
    assert.ok(!serialized.includes(leaked), `ne doit pas contenir ${leaked}`);
  }
});

test("le contenu HTML de l'e-mail est échappé", async () => {
  const { fetchImpl } = await run(jsonRequest(validDevis({ details: '<img src=x onerror="alert(1)"> & "quotes"' })));
  const { html, text } = fetchImpl.calls[0].body;
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;img src=x"));
  assert.ok(html.includes("&amp;"));
  assert.ok(text.includes("<img src=x"));
});

test("le contenu HTML échappe aussi un e-mail valide contenant des caractères HTML", async () => {
  // Seuls & et ' sont à la fois des adresses valides (atext) et des caractères HTML spéciaux.
  const email = "o'brien&sons@example.test";
  const { response, fetchImpl } = await run(jsonRequest(validDevis({ email })));
  assert.equal(response.status, 200);
  const { html, text, reply_to: replyTo } = fetchImpl.calls[0].body;
  assert.ok(html.includes("o&#39;brien&amp;sons@example.test"));
  assert.ok(!html.includes(email), "l'adresse brute n'apparaît pas dans le HTML");
  assert.ok(text.includes(`E-mail : ${email}`));
  assert.equal(replyTo, email);
});

test("devis : une valeur e-mail JSON non textuelle est refusée", async () => {
  const nonText = [123, true, null, ["marie.durand@example.test"], { address: "marie.durand@example.test" }];
  for (const form of ["lead_hero", "lead_contact", "lead_perpignan"]) {
    for (const email of nonText) {
      const { response, fetchImpl } = await run(jsonRequest(validDevis({ "form-name": form, email })));
      assert.equal(response.status, 400, `${form} : ${JSON.stringify(email)}`);
      assert.equal(fetchImpl.calls.length, 0);
    }
  }
});

test("lead_perpignan : le rappel fonctionne comme sur l'accueil (nom et téléphone suffisent, e-mail facultatif)", async () => {
  const { response, fetchImpl } = await run(jsonRequest({ "form-name": "lead_perpignan", name: "Marie", phone: "0612345678", lead_priority: "RAPPEL_30_MIN" }));
  assert.equal(response.status, 200);
  const body = fetchImpl.calls[0].body;
  assert.ok(body.subject.startsWith(CALLBACK_SUBJECT));
  assert.equal(body.reply_to, undefined);
  assert.ok(body.text.includes("Page Perpignan"));
});

// ---------------------------------------------------------------- antispam : blocages techniques + quarantaine
const SPAM_TEXT = "Bonjour, nous sommes une agence web. Création de site et SEO pour votre entreprise : référencement première page Google, audit gratuit sur https://seo-boost.example";
const ENV_Q = { ...ENV, LEAD_QUARANTINE_EMAIL: "tri+verif@example.test" };
const QUARANTINE_PREFIX = "[À VÉRIFIER] ";

test("antispam : un vrai client (devis) n'est ni mis en quarantaine ni marqué", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis()), { env: ENV_Q });
  assert.equal(response.status, 200);
  assert.equal(fetchImpl.calls.length, 1);
  assert.deepEqual(fetchImpl.calls[0].body.to, ["destinataire@example.test"]);
  assert.ok(!fetchImpl.calls[0].body.subject.startsWith(QUARANTINE_PREFIX));
  assert.ok(!fetchImpl.calls[0].body.text.includes("Contrôle antispam"));
});

test("antispam : une demande de rappel 30 min légitime va à la boîte principale", async () => {
  const { response, fetchImpl } = await run(jsonRequest({ "form-name": "lead_hero", name: "Marie", phone: "0612345678", lead_priority: "RAPPEL_30_MIN", "bot-field": "" }), { env: ENV_Q });
  assert.equal(response.status, 200);
  assert.deepEqual(fetchImpl.calls[0].body.to, ["destinataire@example.test"]);
  assert.ok(fetchImpl.calls[0].body.subject.startsWith(CALLBACK_SUBJECT));
});

test("blocage technique : honeypot rempli (formulaire ou appel direct) → refus générique, aucun e-mail, aucun détail divulgué", async () => {
  for (const form of ["lead_hero", "lead_contact", "lead_perpignan"]) {
    const { response, fetchImpl } = await run(jsonRequest(validDevis({ "form-name": form, "bot-field": "x" })), { env: ENV_Q });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { ok: false, error: "invalid_request" });
    assert.equal(fetchImpl.calls.length, 0);
  }
});

test("blocage technique : données invalides → refus, aucun e-mail", async () => {
  for (const bad of [{ phone: "abc" }, { email: "pas-un-email" }, { name: "" }, { "form-name": "autre" }]) {
    const { response, fetchImpl } = await run(jsonRequest(validDevis(bad)), { env: ENV_Q });
    assert.equal(response.status, 400);
    assert.equal(fetchImpl.calls.length, 0);
  }
});

test("quarantaine : un message publicitaire manifeste n'est JAMAIS refusé ni supprimé, mais envoyé à l'adresse de quarantaine", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis({ details: SPAM_TEXT, name: "Jean", city: "Paris" })), { env: ENV_Q });
  assert.equal(response.status, 200, "le visiteur voit un succès normal : aucun critère divulgué");
  // Le visiteur voit la même confirmation, mais la demande est « held » : le navigateur ne la compte pas comme conversion validée.
  assert.deepEqual(await response.json(), { ok: true, kind: "devis", next: "/merci.html", held: true });
  assert.equal(fetchImpl.calls.length, 1);
  const body = fetchImpl.calls[0].body;
  assert.deepEqual(body.to, ["tri+verif@example.test"]);
  assert.ok(body.subject.startsWith(QUARANTINE_PREFIX));
  assert.ok(body.text.includes("Contrôle antispam : QUARANTAINE"));
  assert.ok(body.text.includes("seo-boost.example"), "contenu intact : rien n'est altéré ni perdu");
});

test("quarantaine : appel direct à la function avec un texte publicitaire → même traitement (quarantaine, pas de perte)", async () => {
  const body = new URLSearchParams({ "form-name": "lead_contact", name: "Paul", phone: "0612345678", email: "paul@example.test", city: "Lyon", details: SPAM_TEXT, lead_priority: "STANDARD" }).toString();
  const request = new Request("https://styleetdeco.fr/.netlify/functions/lead", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }, body });
  const { response, fetchImpl } = await run(request, { env: ENV_Q });
  assert.equal(response.status, 303);
  assert.deepEqual(fetchImpl.calls[0].body.to, ["tri+verif@example.test"]);
});

test("quarantaine : sans LEAD_QUARANTINE_EMAIL, la demande suspecte n'est pas perdue (boîte principale, sujet préfixé)", async () => {
  const { response, fetchImpl } = await run(jsonRequest(validDevis({ details: SPAM_TEXT, name: "Jean", city: "Paris" })), { env: ENV });
  assert.equal(response.status, 200);
  assert.deepEqual(fetchImpl.calls[0].body.to, ["destinataire@example.test"]);
  assert.ok(fetchImpl.calls[0].body.subject.startsWith(QUARANTINE_PREFIX));
});

test("quarantaine : la quarantaine vaut aussi pour une demande de rappel publicitaire, sans détails ni e-mail", async () => {
  const { fetchImpl } = await run(jsonRequest({ "form-name": "lead_hero", name: "Agence SEO Pro", phone: "0612345678", lead_priority: "RAPPEL_30_MIN", details: SPAM_TEXT }), { env: ENV_Q });
  assert.equal(fetchImpl.calls.length, 1);
  assert.deepEqual(fetchImpl.calls[0].body.to, ["tri+verif@example.test"]);
});

test("légitimité : anglais, autre alphabet, remplissage rapide ou sans script ne suffisent JAMAIS à déclencher la quarantaine", async () => {
  const cases = [
    "Hello, I would like a quote to paint my apartment in Perpignan: two bedrooms, walls and ceilings, about 70 square meters. Could you please call me?",
    "Здравствуйте, мне нужна покраска стен в квартире в Перпиньяне, около 60 квадратных метров. Пожалуйста, позвоните мне.",
    "مرحبا، أحتاج إلى طلاء جدران شقتي في بربينيان، حوالي ٦٠ مترا مربعا. شكرا لكم.",
    "Hola, necesito pintar la fachada de mi casa en Perpiñán. Gracias.",
  ];
  for (const details of cases) {
    for (const extra of [{}, { form_started: NOW().getTime() - 800 }, { form_started: undefined }]) {
      const { response, fetchImpl } = await run(jsonRequest(validDevis({ details, name: "Client", ...extra })), { env: ENV_Q });
      assert.equal(response.status, 200);
      assert.deepEqual(fetchImpl.calls[0].body.to, ["destinataire@example.test"], details.slice(0, 30));
      assert.ok(!fetchImpl.calls[0].body.subject.startsWith(QUARANTINE_PREFIX));
    }
  }
});

test("légitimité : lien pertinent, mot inhabituel, syndics, agences et demandes urgentes restent en boîte principale", async () => {
  const texts = [
    "Peinture du salon et d'un mur d'entrée, photos ici : https://exemple.test/photos/123 et plan https://exemple.test/plan.pdf",
    "Je veux un site web... pardon, un mur façon tadelakt dans la salle de bain, 12 m², avec SEO ? Non, simplement une peinture lessivable.",
    "Syndic de copropriété : ravalement de façade et reprise de balcons, devis pour l'assemblée générale.",
    "Agence immobilière : remise en état d'un appartement avant location, urgent, 45 m².",
    "Dégât des eaux au plafond de la cuisine, besoin d'un rappel rapide pour reprendre l'enduit et repeindre.",
  ];
  for (const details of texts) {
    const { response, fetchImpl } = await run(jsonRequest(validDevis({ details })), { env: ENV_Q });
    assert.equal(response.status, 200);
    assert.deepEqual(fetchImpl.calls[0].body.to, ["destinataire@example.test"], details.slice(0, 30));
  }
});

test("légitimité : une demande n'est jamais perdue — tout message valide produit exactement un e-mail (principal ou quarantaine)", async () => {
  const messages = ["Peinture salon 25 m²", SPAM_TEXT, "Hello we can help increase your website traffic and ranking", "Lorem ipsum dolor sit amet", "x".repeat(40), "Рекламное предложение: создание сайтов и SEO"];
  for (const details of messages) {
    const { response, fetchImpl } = await run(jsonRequest(validDevis({ details })), { env: ENV_Q });
    assert.equal(response.status, 200, details.slice(0, 20));
    assert.equal(fetchImpl.calls.length, 1, details.slice(0, 20));
  }
});

test("antispam : plusieurs soumissions identiques rapprochées → un seul e-mail (idempotence) et limite de débit native déclarée", async () => {
  const fetchImpl = makeFetch();
  const keys = new Set();
  for (let i = 0; i < 3; i += 1) {
    const { response } = await run(jsonRequest(validDevis({ submission_id: undefined })), { fetchImpl });
    assert.equal(response.status, 200);
    keys.add(fetchImpl.calls[i].init.headers["Idempotency-Key"]);
  }
  assert.equal(keys.size, 1, "même clé : Resend n'enverra qu'un e-mail");
  assert.equal(config.rateLimit.windowLimit, 10);
});

test("antispam : les journaux ne contiennent ni données personnelles ni texte du message", async () => {
  const captured = [];
  const original = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...args) => captured.push(args.join(" "));
  try {
    await run(jsonRequest(validDevis({ details: SPAM_TEXT, name: "Jean Spammeur" })), { env: ENV_Q });
    await run(jsonRequest(validDevis({ "bot-field": "x" })), { env: ENV_Q });
  } finally {
    Object.assign(console, original);
  }
  const output = captured.join("\n");
  assert.ok(captured.length >= 2);
  for (const leaked of ["Jean Spammeur", "seo-boost", "agence web", "06 12 34 56 78", "marie.durand@example.test", "tri+verif"]) assert.ok(!output.includes(leaked), leaked);
});

test("les données d'un client légitime ne sont pas altérées par les contrôles", async () => {
  const { fetchImpl } = await run(jsonRequest(validDevis({ details: "Salon 25 m²\nPlafond + murs" })), { env: ENV_Q });
  const text = fetchImpl.calls[0].body.text;
  assert.ok(text.includes("Détails : Salon 25 m²\nPlafond + murs"));
  assert.ok(text.includes("Nom : Marie Durand"));
});

test("aucune donnée personnelle ni secret dans les logs", async () => {
  const captured = [];
  const original = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...args) => captured.push(args.join(" "));
  try {
    await run(jsonRequest(validDevis()), { fetchImpl: makeFetch(() => new Response("{}", { status: 500 })) });
  } finally {
    Object.assign(console, original);
  }
  const output = captured.join("\n");
  for (const leaked of ["Marie Durand", "06 12 34 56 78", "marie.durand@example.test", "re_test_fake_key", "destinataire@example.test"]) {
    assert.ok(!output.includes(leaked), `log ne doit pas contenir ${leaked}`);
  }
});

test("les réponses ne sont pas mises en cache", async () => {
  const { response } = await run(jsonRequest(validDevis()));
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("la function limite nativement les POST de demandes par IP", () => {
  assert.deepEqual(config, {
    path: "/.netlify/functions/lead",
    method: "POST",
    rateLimit: {
      action: "rewrite",
      to: "/lead-rate-limited.html",
      windowLimit: 10,
      windowSize: 60,
      aggregateBy: ["ip", "domain"],
    },
  });
});

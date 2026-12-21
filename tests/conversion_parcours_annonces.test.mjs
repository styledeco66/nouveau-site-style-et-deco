// Parcours des visiteurs venus d'une annonce (15/12/2026) :
// 1. le formulaire ne reste jamais bloqué si le contrôle anti-robot ne répond pas (ni succès, ni erreur) ;
// 2. sur téléphone, le bandeau de mesure publicitaire ne recouvre pas la barre d'actions et un bouton de devis reste visible en haut ;
// 3. le bandeau de photos de la page Peinture intérieure à Perpignan commence par des travaux d'intérieur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import vm from "node:vm";

const SITE = new URL("../sitesite-template/", import.meta.url);
const read = (file) => readFileSync(new URL(file, SITE), "utf8");

// ---------- 1. Garde anti-robot : attente bornée ----------
const loadModule = () => {
  const scripts = [];
  const document = {
    addEventListener() {}, querySelectorAll: () => [],
    createElement: (tag) => ({ tag, className: "", parentNode: null }),
    head: { append: (node) => scripts.push(node) },
  };
  const window = { location: { hostname: "styleetdeco.fr" }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  const context = { window, document, crypto: globalThis.crypto, AbortSignal, setTimeout: (...a) => globalThis.setTimeout(...a), clearTimeout: (...a) => globalThis.clearTimeout(...a) };
  vm.runInNewContext(read("assets/js/lead-form.js"), context);
  return { lib: window.StyleDecoLeadForm, window, scripts };
};
const makeForm = () => {
  const listeners = {}; const children = [];
  return { dataset: {}, addEventListener: (type, fn) => { listeners[type] = fn; }, querySelector: () => null, append: (node) => children.push(node), listeners, children };
};
const flush = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

test("script anti-robot qui ne répond jamais : le jeton est rendu vide après le délai prévu, sans bloquer l'envoi", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { lib } = loadModule(); const form = makeForm(); const guard = lib.createGuard(form);
    form.listeners.focusin(); // le visiteur commence à remplir : le script est demandé, il n'aboutit jamais
    let result; guard.token().then((value) => { result = value; });
    await flush(); assert.equal(result, undefined, "avant le délai, l'attente continue");
    mock.timers.tick(lib.TURNSTILE_WAIT_MS - 1); await flush(); assert.equal(result, undefined);
    mock.timers.tick(1); await flush();
    assert.equal(result, "", "après le délai, le serveur décide (jeton vide)");
  } finally { mock.timers.reset(); }
});

test("script anti-robot lent mais qui aboutit dans le délai : le jeton est bien joint", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { lib, window, scripts } = loadModule(); const form = makeForm(); const guard = lib.createGuard(form);
    form.listeners.focusin();
    let result; guard.token().then((value) => { result = value; });
    mock.timers.tick(3000); await flush();
    window.turnstile = { render: (slot, options) => { options.callback("JETON-LENT-0123456789"); return 1; }, reset() {} };
    scripts[0].onload(); await flush();
    assert.equal(result, "JETON-LENT-0123456789");
  } finally { mock.timers.reset(); }
});

test("script anti-robot en erreur explicite : réponse immédiate, jeton vide", async () => {
  const { lib, scripts } = loadModule(); const form = makeForm(); const guard = lib.createGuard(form);
  form.listeners.focusin(); scripts[0].onerror(); await flush();
  assert.equal(await guard.token(), "");
});

test("envoi avec un script anti-robot bloqué : la demande part après le délai, la saisie est conservée et le bouton n'est jamais figé", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { lib } = loadModule(); const form = makeForm();
    const status = { hidden: true, textContent: "" };
    const button = { disabled: false, attrs: {}, setAttribute(n, v) { this.attrs[n] = v; }, removeAttribute(n) { delete this.attrs[n]; } };
    const base = form.querySelector; form.querySelector = (s) => ({ ".js-form-status": status, '[type="submit"]': button })[s] || base(s);
    const fields = { "form-name": "lead_contact", name: "Marie", phone: "0612345678", city: "Perpignan", details: "Salon et couloir", lead_priority: "STANDARD", "bot-field": "" };
    const before = JSON.stringify(fields); const sent = []; const redirected = [];
    lib.bindLeadForm(form, {
      guard: lib.createGuard(form), formData: () => Object.entries(fields), redirect: (url) => redirected.push(url), dataLayer: [],
      fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok: true, kind: "devis", next: "/merci.html" }), { status: 200 }); },
    });
    form.listeners.focusin();
    form.listeners.submit({ preventDefault() {} });
    await flush();
    assert.equal(button.disabled, true); assert.equal(sent.length, 0, "en attente du contrôle");
    mock.timers.tick(lib.TURNSTILE_WAIT_MS); await flush(); await flush();
    assert.equal(sent.length, 1, "la demande est transmise au serveur, qui décide");
    assert.equal("turnstile_token" in sent[0], false);
    assert.equal(sent[0].name, "Marie"); assert.deepEqual(redirected, ["/merci.html"]);
    assert.equal(JSON.stringify(fields), before, "la saisie du prospect n'est pas modifiée");
  } finally { mock.timers.reset(); }
});

// ---------- 2. Téléphone : bandeau de mesure et bouton de devis ----------
const css = read("assets/css/style.css");
const mobileBlock = css.slice(css.indexOf("/* Parcours des visiteurs venus d'une annonce"));

test("téléphone : le bandeau de mesure se pose au-dessus de la barre d'actions, et seulement quand elle est visible", () => {
  assert.match(mobileBlock, /^@media \(max-width: 720px\)/m);
  assert.match(mobileBlock, /body:has\(\.barre-mobile\.is-on:not\(\.is-away\)\) \.ads-consent\{bottom:calc\(81px \+ env\(safe-area-inset-bottom,0px\)\)/);
  // la barre fait 73 px + la zone sûre : le bandeau reste au-dessus avec 8 px d'écart
  assert.match(css, /\.barre-mobile\{[^}]*padding:10px max\(12px, env\(safe-area-inset-right,0px\)\) calc\(10px \+ env\(safe-area-inset-bottom,0px\)\)/);
  assert.match(css, /\.barre-mobile \.btn\{min-height:5[24]px/);
});

test("téléphone : le bouton « Obtenir mon devis gratuit » ou « Demander un devis à Perpignan » est affiché sur les deux pages Perpignan des annonces seulement", () => {
  assert.match(mobileBlock, /\.heros__actions \.js-devis\.heros__devis--mobile[^{]*\{display:inline-flex/);
  assert.match(css, /@media \(max-width: 720px\)\{ \.heros__actions \.js-devis\{display:none\} \}/, "la règle d'origine des autres pages est conservée");
  const users = ["index.html", "perpignan.html", "peintre-saint-cyprien/index.html", "facade-saint-cyprien/index.html", "ravalement-facade-perpignan/index.html", "realisations/peinture-interieure-maison-standing-perpignan/index.html", "peinture-interieure-perpignan/index.html"]
    .filter((file) => read(file).includes("heros__devis--mobile"));
  assert.deepEqual(users, ["perpignan.html", "peinture-interieure-perpignan/index.html"]);
  const page = read("peinture-interieure-perpignan/index.html");
  assert.match(page, /<a class="btn btn--ligne js-devis heros__devis--mobile" href="#contact">Obtenir mon devis gratuit<\/a>/);
  assert.ok(page.indexOf("Appeler maintenant") < page.indexOf("heros__devis--mobile"), "l'appel reste le premier bouton");
});

// ---------- 3. Bandeau de photos ----------
test("page Peinture intérieure à Perpignan : le bandeau commence par des travaux d'intérieur, les deux moitiés de la boucle gardent le même ordre", () => {
  const page = read("peinture-interieure-perpignan/index.html");
  const start = page.indexOf('<div class="piste piste--longue"'); const end = page.indexOf("</div>", start);
  const figures = [...page.slice(start, end).matchAll(/<figure[^>]*><img[^>]*src="([^"]+)"[^>]*>\s*<figcaption>(.*?)<\/figcaption>/gs)]
    .map((m) => ({ file: m[1].split("/").pop(), caption: m[2].replace(/<[^>]+>/g, "") }));
  assert.equal(figures.length, 22);
  const [first, second] = [figures.slice(0, 11), figures.slice(11)];
  assert.deepEqual(first.map((f) => f.file), second.map((f) => f.file));
  assert.deepEqual(first.slice(0, 4).map((f) => f.file), ["peinture-plafond-perpignan-apres-1280.webp", "marmorino-clair-resultat-960.webp", "papier-peint-feuillages-960.webp", "marmorino-brun-resultat-720.webp"]);
  assert.equal(first[0].caption, "Plafond et murs, Perpignan", "la légende nomme Perpignan");
  // aucune photo ajoutée ni retirée
  assert.deepEqual([...first.map((f) => f.file)].sort(), ["apres-fond-640.webp", "apres-vitrine-640.webp", "grand-local-sol-clair-murs-placo-960.webp", "marmorino-brun-resultat-720.webp", "marmorino-clair-resultat-960.webp", "papier-peint-feuillages-960.webp", "peinture-plafond-perpignan-apres-1280.webp", "resultat-balcons-960.webp", "resultat-cuisine-640.webp", "resultat-ensemble-640.webp", "resultat-ensemble-960.webp"]);
});

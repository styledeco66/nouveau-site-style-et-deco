import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const SITE = "https://styleetdeco.fr";
const PREVIEW = "https://deploy-preview-99--iridescent-twilight-cce7df.netlify.app";
const POLICY = "/legal/politique-confidentialite.html";
const SAINT_CYPRIEN = "/peintre-saint-cyprien/";
const PERPIGNAN = "/perpignan.html";
const FIRST_CAMPAIGN = "?gad_source=1&gad_campaignid=24546614155";
const SECOND_CAMPAIGN = "?gad_source=1&gad_campaignid=24540940271";
const CHOICE = "styledeco-clarity-choice-v1";
const VISIT = "styledeco-clarity-visit-v1";
const PROJECT = "abc123test";
const TAG = `https://www.clarity.ms/tag/${PROJECT}`;
const readSite = (file) => readFileSync(new URL(`../sitesite-template/${file}`, import.meta.url), "utf8");
const source = readSite("assets/js/clarity-pilot.js");
const withProject = (id) => source.replace(/const PROJECT_ID = "[^"]*";/, `const PROJECT_ID = "${id}";`);

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function preference(store, choice) {
  store.setItem(CHOICE, JSON.stringify({ choice, expires: Date.now() + 60_000 }));
}

function element(tagName) {
  const listeners = new Map();
  const attributes = new Map();
  const controls = new Map();
  return {
    tagName: tagName.toUpperCase(),
    children: [],
    dataset: {},
    append(...children) { this.children.push(...children); },
    prepend(child) { this.children.unshift(child); },
    after(child) { this.adjacent = child; },
    remove() { this.removed = true; },
    setAttribute(name, value) { attributes.set(name, value); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    addEventListener(type, listener) { listeners.set(type, listener); },
    fire(type) { listeners.get(type)?.({ currentTarget: this, preventDefault() {} }); },
    focus() {},
    querySelector(selector) {
      if (selector === "button") return this.querySelector("[data-clarity-accept]");
      const attr = selector.match(/^\[([^\]]+)\]$/)?.[1];
      if (!attr || !this.innerHTML?.includes(attr)) return null;
      if (!controls.has(attr)) controls.set(attr, element("button"));
      return controls.get(attr);
    },
  };
}

function openPage({
  url = SITE + SAINT_CYPRIEN + FIRST_CAMPAIGN,
  referrer = "",
  localStorage = storage(),
  sessionStorage = storage(),
  project = PROJECT,
  navigationType = "navigate",
  opener = null,
  googleTag = {},
  leadFields = [],
} = {}) {
  const head = element("head");
  const body = element("body");
  const main = element("main");
  const listener = new Map();
  const documentListeners = new Map();
  const preferences = element("button");
  const scripts = [];
  const effects = [];
  const cookies = [];
  const location = Object.assign(new URL(url), { reload() { effects.push("reload"); } });
  preferences.hidden = true;

  const window = {
    location,
    localStorage,
    sessionStorage,
    opener,
    performance: { getEntriesByType: (type) => type === "navigation" ? [{ type: navigationType }] : [] },
    ...googleTag,
    addEventListener(type, callback) { listener.set(type, callback); },
  };
  function queuedCommands() {
    return Array.from(window.clarity?.q ?? [], (args) => JSON.parse(JSON.stringify(Array.from(args))));
  }
  head.append = (...children) => {
    head.children.push(...children);
    for (const child of children) {
      if (child.tagName === "SCRIPT") scripts.push({ child, commands: queuedCommands() });
      effects.push(child.tagName);
    }
  };
  head.appendChild = head.append;
  const document = {
    head,
    body,
    referrer,
    get cookie() { return "_clck=test-cookie; _clsk=test-session; _gcl_aw=google"; },
    set cookie(value) { cookies.push(value); },
    createElement: element,
    addEventListener(type, callback) { documentListeners.set(type, callback); },
    querySelectorAll: (selector) => selector === ".js-lead-form input, .js-lead-form textarea" ? leadFields : [],
    querySelector(selector) {
      if (selector === "main") return main;
      if (selector === "[data-clarity-preferences]") return preferences;
      return null;
    },
  };
  vm.runInNewContext(withProject(project), { window, document, URL, URLSearchParams });
  const panel = main.children.find((child) => child.tagName === "SECTION") ?? preferences.adjacent;
  return {
    localStorage, sessionStorage, location, scripts, effects, cookies, head, preferences, panel,
    click: (choice) => {
      const control = panel?.querySelector(`[data-clarity-${choice}]`);
      assert.ok(control, `bouton Clarity ${choice}`);
      control.fire("click");
    },
    emit: (type, event) => listener.get(type)?.(event),
    emitDocument: (type, event) => documentListeners.get(type)?.(event),
    commands: queuedCommands,
  };
}

function assertQuiet(page, label) {
  assert.deepEqual(page.scripts, [], label);
  assert.deepEqual(page.commands(), [], label);
  assert.equal(Boolean(page.panel), false, label);
  assert.equal(page.preferences.hidden, true, label);
}

test("Clarity : les deux campagnes reconnues attendent un choix explicite puis chargent une seule balise", () => {
  for (const [path, query] of [[SAINT_CYPRIEN, FIRST_CAMPAIGN], [PERPIGNAN, SECOND_CAMPAIGN]]) {
    const localStorage = storage();
    const oldGoogleChoice = JSON.stringify({ choice: "granted", expires: Date.now() + 60_000 });
    localStorage.setItem("styledeco-ads-consent-v2", oldGoogleChoice);
    const page = openPage({ url: SITE + path + query, localStorage });
    assert.equal(page.panel.hidden, false);
    assert.match(page.panel.innerHTML, /Clarity/);
    assert.deepEqual(page.scripts, []);
    assert.deepEqual(page.commands(), []);
    assert.equal(page.localStorage.getItem(CHOICE), null);
    assert.equal(page.sessionStorage.getItem(VISIT), null);

    page.click("accept");
    page.click("accept");
    assert.equal(page.scripts.length, 1);
    const [{ child, commands }] = page.scripts;
    assert.equal(child.src, TAG);
    assert.equal(child.async, true);
    assert.equal(child.referrerPolicy, "no-referrer");
    assert.deepEqual(commands.find(([method]) => method === "consentv2"), ["consentv2", {
      analytics_Storage: "granted",
      ad_Storage: "denied",
    }]);
    const campaign = commands.find(([method, key]) => method === "set" && key === "campagne");
    assert.equal(typeof campaign?.[2], "string");
    assert.doesNotMatch(campaign[2], /\d{8}|[?&=@]/);
    assert.equal(page.location.search, query);
    assert.equal(JSON.parse(page.localStorage.getItem(CHOICE)).choice, "granted");
    assert.equal(page.localStorage.getItem("styledeco-ads-consent-v2"), oldGoogleChoice);
  }
});

test("Clarity : un refus ne charge rien et reste en vigueur lors d’une autre arrivée Ads", () => {
  const page = openPage();
  page.click("refuse");
  assert.equal(JSON.parse(page.localStorage.getItem(CHOICE)).choice, "denied");
  assert.equal(page.sessionStorage.getItem(VISIT), null);
  assert.deepEqual(page.scripts, []);
  assert.deepEqual(page.commands(), []);
  const next = openPage({ localStorage: page.localStorage });
  assert.deepEqual(next.scripts, []);
  assert.equal(next.panel.hidden, true);
});

test("Clarity : le retrait bloque les requêtes avant le rechargement et efface la visite", () => {
  const page = openPage();
  page.click("accept");
  assert.equal(page.scripts.length, 1);
  page.sessionStorage.setItem("_cltk", "fake-clarity-tab");
  page.click("refuse");
  assert.equal(JSON.parse(page.localStorage.getItem(CHOICE)).choice, "denied");
  assert.equal(page.sessionStorage.getItem(VISIT), null);
  assert.equal(page.sessionStorage.getItem("_cltk"), null);
  assert.equal(page.scripts.length, 1);
  assert.deepEqual(page.effects, ["SCRIPT", "META", "reload"]);
  const [csp] = page.head.children.filter((node) => node.tagName === "META");
  assert.equal(csp.httpEquiv, "Content-Security-Policy");
  const cspDirectives = (policy) => new Map(policy.split(";").map((directive) => {
    const [name, ...values] = directive.trim().split(/\s+/);
    return [name, values];
  }));
  const directives = cspDirectives(csp.content);
  const original = cspDirectives(readSite("_headers").match(/Content-Security-Policy: ([^\n]+)/)[1]);
  for (const name of ["script-src", "connect-src"]) {
    assert.deepEqual(directives.get(name), original.get(name).filter((value) => !value.includes(".clarity.ms")), name);
  }
  assert.equal(directives.size, 2, "seules les directives utiles au blocage de Clarity sont renforcées");
  assert.equal(page.scripts[0].child.removed, true);
  assert.deepEqual(page.commands(), [["consentv2", {
    analytics_Storage: "denied",
    ad_Storage: "denied",
  }]], "les commandes de collecte encore en attente sont retirées");
  assert.ok(page.cookies.some((value) => value.startsWith("_clck=")));
  assert.ok(page.cookies.some((value) => value.startsWith("_clsk=")));
  assert.ok(page.cookies.every((value) => !value.startsWith("_gcl")), "les cookies Google restent intacts");
  assertQuiet(openPage({ localStorage: page.localStorage, sessionStorage: page.sessionStorage, navigationType: "reload" }));
});

test("Clarity : le retrait préserve un formulaire commencé ou rempli automatiquement", () => {
  for (const options of [
    { leadFields: [{ type: "tel", value: "0612345678", defaultValue: "" }] },
    {},
  ]) {
    const page = openPage(options);
    page.click("accept");
    if (!options.leadFields) {
      page.emitDocument("input", { target: { closest: (selector) => selector === ".js-lead-form" } });
    }
    page.click("refuse");
    assert.deepEqual(page.effects, ["SCRIPT", "META"], "le formulaire n’est pas rechargé");
    assert.equal(JSON.parse(page.localStorage.getItem(CHOICE)).choice, "denied");
    assert.equal(page.sessionStorage.getItem(VISIT), null);
    page.click("accept");
    assert.equal(page.scripts.length, 1);
  }
});

test("Clarity : une visite organique, directe ou via la fiche n’active rien malgré un accord antérieur", () => {
  for (const [search, referrer] of [
    ["", ""], ["", "https://www.google.fr/"], ["?utm_source=google&utm_medium=post", "https://www.google.com/"],
  ]) {
    const ads = openPage();
    ads.click("accept");
    const localStorage = ads.localStorage;
    const sessionStorage = ads.sessionStorage;
    assertQuiet(openPage({ url: SITE + SAINT_CYPRIEN + search, referrer, localStorage, sessionStorage }), referrer || "accès direct");
    assertQuiet(openPage({ url: SITE + PERPIGNAN, referrer: SITE + SAINT_CYPRIEN, localStorage, sessionStorage }), "page suivante hors Ads");
  }
});

test("Clarity : revenir à une ancienne page hors Ads coupe la visite payée dans l’onglet", () => {
  const direct = openPage({ url: SITE + SAINT_CYPRIEN });
  assertQuiet(direct, "la première page est hors Ads");
  const tab = { localStorage: direct.localStorage, sessionStorage: direct.sessionStorage };
  const ad = openPage(tab);
  ad.click("accept");
  assert.ok(tab.sessionStorage.getItem(VISIT));
  direct.emit("pageshow", { persisted: true });
  assert.equal(tab.sessionStorage.getItem(VISIT), null);
  assertQuiet(openPage({ ...tab, url: SITE + PERPIGNAN, referrer: direct.location.href }));
});

test("Clarity : rechargement, historique et fenêtre ouverte ne réactivent pas le pilote", () => {
  const landing = openPage();
  landing.click("accept");
  for (const options of [{ navigationType: "reload" }, { navigationType: "back_forward" }, { opener: {} }]) {
    assertQuiet(openPage({ ...options, localStorage: landing.localStorage }), JSON.stringify(options));
  }
  landing.emit("pageshow", { persisted: true });
  assert.deepEqual(landing.effects, ["SCRIPT", "META"], "l’ancien document est arrêté sur place");
  assert.equal(landing.sessionStorage.getItem(VISIT), null);
  assert.equal(landing.preferences.hidden, true);
  assert.equal(landing.panel.hidden, true);
});

test("Clarity : une balise Google déjà initialisée bloque la collecte Clarity", () => {
  for (const googleTag of [{ gtag() {} }, { google_tag_data: { ics: {} } }]) {
    const page = openPage({ googleTag });
    page.click("accept");
    assert.deepEqual(page.scripts, []);
    assert.deepEqual(page.commands(), []);
    assert.equal(page.sessionStorage.getItem(VISIT), null);
  }
});

test("Clarity : les identifiants de clic et les données d’URL non prévues restent hors collecte", () => {
  const localStorage = storage();
  preference(localStorage, "granted");
  for (const suffix of [
    "&gclid=Fictif1234", "&gbraid=Fictif1234", "&wbraid=Fictif1234", "&email=fictif%40example.invalid",
    "&gad_source=1", "&gad_campaignid=24546614155", "#fictif%40example.invalid",
  ]) {
    assertQuiet(openPage({ url: SITE + SAINT_CYPRIEN + FIRST_CAMPAIGN + suffix, localStorage }), suffix);
  }
  for (const referrer of ["https://www.google.com/search?q=fictif%40example.invalid", "https://other.example.invalid/"]) {
    assertQuiet(openPage({ referrer, localStorage }), referrer);
  }
  for (const query of ["?gad_source=1", "?gad_source=1&gad_campaignid=99999999999", "?gclid=Fictif1234"]) {
    assertQuiet(openPage({ url: SITE + SAINT_CYPRIEN + query, localStorage }), query);
  }
});

test("Clarity : seul le parcours payé reconnu continue dans le même onglet sur les pages du pilote", () => {
  const landing = openPage();
  landing.click("accept");
  const tab = { localStorage: landing.localStorage, sessionStorage: landing.sessionStorage };
  const next = openPage({ ...tab, url: SITE + "/facade-saint-cyprien/", referrer: landing.location.href });
  assert.equal(next.scripts.length, 1);
  assert.equal(next.panel.hidden, true);

  const newTab = openPage({ localStorage: tab.localStorage, url: SITE + SAINT_CYPRIEN, referrer: next.location.href });
  assertQuiet(newTab, "nouvel onglet");

  for (const path of ["/", "/merci.html", "/merci-rappel.html", "/realisations/"]) {
    assertQuiet(openPage({ ...tab, url: SITE + path + FIRST_CAMPAIGN, referrer: next.location.href }), path);
  }
});

test("Clarity : aucun appel sur un aperçu au clic, sur un autre domaine ou lorsque le projet manque", () => {
  const preview = openPage({ url: PREVIEW + SAINT_CYPRIEN + FIRST_CAMPAIGN });
  if (preview.panel) preview.click("accept");
  assert.deepEqual(preview.scripts, []);
  assert.deepEqual(preview.commands(), []);
  assertQuiet(openPage({ url: "https://styleetdeco.fr.example.invalid" + SAINT_CYPRIEN + FIRST_CAMPAIGN }));
  assertQuiet(openPage({ project: "" }));
});

test("Clarity : les pages du pilote masquent chaque formulaire de devis ou de rappel", () => {
  for (const [file, expected] of [
    ["peintre-saint-cyprien/index.html", 3], ["facade-saint-cyprien/index.html", 3], ["perpignan.html", 3],
    ["realisations/ravalement-facade-immeuble-perpignan/index.html", 2],
  ]) {
    const html = readSite(file);
    assert.equal(html.match(/assets\/js\/clarity-pilot\.js\?v=/g)?.length, 1, file);
    const forms = html.match(/<form\b[^>]*>/gi);
    assert.equal(forms.length, expected, file);
    for (const form of forms) {
      assert.match(form, /\bdata-clarity-mask="true"/);
      assert.match(form, /\baction="\/\.netlify\/functions\/lead"/);
    }
  }
  for (const file of ["index.html", "merci.html", "merci-rappel.html"]) {
    assert.doesNotMatch(readSite(file), /clarity-pilot\.js/, file);
  }
});

test("Clarity : la politique propose de retirer un accord sans charger la balise", () => {
  const ad = openPage();
  ad.click("accept");
  const page = openPage({ url: SITE + POLICY, localStorage: ad.localStorage });
  assert.equal(page.preferences.hidden, false);
  assert.equal(page.panel.hidden, true);
  assert.deepEqual(page.scripts, []);
  page.preferences.fire("click");
  assert.equal(page.panel.hidden, false);
  page.click("refuse");
  assert.equal(JSON.parse(page.localStorage.getItem(CHOICE)).choice, "denied");
  assert.deepEqual(page.scripts, []);
  ad.emit("storage", { key: CHOICE });
  assert.equal(ad.sessionStorage.getItem(VISIT), null);
  assert.deepEqual(ad.effects, ["SCRIPT", "META", "reload"], "l’onglet Ads ferme aussi la collecte");
});

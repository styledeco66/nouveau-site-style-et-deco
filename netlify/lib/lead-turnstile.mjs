// Protection anti-robot des ENVOIS de formulaires : Cloudflare Turnstile (version gratuite), vérification côté serveur.
// Modes (variable LEAD_TURNSTILE_MODE) : off (défaut en production : aucun effet) | observe (vérifie et journalise, ne refuse jamais)
//   | quarantine (ne refuse jamais : tout jeton non valide met la demande en quarantaine) | enforce (refuse).
//   Une valeur non reconnue (faute de frappe) ne désactive JAMAIS la protection en silence : toutes les demandes partent alors en
//   quarantaine avec le motif « turnstile_mode_invalide » (visible dans chaque courriel), sans compter comme conversion.
// Aperçus Netlify : enforce avec les clés de TEST publiées par Cloudflare (le widget y réussit toujours) ; en aperçu, le secret de test est
//   imposé quoi que contienne l'environnement. Les clés de test sont REFUSÉES hors aperçu (motif « turnstile_secret_de_test »).
// Secret de production : variable LEAD_TURNSTILE_SECRET (jamais dans le dépôt).
// Un jeton absent, invalide, expiré, réutilisé, émis pour un autre domaine ou une autre action : demande REFUSÉE (enforce).
// Service indisponible ou secret absent / refusé (mauvais réglage) : jamais de refus d'un visiteur à cause de nous, mais jamais de
// désactivation silencieuse non plus : quarantaine avec le motif, et la demande n'est pas comptée comme conversion.

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
// Clés de test publiées par Cloudflare (https://developers.cloudflare.com/turnstile/reference/testing/) : sans valeur de sécurité.
export const TURNSTILE_TEST_SECRET_PASS = "1x0000000000000000000000000000000AA";
export const TURNSTILE_TEST_SECRET_FAIL = "2x0000000000000000000000000000000AA";
export const TURNSTILE_TEST_SECRET_SPENT = "3x0000000000000000000000000000000AA";
const TEST_SECRETS = new Set([TURNSTILE_TEST_SECRET_PASS, TURNSTILE_TEST_SECRET_FAIL, TURNSTILE_TEST_SECRET_SPENT]);
export const isTestSecret = (secret) => TEST_SECRETS.has(String(secret || "").trim()) || /^[123]x0{20,}[A-Za-z0-9]*$/.test(String(secret || "").trim());
export const TURNSTILE_ACTION = "formulaire-site";
export const TURNSTILE_DEFAULT_HOSTNAMES = ["styleetdeco.fr", "www.styleetdeco.fr"];
const VERIFY_TIMEOUT_MS = 4000;
const SEEN_TTL_MS = 6 * 60 * 1000; // un jeton Turnstile vit 300 s : au-delà, Cloudflare le refuse de toute façon

export const turnstileMode = (env, { preview = false } = {}) => {
  const value = String((env && env.LEAD_TURNSTILE_MODE) || "").trim().toLowerCase();
  if (value === "observe" || value === "quarantine" || value === "enforce" || value === "off") return value;
  if (value) return "invalid";
  return preview ? "enforce" : "off";
};

// En aperçu : toujours la clé de test. Ailleurs : uniquement le secret configuré (jamais une clé de test, jamais de valeur par défaut).
export const turnstileSecret = (env, { preview = false } = {}) => {
  if (preview) return TURNSTILE_TEST_SECRET_PASS;
  return String((env && env.LEAD_TURNSTILE_SECRET) || "").trim();
};

export const turnstileHostnames = (env) => {
  const extra = String((env && env.LEAD_TURNSTILE_HOSTNAMES) || "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter((host) => /^[a-z0-9.-]+$/.test(host));
  return [...TURNSTILE_DEFAULT_HOSTNAMES, ...extra];
};

const cleanToken = (value) => (typeof value === "string" && value.length >= 10 && value.length <= 2048 ? value : "");

// Jetons déjà présentés à CETTE instance de la fonction : une utilisation simultanée ou répétée du même jeton est refusée avant même
// d'interroger Cloudflare (qui, lui, n'accepte un jeton qu'une fois, partout). Défense complémentaire, jamais la seule.
const seenTokens = new Map();
const claimToken = (token, nowMs) => {
  for (const [key, expires] of seenTokens) if (expires <= nowMs) seenTokens.delete(key);
  if (seenTokens.has(token)) return false;
  seenTokens.set(token, nowMs + SEEN_TTL_MS);
  return true;
};
export const resetSeenTokens = () => seenTokens.clear();

// Résultat : "valid" | "missing" | "rejected" (invalide, expiré, réutilisé, mauvais domaine ou mauvaise action) | "unavailable" (panne,
// délai, secret absent ou refusé, clé de test hors aperçu).
export const verifyTurnstile = async ({
  token,
  secret,
  fetchImpl = fetch,
  timeoutMs = VERIFY_TIMEOUT_MS,
  expectedAction = "",
  hostnames = TURNSTILE_DEFAULT_HOSTNAMES,
  preview = false,
  nowMs = Date.now(),
}) => {
  const response = cleanToken(token);
  if (!response) return { result: "missing" };
  if (!secret) return { result: "unavailable", code: "no_secret" };
  if (!preview && isTestSecret(secret)) return { result: "unavailable", code: "test_secret_in_production" };
  // Aperçus : la clé de test renvoie TOUJOURS le même jeton factice, qu'on ne peut donc pas traiter comme à usage unique.
  if (!preview && !claimToken(response, nowMs)) return { result: "rejected", code: "duplicate_local" };
  try {
    const answer = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response }).toString(),
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (!answer.ok) {
      seenTokens.delete(response);
      return { result: "unavailable", code: `http_${answer.status}` };
    }
    const data = await answer.json();
    if (data && data.success === true) {
      // Les clés de test renvoient un domaine factice (example.com) et aucune action : ces contrôles ne valent qu'avec un vrai jeton.
      if (!preview) {
        const hostname = String(data.hostname || "").toLowerCase();
        if (!hostnames.includes(hostname)) return { result: "rejected", code: "hostname_mismatch" };
        if (expectedAction && String(data.action || "") !== expectedAction) return { result: "rejected", code: "action_mismatch" };
      }
      return { result: "valid" };
    }
    const codes = Array.isArray(data && data["error-codes"]) ? data["error-codes"] : [];
    if (codes.some((code) => code === "missing-input-secret" || code === "invalid-input-secret" || code === "internal-error")) {
      seenTokens.delete(response);
      return { result: "unavailable", code: codes[0] };
    }
    return { result: "rejected", code: codes[0] || "unknown" };
  } catch {
    seenTokens.delete(response);
    return { result: "unavailable", code: "network" };
  }
};

// Décision complète : { reject: code | null, quarantine: motif | null, mode, summary }.
//   summary : état résumé pour le journal et l'en-tête invisible du courriel (observation).
export const evaluateTurnstile = async ({ env, preview, token, fetchImpl, action = "", nowMs, log = console }) => {
  const mode = turnstileMode(env, { preview });
  if (mode === "off") return { reject: null, quarantine: null, mode, summary: "off" };
  if (mode === "invalid") {
    log.error("lead: LEAD_TURNSTILE_MODE non reconnu : toutes les demandes sont mises en quarantaine");
    return { reject: null, quarantine: "turnstile_mode_invalide", mode, summary: "mode_invalide" };
  }
  const outcome = await verifyTurnstile({
    token,
    secret: turnstileSecret(env, { preview }),
    fetchImpl,
    expectedAction: action,
    hostnames: turnstileHostnames(env),
    preview,
    nowMs,
  });
  const summary = outcome.result === "valid" ? "valide" : `${outcome.result}${outcome.code ? `:${outcome.code}` : ""}`;
  if (outcome.result === "valid") return { reject: null, quarantine: null, mode, summary };
  log.warn(`lead: contrôle anti-robot ${summary}, mode ${mode}`);
  if (outcome.result === "unavailable") {
    if (/secret/.test(outcome.code || "")) log.error("lead: contrôle anti-robot mal configuré (secret absent, refusé ou clé de test)");
    // Observation : rien ne change pour la demande. Sinon : quarantaine avec motif, jamais de refus ni de désactivation silencieuse.
    return { reject: null, quarantine: mode === "observe" ? null : `turnstile_indisponible_${outcome.code || "inconnu"}`, mode, summary };
  }
  if (mode === "observe") return { reject: null, quarantine: null, mode, summary };
  // Quarantaine : la demande arrive quand même (marquée), sans envoi automatique ni conversion. Aucun visiteur réel n'est refusé.
  if (mode === "quarantine") return { reject: null, quarantine: `turnstile_${summary}`, mode, summary };
  return { reject: outcome.result === "missing" ? "robot_check_missing" : "robot_check_failed", quarantine: null, mode, summary };
};

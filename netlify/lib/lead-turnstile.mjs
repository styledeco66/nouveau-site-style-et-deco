// Protection anti-robot des ENVOIS de formulaires : Cloudflare Turnstile (version gratuite), vérification côté serveur.
// Modes (variable LEAD_TURNSTILE_MODE) : off (défaut en production : aucun effet) | observe (vérifie et journalise sans refuser) | enforce.
// Aperçus Netlify : enforce avec les clés de TEST publiées par Cloudflare (le widget y réussit toujours), sans aucune variable à régler.
// Secret de production : variable LEAD_TURNSTILE_SECRET (jamais dans le dépôt). Jeton absent : refusé en enforce, sauf si
// LEAD_TURNSTILE_MISSING=quarantine (la demande est alors transmise en quarantaine). Service indisponible ou secret mal réglé : JAMAIS de
// refus d'un visiteur à cause de nous : la demande est transmise en quarantaine, avec le motif dans le courriel.

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
// Clés de test publiées par Cloudflare (https://developers.cloudflare.com/turnstile/reference/testing/) : sans valeur de sécurité.
export const TURNSTILE_TEST_SECRET_PASS = "1x0000000000000000000000000000000AA";
export const TURNSTILE_TEST_SECRET_FAIL = "2x0000000000000000000000000000000AA";
export const TURNSTILE_TEST_SECRET_SPENT = "3x0000000000000000000000000000000AA";
const VERIFY_TIMEOUT_MS = 4000;

export const turnstileMode = (env, { preview = false } = {}) => {
  const value = String((env && env.LEAD_TURNSTILE_MODE) || "").trim().toLowerCase();
  if (value === "observe" || value === "enforce" || value === "off") return value;
  return preview ? "enforce" : "off";
};

export const turnstileSecret = (env, { preview = false } = {}) => {
  const configured = String((env && env.LEAD_TURNSTILE_SECRET) || "").trim();
  if (configured) return configured;
  return preview ? TURNSTILE_TEST_SECRET_PASS : "";
};

const cleanToken = (value) => (typeof value === "string" && value.length >= 10 && value.length <= 2048 ? value : "");

// Résultat : "valid" | "missing" | "rejected" (jeton invalide, expiré ou déjà utilisé) | "unavailable" (panne, délai, secret absent ou refusé).
export const verifyTurnstile = async ({ token, secret, fetchImpl = fetch, timeoutMs = VERIFY_TIMEOUT_MS }) => {
  const response = cleanToken(token);
  if (!response) return { result: "missing" };
  if (!secret) return { result: "unavailable", code: "no_secret" };
  try {
    const answer = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response }).toString(),
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (!answer.ok) return { result: "unavailable", code: `http_${answer.status}` };
    const data = await answer.json();
    if (data && data.success === true) return { result: "valid" };
    const codes = Array.isArray(data && data["error-codes"]) ? data["error-codes"] : [];
    if (codes.some((code) => code === "missing-input-secret" || code === "invalid-input-secret" || code === "internal-error")) {
      return { result: "unavailable", code: codes[0] };
    }
    return { result: "rejected", code: codes[0] || "unknown" };
  } catch {
    return { result: "unavailable", code: "network" };
  }
};

// Décision complète : { reject: code | null, quarantine: motif | null }.
export const evaluateTurnstile = async ({ env, preview, token, fetchImpl, log = console }) => {
  const mode = turnstileMode(env, { preview });
  if (mode === "off") return { reject: null, quarantine: null, mode };
  const outcome = await verifyTurnstile({ token, secret: turnstileSecret(env, { preview }), fetchImpl });
  if (outcome.result === "valid") return { reject: null, quarantine: null, mode };
  const missingPolicy = String((env && env.LEAD_TURNSTILE_MISSING) || "").trim().toLowerCase() === "quarantine" ? "quarantine" : "reject";
  log.warn(`lead: contrôle anti-robot ${outcome.result}${outcome.code ? ` (${outcome.code})` : ""}, mode ${mode}`);
  if (outcome.result === "unavailable") {
    if (outcome.code === "no_secret" || /secret/.test(outcome.code || "")) log.error("lead: contrôle anti-robot mal configuré (secret absent ou refusé)");
    return { reject: null, quarantine: `turnstile_unavailable_${outcome.code || "unknown"}`, mode };
  }
  if (mode === "observe") return { reject: null, quarantine: null, mode };
  if (outcome.result === "missing") {
    return missingPolicy === "quarantine" ? { reject: null, quarantine: "turnstile_missing", mode } : { reject: "robot_check_missing", quarantine: null, mode };
  }
  return { reject: "robot_check_failed", quarantine: null, mode };
};

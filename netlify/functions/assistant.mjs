// Assistant du site : répond aux visiteurs avec Claude. Logique et limites dans netlify/lib/assistant-core.mjs.
import Anthropic from "@anthropic-ai/sdk";
import { getStore } from "@netlify/blobs";
import { alerter } from "../lib/assistant-alertes.mjs";
import { handleAssistant } from "../lib/assistant-core.mjs";
import { magasinBlobs } from "../lib/assistant-store.mjs";

// Adresse fixée ici : la clé de l'assistant ne part que chez Anthropic, jamais par un relais déduit de l'environnement.
const creerClient = (apiKey) => new Anthropic({ apiKey, authToken: null, baseURL: "https://api.anthropic.com", timeout: 25000, maxRetries: 0 }); // pas de nouvel essai automatique : il serait facturé deux fois

export default (request, context) =>
  handleAssistant(request, {
    env: process.env,
    deploy: context?.deploy,
    geo: context?.geo,
    ip: context?.ip,
    magasin: magasinBlobs(getStore, context?.deploy),
    creerClient,
    // L'alerte part pendant que Claude répond ; waitUntil la laisse finir si elle est plus lente.
    prevenir: (magasin, maintenant) => { const envoi = alerter(magasin, { maintenant }); context?.waitUntil?.(envoi); },
  });

export const config = {
  path: "/api/assistant",
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

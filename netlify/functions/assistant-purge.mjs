// Une fois par jour : efface les conversations de plus de 3 mois et les compteurs de plus de 2 jours.
import { getStore } from "@netlify/blobs";
import { purger } from "../lib/assistant-core.mjs";
import { magasinBlobs } from "../lib/assistant-store.mjs";

export default async (_request, context) => {
  const effaces = await purger(magasinBlobs(getStore, context?.deploy));
  console.log(`assistant-purge: ${effaces} conversation(s) effacée(s)`);
};

export const config = { schedule: "@daily" };

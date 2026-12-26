// Page privée « Messages ». Logique dans netlify/lib/assistant-admin-core.mjs.
import { getStore } from "@netlify/blobs";
import { handleAdmin } from "../lib/assistant-admin-core.mjs";
import { magasinBlobs } from "../lib/assistant-store.mjs";

export default (request, context) =>
  handleAdmin(request, {
    env: process.env,
    deploy: context?.deploy,
    ip: context?.ip,
    magasin: magasinBlobs(getStore, context?.deploy),
  });

export const config = {
  path: "/api/assistant-admin",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

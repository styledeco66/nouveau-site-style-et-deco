// Alertes de la page privée « Messages » : prévient le téléphone de l'entreprise quand un visiteur commence une conversation.
// L'alerte part vide : ni le message du visiteur ni son projet ne passent par Apple, Google ou Mozilla.
// Le texte affiché est fixe (voir sitesite-template/messages/sw.js).
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";

// Services d'envoi des navigateurs. Toute autre adresse est refusée : le serveur n'écrit jamais ailleurs.
const SERVICES = /^(?:(?:[a-z0-9-]+\.)*push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com)$/;
export const APPAREILS_MAX = 5;
const CONTACT = "https://www.styleetdeco.fr"; // demandé par les services d'envoi pour savoir qui écrit
const DUREE = 12 * 3600;

export const adresseValable = (adresse) => {
  if (typeof adresse !== "string" || adresse.length > 1500) return false;
  try {
    const url = new URL(adresse);
    return url.protocol === "https:" && !url.port && !url.username && SERVICES.test(url.hostname);
  } catch { return false; }
};

const cleDe = (adresse) => `alertes/${createHash("sha256").update(adresse).digest("hex").slice(0, 32)}`;

// La paire de clés est créée toute seule au premier usage, puis gardée avec les réglages de l'assistant.
const paire = async (magasin) => {
  if (!(await magasin.lire("reglages/alertes"))) {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    await magasin.ecrire("reglages/alertes", { jwk: privateKey.export({ format: "jwk" }) }, { siAbsent: true });
  }
  return (await magasin.lire("reglages/alertes")).donnees.jwk;
};
const publique = (jwk) => Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url");

export const clePublique = async (magasin) => publique(await paire(magasin));

const autorisation = (jwk, adresse, maintenant) => {
  const coder = (objet) => Buffer.from(JSON.stringify(objet)).toString("base64url");
  const corps = `${coder({ typ: "JWT", alg: "ES256" })}.${coder({ aud: new URL(adresse).origin, exp: Math.floor(maintenant.getTime() / 1000) + DUREE, sub: CONTACT })}`;
  const signature = sign("sha256", Buffer.from(corps), { key: createPrivateKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" });
  return `vapid t=${corps}.${signature.toString("base64url")}, k=${publique(jwk)}`;
};

const envoyer = async (magasin, adresse, { envoi, maintenant }) => {
  try {
    const reponse = await envoi(adresse, {
      method: "POST",
      headers: { Authorization: autorisation(await paire(magasin), adresse, maintenant), TTL: "3600", Urgency: "high" },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    // L'appareil a retiré l'autorisation, ou l'icône a été effacée : on l'oublie.
    if (reponse.status === 404 || reponse.status === 410) await magasin.effacer(cleDe(adresse));
    else if (!reponse.ok) console.warn("alerte: refusée", new URL(adresse).hostname, reponse.status);
    return reponse.ok;
  } catch (erreur) {
    console.warn("alerte: non partie", erreur?.name ?? "");
    return false;
  }
};

const appareils = async (magasin) =>
  (await Promise.all((await magasin.lister("alertes/")).map((cle) => magasin.lire(cle)))).filter(Boolean).map((f) => f.donnees);

export const inscrire = async (magasin, adresse, { essai = false, envoi = fetch, maintenant = new Date() } = {}) => {
  await magasin.ecrire(cleDe(adresse), { adresse, depuis: maintenant.toISOString() });
  const enTrop = (await appareils(magasin)).sort((a, b) => b.depuis.localeCompare(a.depuis)).slice(APPAREILS_MAX);
  await Promise.all(enTrop.map((a) => magasin.effacer(cleDe(a.adresse))));
  return essai ? envoyer(magasin, adresse, { envoi, maintenant }) : true;
};

export const desinscrire = (magasin, adresse) => magasin.effacer(cleDe(adresse));

// Ne fait jamais échouer la réponse au visiteur.
export const alerter = async (magasin, { envoi = fetch, maintenant = new Date() } = {}) => {
  try {
    await Promise.all((await appareils(magasin)).map((a) => envoyer(magasin, a.adresse, { envoi, maintenant })));
  } catch (erreur) {
    console.warn("alerte: non partie", erreur?.name ?? "");
  }
};

// Rangement des conversations et des compteurs. En ligne : Netlify Blobs. Dans les tests : en mémoire.
// Les essais sur un aperçu sont rangés à part, pour ne jamais se mélanger aux messages des vrais visiteurs.
export const magasinBlobs = (getStore, deploy) => {
  const store = getStore({ name: deploy?.context === "production" ? "assistant" : "assistant-apercu", consistency: "strong" });
  return {
    async lire(cle) {
      const trouve = await store.getWithMetadata(cle, { type: "json" });
      return trouve ? { donnees: trouve.data, version: trouve.etag } : null;
    },
    async ecrire(cle, donnees, { siVersion, siAbsent } = {}) {
      const options = siVersion ? { onlyIfMatch: siVersion } : siAbsent ? { onlyIfNew: true } : undefined;
      const resultat = await store.setJSON(cle, donnees, options);
      return resultat?.modified !== false;
    },
    async effacer(cle) { await store.delete(cle); },
    async lister(prefixe) { return (await store.list({ prefix: prefixe })).blobs.map((b) => b.key); },
  };
};

export const magasinMemoire = () => {
  const fiches = new Map();
  let version = 0;
  return {
    fiches,
    async lire(cle) {
      const trouve = fiches.get(cle);
      return trouve ? { donnees: JSON.parse(trouve.texte), version: trouve.version } : null;
    },
    async ecrire(cle, donnees, { siVersion, siAbsent } = {}) {
      const actuel = fiches.get(cle);
      if (siAbsent && actuel) return false;
      if (siVersion && actuel?.version !== siVersion) return false;
      fiches.set(cle, { texte: JSON.stringify(donnees), version: String(++version) });
      return true;
    },
    async effacer(cle) { fiches.delete(cle); },
    async lister(prefixe) { return [...fiches.keys()].filter((k) => k.startsWith(prefixe)).sort(); },
  };
};

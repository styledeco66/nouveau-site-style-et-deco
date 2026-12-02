// Restriction géographique des ENVOIS de formulaires (jamais de la consultation du site, ni des robots d'indexation, qui ne soumettent rien).
// Le pays vient de Netlify (context.geo, géolocalisation de l'adresse IP côté serveur), jamais du téléphone ni du texte saisi.
// Modes (variable LEAD_GEO_MODE) : off (défaut : aucun effet) | observe (journalise sans bloquer) | enforce (bloque les pays non autorisés).
// Pays autorisés (variable LEAD_GEO_ALLOWED, défaut FR,ES). Pays inconnu (géolocalisation indisponible) : TOUJOURS autorisé.

export const GEO_DEFAULT_ALLOWED = ["FR", "ES"];

export const geoMode = (env) => {
  const value = String((env && env.LEAD_GEO_MODE) || "").trim().toLowerCase();
  return value === "observe" || value === "enforce" ? value : "off";
};

export const geoAllowed = (env) => {
  const list = String((env && env.LEAD_GEO_ALLOWED) || "")
    .split(",")
    .map((code) => code.trim().toUpperCase())
    .filter((code) => /^[A-Z]{2}$/.test(code));
  return list.length ? list : GEO_DEFAULT_ALLOWED;
};

export const countryOf = (geo) => {
  const code = geo && geo.country && typeof geo.country.code === "string" ? geo.country.code.trim().toUpperCase() : "";
  return /^[A-Z]{2}$/.test(code) ? code : "";
};

// Renvoie { mode, country, allowed: boolean, block: boolean }. Un blocage n'a lieu qu'en mode enforce, pays connu et non autorisé.
export const evaluateGeo = (env, geo) => {
  const mode = geoMode(env);
  const country = countryOf(geo);
  const allowed = !country || geoAllowed(env).includes(country);
  return { mode, country, allowed, block: mode === "enforce" && !allowed };
};

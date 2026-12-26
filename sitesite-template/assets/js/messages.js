// Page privée « Messages ». Tout ce que les visiteurs ont écrit est affiché comme du texte, jamais comme du code.
(() => {
  const $ = (id) => document.getElementById(id);
  const STATUTS = { nouveau: "Nouvelle", vu: "Vue", "a-traiter": "À traiter" };
  const CLICS = { appel: "a touché « Appeler »", rappel: "a ouvert « Être rappelé »", devis: "est allé vers « Devis »", preremplir: "a fait remplir sa demande de devis" };
  const PROJET = { travaux: "Travaux", lieu: "Pièces ou zone", commune: "Commune", surface: "Surface", etat: "État", finition: "Finition ou couleur", echeance: "Échéance", a_preciser: "À préciser" };
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const APPAREILS = { telephone: "téléphone", tablette: "tablette", ordinateur: "ordinateur" };
  let donnees = null;
  let filtre = "tous";
  let ouverte = null;

  const el = (balise, classe, texte) => {
    const e = document.createElement(balise);
    if (classe) e.className = classe;
    if (texte !== undefined) e.textContent = texte;
    return e;
  };

  const alerte = (texte) => { $("alerte").textContent = texte || ""; $("alerte").hidden = !texte; };
  const montrer = (bloc) => {
    ["connexion", "liste", "detail"].forEach((id) => { $(id).hidden = id !== bloc; });
    $("sortir").hidden = bloc === "connexion" || Boolean(donnees?.essai);
  };

  const api = async (corps) => {
    const reponse = await fetch("/api/assistant-admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
    const resultat = await reponse.json().catch(() => ({}));
    if (reponse.ok) return resultat;
    const erreur = new Error(resultat.erreur || "panne");
    erreur.code = resultat.erreur;
    throw erreur;
  };

  const expliquer = (erreur) => {
    if (erreur.code === "connexion") { montrer("connexion"); return; }
    alerte({
      "mot-de-passe": "Mot de passe incorrect.",
      "trop-d-essais": "Trop d'essais. Réessayez dans une heure.",
      "mot-de-passe-absent": "Aucun mot de passe assez solide n'est installé. Dans Netlify, ASSISTANT_MOT_DE_PASSE doit faire 16 caractères au moins, sans le nom de l'entreprise, le vôtre ni la ville. Celui que propose votre iPhone convient. Puis redéployez.",
      exemple: "Sur cet exemple, les boutons ne changent rien.",
    }[erreur.code] || "La page n'arrive pas à joindre le serveur. Réessayez.");
  };

  const dessiner = () => {
    const boite = $("conversations");
    boite.textContent = "";
    const visibles = donnees.conversations.filter((c) => filtre === "tous" || c.statut === filtre);
    if (!visibles.length) boite.append(el("p", "carte", "Aucune conversation ici."));
    visibles.forEach((c) => {
      const carte = el("button", "carte conv");
      carte.type = "button";
      const haut = el("span", "conv__haut");
      haut.append(el("span", "", `${date.format(new Date(c.debut))} · ${APPAREILS[c.appareil] || c.appareil}`), el("span", "", c.page));
      const puces = el("span", "puces");
      puces.append(el("span", `puce puce--${c.statut}`, STATUTS[c.statut] || c.statut), el("span", "puce", `${c.questions} message${c.questions > 1 ? "s" : ""}`));
      if (c.devisPret) puces.append(el("span", "puce puce--clic", "projet prêt"));
      c.clics.forEach((clic) => puces.append(el("span", "puce puce--clic", CLICS[clic] || clic)));
      carte.append(haut, el("span", "conv__q", c.question));
      if (c.travaux) carte.append(el("span", "conv__projet", c.travaux));
      carte.append(puces);
      carte.addEventListener("click", () => lire(c.id));
      boite.append(carte);
    });
  };

  const charger = async () => {
    alerte("");
    try {
      donnees = await api({ action: "liste" });
    } catch (erreur) { expliquer(erreur); return; }
    $("essai").hidden = !donnees.essai;
    $("actif").textContent = donnees.actif ? "Activé" : "Coupé";
    $("reponses").textContent = String(donnees.reponses);
    $("depense").textContent = `${donnees.depense.toFixed(2).replace(".", ",")} $`;
    $("interrupteur").textContent = donnees.actif ? "Couper l'assistant" : "Remettre l'assistant";
    montrer("liste");
    dessiner();
  };

  const lire = async (id) => {
    alerte("");
    try {
      const { conversation } = await api({ action: "lire", id });
      ouverte = conversation;
    } catch (erreur) { expliquer(erreur); return; }
    const clics = ouverte.clics.map((c) => CLICS[c] || c).join(", ");
    $("infos").textContent = `${date.format(new Date(ouverte.debut))} · ${APPAREILS[ouverte.appareil] || ouverte.appareil} · page ${ouverte.page}${clics ? ` · Ensuite : ${clics}` : ""}`;
    const projet = $("projet");
    const lignes = Object.entries(PROJET).filter(([champ]) => ouverte.projet?.[champ]);
    projet.textContent = "";
    projet.hidden = !lignes.length;
    if (lignes.length) projet.append(el("b", "", "Projet compris par l'assistant"), ...lignes.map(([champ, nom]) => el("p", "", `${nom} : ${ouverte.projet[champ]}`)));
    const fil = $("fil");
    fil.textContent = "";
    ouverte.messages.forEach((m) => {
      const bulle = el("p", `msg msg--${m.r}`, m.t);
      bulle.append(el("small", "", `${m.r === "v" ? "Visiteur" : "Assistant"} · ${date.format(new Date(m.h))}${m.echec ? " · resté sans réponse (panne)" : ""}`));
      fil.append(bulle);
    });
    montrer("detail");
    window.scrollTo(0, 0);
  };

  $("connexion").addEventListener("submit", async (event) => {
    event.preventDefault();
    alerte("");
    try {
      await api({ action: "connexion", motDePasse: $("mdp").value });
      $("mdp").value = "";
      await charger();
    } catch (erreur) { expliquer(erreur); }
  });
  $("sortir").addEventListener("click", async () => {
    await api({ action: "deconnexion" }).catch(() => {});
    donnees = null;
    $("conversations").textContent = "";
    $("fil").textContent = "";
    montrer("connexion");
  });
  $("retour").addEventListener("click", charger);
  $("interrupteur").addEventListener("click", async () => {
    try { await api({ action: "interrupteur", actif: !donnees.actif }); await charger(); } catch (erreur) { expliquer(erreur); }
  });
  document.querySelectorAll("[data-filtre]").forEach((bouton) => bouton.addEventListener("click", () => {
    filtre = bouton.dataset.filtre;
    document.querySelectorAll("[data-filtre]").forEach((b) => b.setAttribute("aria-pressed", String(b === bouton)));
    dessiner();
  }));
  document.querySelectorAll("[data-statut]").forEach((bouton) => bouton.addEventListener("click", async () => {
    try { await api({ action: "statut", id: ouverte.id, statut: bouton.dataset.statut }); await charger(); } catch (erreur) { expliquer(erreur); }
  }));
  $("effacer").addEventListener("click", async () => {
    if (!window.confirm("Effacer définitivement cette conversation ?")) return;
    try { await api({ action: "effacer", id: ouverte.id }); await charger(); } catch (erreur) { expliquer(erreur); }
  });

  charger();
})();

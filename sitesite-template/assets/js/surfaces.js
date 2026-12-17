// Calcul local. Le récapitulatif est copié uniquement à la demande du visiteur.
(() => {
  "use strict";
  const nombre = (s) => /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(s.trim())
    ? Number(s.trim().replace(",", ".")) : NaN;

  // À dimensions décimales égales, une multiplication flottante peut laisser un résidu.
  const restePeignable = (brut, retrait) =>
    retrait >= 0 && brut - retrait > Number.EPSILON * 8 * brut;

  function mesurer({ longueur, largeur, hauteur, ouvertures, murs, plafond }) {
    if (!murs && !plafond) return { champ: "murs", erreur: "Cochez les murs, le plafond ou les deux." };
    const l = nombre(longueur), p = nombre(largeur), h = nombre(hauteur);
    const vide = ouvertures.trim() ? nombre(ouvertures) : 0;
    for (const [nom, valeur] of [["longueur", l], ["largeur", p], ["hauteur", h]]) {
      if (nom === "hauteur" && !murs) continue;
      if (!(valeur > 0 && valeur <= 100)) {
        return { champ: nom, erreur: "Indiquez une " + nom + " supérieure à 0 et au plus égale à 100 m." };
      }
    }
    const brut = murs ? 2 * (l + p) * h : 0;
    if (murs && !restePeignable(brut, vide)) {
      return { champ: "ouvertures", erreur: "La surface des ouvertures doit être positive ou nulle et inférieure à celle des murs." };
    }
    const parois = murs ? brut - vide : 0;
    const haut = plafond ? l * p : 0;
    return { murs: parois, plafond: haut, total: parois + haut };
  }

  // Un pan est une surface verticale. Sa largeur ne donne aucune information sur le sol.
  function panSeul(p) {
    const l = nombre(p.panLargeur), h = nombre(p.panHauteur);
    const brut = !p.panVide.trim(), retrait = brut ? 0 : nombre(p.panVide);
    if (!(l > 0 && l <= 100)) return { champ: "panLargeur", erreur: "Vérifiez la largeur du mur (de plus de 0 à 100 m)." };
    if (!(h > 0 && h <= 100)) return { champ: "panHauteur", erreur: "Vérifiez la hauteur du mur (de plus de 0 à 100 m)." };
    if (!restePeignable(l * h, retrait)) return { champ: "panVide", erreur: "Vérifiez les ouvertures. Elles doivent couvrir moins que le mur." };
    const net = l * h - retrait;
    return { murs: net, total: net, plafond: 0, brut, solM2: null };
  }

  // Une aire de sol seule ne détermine ni le périmètre ni la hauteur des murs.
  function projet(piece) {
    if (piece.pan) return panSeul(piece);
    const { murs, plafond, solSeul, sol, ouvertures } = piece;
    if (!murs && !plafond) return { champ: "murs", erreur: "Cochez les murs, le plafond ou les deux." };
    if (solSeul) {
      const solM2 = nombre(sol);
      if (!(solM2 > 0 && solM2 <= 10000)) return { champ: "sol", erreur: "Indiquez une surface au sol supérieure à 0 et au plus égale à 10 000 m²." };
      return { solM2, plafond: plafond ? solM2 : 0, murs: murs ? null : 0,
        total: murs ? null : solM2, brut: false };
    }
    const result = mesurer(piece);
    if (result.erreur) return result;
    return { ...result, solM2: nombre(piece.longueur) * nombre(piece.largeur),
      brut: murs && !ouvertures.trim() };
  }

  function bilan(pieces) {
    const valeurs = pieces.map(projet);
    if (valeurs.some(p => p.erreur)) return { valeurs, erreur: true };
    const somme = cle => valeurs.reduce((a, p) => a + p[cle], 0);
    const incomplet = valeurs.some(p => p.murs === null);
    return { valeurs, incomplet, brut: valeurs.some(p => p.brut),
      total: incomplet ? null : somme("total"), murs: incomplet ? null : somme("murs"),
      plafond: somme("plafond"), solM2: valeurs.every(p => p.solM2 === null) ? null : somme("solM2") };
  }


  // Aucun stockage, aucune pièce tronquée. Les gros projets passent en synthèse,
  // avec au moins 1 200 caractères laissés au visiteur sur les 3 000 du formulaire.
  function pourDevis(lignes, synthese) {
    const texte = lignes.join("\n\n") + "\n\n" + synthese;
    if (texte.length <= 1800) return { texte, compact: false };
    return { texte: "Synthèse de " + lignes.length + " relevés (détail par pièce à préciser).\n" + synthese, compact: true };
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { mesurer, projet, bilan, pourDevis };
  if (typeof document === "undefined") return;
  const outil = document.querySelector("#metre");
  if (!outil) return;
  const el = (sel) => outil.querySelector(sel);
  const liste = el("[data-pieces]");
  const recap = el("[data-recap]");
  const copier = el("[data-copier]");
  const format = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
  const surface = (n) => (n > 0 && n < 0.005 ? "< 0,01" : format.format(n)) + " m²";
  const mesureFr = (valeur) => valeur.replace(".", ",").replace(/^,/, "0,");
  const detail = (s) => [
    s.murs === null ? "Murs à mesurer" : s.murs > 0 ? "Murs " + surface(s.murs) +
      (s.brut ? " (ouvertures à vérifier)" : "") : "",
    s.plafond > 0 ? "Plafond " + surface(s.plafond) : ""
  ].filter(Boolean).join(" · ");
  const titre = (i) => "Pièce " + (i + 1);
  const champ = (piece, nom) => piece.querySelector('[data-mesure="' + nom + '"]');
  const exemple = el("[data-exemple]");

  function lire(piece) {
    const p = {};
    for (const input of piece.querySelectorAll("[data-mesure]")) {
      p[input.dataset.mesure] = input.type === "checkbox" ? input.checked : input.value.trim();
    }
    if (p.pan) Object.assign(p, { murs: true, plafond: false, solSeul: false });
    return p;
  }

  function actualiser() {
    const pieces = Array.from(liste.children);
    const saisies = pieces.map(lire);
    const res = bilan(saisies);
    const lignes = [];
    let pristine = false;
    pieces.forEach((piece, i) => {
      const p = saisies[i], s = res.valeurs[i];
      piece.querySelector("[data-pan]").hidden = !p.pan;
      piece.querySelector("[data-piece]").hidden = p.pan;
      const vide = p.pan ? !p.panLargeur && !p.panHauteur && !p.panVide : p.solSeul ? !p.sol : !p.longueur && !p.largeur && !p.hauteur && !p.ouvertures;
      const attente = vide && (p.murs || p.plafond);
      pristine ||= attente;
      piece.querySelector("[data-sol]").hidden = !p.solSeul;
      piece.querySelector("[data-dimensions]").hidden = p.solSeul;
      piece.querySelector("[data-aide]").hidden = !p.murs || p.solSeul;
      piece.querySelector("[data-support]").hidden = !p.murs;
      champ(piece, "hauteur").disabled = champ(piece, "ouvertures").disabled = !p.murs;
      const nom = p.pan ? "Mur " + (i + 1) : titre(i);
      piece.querySelector("legend").textContent = nom;
      const retrait = piece.querySelector("button");
      retrait.hidden = pieces.length === 1;
      retrait.setAttribute("aria-label", "Retirer " + nom.toLowerCase());
      const info = piece.querySelector("[data-info]");
      info.id = "etat-mesure-" + (i + 1);
      for (const input of piece.querySelectorAll("input")) input.setAttribute("aria-describedby", info.id);
      const fautif = s.erreur && champ(piece, s.champ);
      const signaler = fautif && !attente && (fautif.type === "checkbox" ||
        fautif.value.trim() || fautif.dataset.visite);
      for (const input of piece.querySelectorAll("[aria-invalid]")) input.removeAttribute("aria-invalid");
      if (signaler) fautif.setAttribute("aria-invalid", "true");
      const message = attente || (s.erreur && !signaler) ? "" : s.erreur || (p.pan ?
        surface(s.murs) + (s.brut ? " avant déduction des ouvertures" : " à peindre sur ce mur") : detail(s) +
        (p.pan || s.total === null ? "" : " · " + surface(s.total) + (s.brut ? " avant déduction" : " au total")));
      if (info.textContent !== message) info.textContent = message;
      info.classList.toggle("mesure-erreur", !!signaler);
      if (s.erreur) return;
      if (p.pan) {
        lignes.push(nom + " (" + mesureFr(p.panLargeur) + " × " + mesureFr(p.panHauteur) + " m, ouvertures " +
          (s.brut ? "à mesurer" : mesureFr(p.panVide) + " m²") + ") · " + surface(s.murs) +
          (s.brut ? " avant déduction" : " à peindre") + (p.defauts ? "\nIrrégularités visibles." : ""));
        return;
      }
      const dimensions = p.solSeul ? "sol seul connu" : mesureFr(p.longueur) + " × " + mesureFr(p.largeur) + " m" +
        (p.murs ? ", hauteur " + mesureFr(p.hauteur) + " m, ouvertures " + (s.brut ? "à mesurer" : mesureFr(p.ouvertures) + " m²") : "");
      const travaux = [p.murs && "murs", p.plafond && "plafond"].filter(Boolean).join(" et ");
      lignes.push(nom + " (" + dimensions + ") · " + surface(s.solM2) + " au sol\nÀ peindre : " + travaux + "\n" +
        detail(s) + (p.defauts && p.murs ? "\nIrrégularités visibles sur les murs." : ""));
    });
    const p = saisies[0];
    exemple.hidden = pieces.length !== 1 || p.pan || p.solSeul || !p.murs || !p.plafond ||
      !!(p.longueur || p.largeur || p.hauteur || p.ouvertures || p.defauts);
    const suite = [];
    const avecMur = saisies.some(s => s.pan);
    const solConnu = avecMur ? "Sol des pièces seules" : "Surface au sol du projet";
    if (!res.erreur) {
      if (avecMur && res.incomplet) suite.push("Le sol affiché exclut les murs isolés.");
      if (res.incomplet) suite.push("Pour les murs à mesurer, relevez le périmètre, la hauteur et les ouvertures.");
      if (res.brut) suite.push("Les ouvertures non renseignées restent comprises dans les murs.");
      if (saisies.some(p => p.solSeul && p.plafond)) suite.push("Le plafond est supposé plat et de même surface que le sol.");
      if (saisies.some(p => p.defauts && p.murs)) suite.push("Faites distinguer les reprises locales du ratissage complet sur le devis.");
    }
    el("[data-titre]").textContent = res.incomplet ? solConnu : "Surface à peindre";
    el("[data-total]").textContent = res.erreur ? "À compléter" : surface(res.incomplet ? res.solM2 : res.total);
    el("[data-detail]").textContent = res.erreur ? (!exemple.hidden ? "Ajoutez vos mesures ou essayez un exemple." :
      pristine ? "Renseignez les mesures manquantes ou retirez la ligne vide." : "Vérifiez les mesures indiquées.") :
      (res.incomplet ? "Surface à peindre encore inconnue. " : "") + detail(res);
    el("[data-suite]").textContent = suite.join(" ");
    el("[data-suite]").hidden = !suite.length;
    const sortie = res.erreur ? {texte:"", compact:false} : pourDevis(lignes,
      (res.incomplet ? "Surface à peindre encore inconnue. " + solConnu + " " + surface(res.solM2) :
        "Surface à peindre estimée " + surface(res.total)) + "\n" + detail(res) +
      (suite.length ? "\n" + suite.join(" ") : "") + "\nSurfaces à confirmer sur place, hors boiseries.");
    recap.value = sortie.texte;
    el("[data-compact]").hidden = !sortie.compact;
    copier.textContent = sortie.compact ? "Copier la synthèse" : "Copier mes mesures";
    copier.disabled = !!res.erreur;
    el("[data-statut]").textContent = "";
    recap.hidden = true;
  }

  function ajouter(focus) {
    liste.append(el("template").content.cloneNode(true));
    const piece = liste.lastElementChild;
    piece.querySelector("button").addEventListener("click", () => {
      const voisin = piece.previousElementSibling || piece.nextElementSibling;
      piece.remove();
      actualiser();
      voisin.querySelector("input").focus();
    });
    actualiser();
    if (focus) champ(piece, "pan").focus();
  }

  exemple.addEventListener("click", () => {
    const piece = liste.firstElementChild;
    for (const [k,v] of Object.entries({longueur: "4", largeur: "3", hauteur: "2,5", ouvertures: "3"})) {
      champ(piece, k).value = v;
    }
    actualiser();
    champ(piece, "longueur").focus();
  });
  liste.addEventListener("input", actualiser);
  liste.addEventListener("focusout", ({target}) => {
    if (target.type === "text") {
      target.dataset.visite = "1";
      actualiser();
    }
  });
  liste.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.target.type !== "text" || event.isComposing) return;
    event.preventDefault();
    const champs = Array.from(liste.querySelectorAll('input[type="text"]:enabled'))
      .filter(c => !c.closest("[hidden]"));
    const suivant = champs[champs.indexOf(event.target) + 1];
    const premier = champs.find(c => c.getAttribute("aria-invalid") || (!c.value.trim() && !c.placeholder));
    const cible = event.target.hasAttribute("aria-invalid") ? event.target :
      suivant || premier || (copier.disabled ? el("[data-ajouter]") : copier);
    cible.dataset.visite = "1";
    actualiser();
    cible.focus();
  });
  el("[data-ajouter]").addEventListener("click", () => ajouter(true));
  copier.addEventListener("click", async () => {
    const texte = recap.value;
    try {
      await navigator.clipboard.writeText(texte);
      if (recap.value === texte) el("[data-statut]").textContent = "Mesures copiées. Collez-les dans votre demande.";
    } catch {
      if (recap.value !== texte) return;
      recap.hidden = false;
      recap.focus();
      recap.select();
      el("[data-statut]").textContent = "Copiez le texte sélectionné ci-dessous.";
    }
  });
  ajouter(false);
  outil.hidden = false;
})();

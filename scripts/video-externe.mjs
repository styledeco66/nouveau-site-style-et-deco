// Contrôle hors ligne du seul répertoire publiable, sans lire les médias privés.
import { closeSync, lstatSync, openSync, readFileSync, readSync, readdirSync } from "node:fs";
import path from "node:path";

const extension = /\.(?:mp4|mov|m4v|webm|mkv|avi|mpe?g|ogv|wmv|flv|m3u8|m4s|3gp|mts|m2ts|ts|vob|mpd)$/i;
const route = "realisations/peinture-appartement-saint-cyprien/index.html";
const youtube = /^https:\/\/(?:www\.)?youtube\.com\/(?:shorts\/|watch\?v=)([a-zA-Z0-9_-]{11})$/;

export function verifierCarte(html, publication) {
  if (/paroles explicites|lecture locale|<iframe\b|<video\b|VideoObject/i.test(html)) {
    throw Error("Présentation vidéo à corriger.");
  }
  // L'absence de carte n'est admise que pour le reportage explicitement photographique.
  if (/<main\b[^>]* data-reportage="photos"/.test(html)) {
    if (/video-appartement|video-chantier|video-lissage|data-attente-youtube|(?:youtube\.com\/(?:shorts|watch|embed)|youtu\.be\/)|\bvid[ée]os?\b/i.test(html) ||
        !html.includes('href="#recit"') || !html.includes('id="recit"')) {
      throw Error("Le reportage photo doit conduire au récit, sans annonce vidéo ni lien de lecture.");
    }
    return;
  }
  const section = html.match(/<section\b[^>]*id="video-appartement"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  if (!section || !section.includes("video-lissage-720.webp") || !section.includes("video-chantier__lecture")) {
    throw Error("Miniature ou carte du film manquante.");
  }
  if (section.includes("data-attente-youtube")) {
    if (publication) throw Error("Publication bloquée tant que la vidéo YouTube du chantier n’est pas vérifiée.");
    if (/<a\b|\bhref=/.test(section) || !section.includes('aria-disabled="true"')) throw Error("La prévisualisation doit être inactive.");
    return;
  }
  const link = section.match(/<a class="video-chantier" href="([^"]+)" target="_blank" rel="noopener noreferrer">/);
  const id = link && youtube.exec(link[1])?.[1];
  if (!id || id === "CVSarQ_q3Vw" || (section.match(/<a\b/g) || []).length !== 1 ||
      /aria-disabled|Aperçu local|data-attente-youtube/.test(html) || !section.includes("nouvel onglet")) {
    throw Error("La carte exige un unique lien direct vers la vidéo YouTube de l’appartement.");
  }
}

function signatureVideo(fichier) {
  const fd = openSync(fichier, "r");
  const b = Buffer.alloc(16);
  try { readSync(fd, b, 0, b.length, 0); } finally { closeSync(fd); }
  const format = b.toString("latin1", 4, 8);
  const marque = b.toString("latin1", 8, 12);
  return (format === "ftyp" && !["avif", "avis", "heic", "mif1"].includes(marque)) ||
    b.readUInt32BE(0) === 0x1a45dfa3 || marque === "AVI " || format === "moov" || format === "mdat";
}

export function verifierSite(root, publication) {
  for (const nom of readdirSync(root, {recursive: true})) {
    const fichier = path.join(root, nom);
    const stat = lstatSync(fichier);
    if (stat.isSymbolicLink()) throw Error("Lien symbolique interdit dans le site publié.");
    if (!stat.isFile()) continue;
    if (extension.test(nom) || signatureVideo(fichier)) throw Error("Fichier vidéo interdit dans le site.");
    if (/\.(?:html|xml|css|js|json)$/i.test(nom) || nom === "_redirects") {
      const t = readFileSync(fichier, "utf8");
      if (/(?:127\.0\.0\.1|localhost|\[::1\])(?=[:/])|data:video\/|<video\b|\.(mp4|mov|m4v|webm|m3u8)\b/i.test(t)) {
        throw Error("Vidéo hébergée ou adresse locale interdite dans " + nom);
      }
    }
  }
  verifierCarte(readFileSync(path.join(root, route), "utf8"), publication);
}

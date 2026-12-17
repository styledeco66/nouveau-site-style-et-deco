// Devis envoyé avec des photos écartées. Ne mémoriser que les deux nombres, une fois.
(() => {
  const KEY = "styledeco-photos-perdues";
  if (!window.location || window.location.pathname !== "/merci.html") return;
  let stored = "";
  try {
    stored = window.sessionStorage.getItem(KEY) || "";
    window.sessionStorage.removeItem(KEY);
  } catch (error) { /* stockage désactivé */ }
  const fragment = /^#photos=([1-5]-[1-5])$/.exec(window.location.hash);
  if (fragment) {
    try { window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search); } catch (error) { /* historique protégé */ }
  }
  const pair = /^([1-5])-([1-5])$/.exec(fragment ? fragment[1] : stored);
  if (!pair || +pair[1] > +pair[2]) return;
  const lead = document.querySelector(".merci__lead");
  if (!lead) return;
  const notice = document.createElement("p");
  notice.className = "merci__lead";
  notice.setAttribute("role", "status");
  const count = +pair[1], total = +pair[2];
  const wording = count === 1 ? " photo sur " + total + " n’a pas pu être transmise." : " photos sur " + total + " n’ont pas pu être transmises.";
  notice.textContent = count + wording + " Nous pourrons faire le point avec vous lors du premier échange.";
  lead.after(notice);
})();

// Page de confirmation d'une demande de rappel : affiche le créneau validé par le serveur.
// Le code `?s=` (« 30 » ou une date d'ouverture AAAAMMJJ) sert UNIQUEMENT à l'affichage : il ne programme rien. Il est contrôlé
// (format, date non passée) ; en cas de doute, le texte de repli reste affiché. Sans JavaScript, le texte de repli est celui du HTML.
(() => {
  const hours = window.StyleDecoHours;
  if (!hours) return;
  const code = new URLSearchParams(window.location.search).get("s") || "";
  if (!/^(30|\d{8})$/.test(code)) return;
  const slot = hours.slotFromCode(code, new Date());
  if (!slot.within30 && !slot.openingDate) return;
  const sentence = hours.describe(slot).sentence;
  document.querySelectorAll('[data-slot="sentence"]').forEach((el) => {
    el.textContent = sentence;
  });
})();

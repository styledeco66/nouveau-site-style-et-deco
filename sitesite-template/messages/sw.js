// Alertes de la page privée « Messages ». Ce fichier ne garde aucune page en mémoire : il affiche l'alerte et ouvre la page.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil(self.registration.showNotification("Style & Déco", {
    body: "Un visiteur écrit à l'assistant du site. Touchez pour lire.",
    icon: "/assets/images/favicon-192.png",
    tag: "assistant",
    renotify: true,
    lang: "fr",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const ouverte = pages.find((p) => new URL(p.url).pathname.startsWith("/messages/"));
    if (ouverte) await ouverte.focus();
    else await self.clients.openWindow("/messages/");
  })());
});

// Service worker: recebe os lembretes por push e mostra a notificação
const TITULO_PADRAO = "Agenda do estúdio";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let dados = {};
  try { dados = e.data ? e.data.json() : {}; } catch (err) { dados = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(dados.title || TITULO_PADRAO, {
    body: dados.body || "",
    icon: "icon-192.png",
    badge: "icon-192.png"
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) =>
    janelas.length ? janelas[0].focus() : self.clients.openWindow("./")));
});

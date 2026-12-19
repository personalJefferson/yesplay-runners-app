// Service worker da YesPlay Runners: cache básico do app e
// notificações push na tela do celular (como WhatsApp), mesmo com o
// app fechado. O aviso só chega para quem ativou as notificações
// neste aparelho, e o conteúdo vem cifrado do servidor.
const CACHE = "yesplay-v2";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(["/", "/logo-yesplay.svg", "/manifest.webmanifest"])),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }
  const title = payload.title || "YesPlay Runners";
  const options = {
    body: payload.body || "Você tem um aviso novo no app.",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: payload.tag || "yesplay-aviso",
    renotify: true,
    vibrate: [120, 60, 120],
    data: {
      url: payload.url || "/",
      view: payload.view || "",
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  const view = (event.notification.data && event.notification.data.view) || "";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin) {
            // App já aberto: foca a janela e pede para abrir a tela certa.
            client.postMessage({ type: "yesplay-open-view", view, url: targetUrl });
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});

// Se o navegador trocar a assinatura (ex.: rotação do serviço de
// push), tenta reassinar com a mesma chave para o aviso não parar.
// A sincronização com o servidor acontece na próxima abertura do app.
self.addEventListener("pushsubscriptionchange", (event) => {
  const applicationServerKey =
    event.oldSubscription && event.oldSubscription.options
      ? event.oldSubscription.options.applicationServerKey
      : null;
  if (!applicationServerKey) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey })
      .catch(() => undefined),
  );
});

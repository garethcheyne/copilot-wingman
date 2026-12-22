/* Wingman service worker — push notifications + offline shell */

// v3: only immutable static files are cached. v2 also stored every page and
// every in-app (RSC) navigation, signed-in admin pages included, and served
// them cache-first, so they went stale after a deploy. Bumping the name makes
// the activate step below delete that cache.
const CACHE_VERSION = "wingman-v3";
const MAX_STATIC_ENTRIES = 200;
// The offline fallback: the app shell and its icons. Not /chat or any other
// signed-in page.
const SHELL_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/img/icon-192.png",
  "/img/icon-512.png",
  "/img/apple-touch-icon.png",
  "/img/favicon.ico",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Content-hashed build output, fonts and icons: safe to serve from cache. */
function isImmutableAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/img/") ||
    url.pathname === "/wingman-ai.png"
  );
}

/** Keep the cache from growing without bound across releases. */
async function trimCache(cache) {
  const keys = await cache.keys();
  const excess = keys.length - MAX_STATIC_ENTRIES;
  for (let i = 0; i < excess; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never intercept the API, auth or streaming endpoints.
  if (url.pathname.startsWith("/api/")) return;
  // In-app navigations fetch React Server Component payloads; they carry
  // signed-in content and change with every deploy, so leave them alone.
  if (req.headers.get("RSC") || url.searchParams.has("_rsc")) return;

  // Pages: always from the network, so a sign-out or a deploy takes effect
  // at once. Offline, show the cached app shell instead of the browser error.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() =>
        caches.match("/").then((r) => r || Response.error()),
      ),
    );
    return;
  }

  if (!isImmutableAsset(url)) return;

  // Static files: cache-first.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          event.waitUntil(
            caches
              .open(CACHE_VERSION)
              .then((c) => c.put(req, copy).then(() => trimCache(c))),
          );
        }
        return res;
      });
    }),
  );
});

self.addEventListener("push", (event) => {
  let data = { title: "Wingman", body: "You have a new notification.", url: "/" };
  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text();
    }
  }
  const options = {
    body: data.body,
    icon: data.icon || "/img/icon-192.png",
    badge: data.badge || "/img/icon-192.png",
    vibrate: [80, 40, 80],
    tag: data.tag || "wingman",
    renotify: true,
    data: { url: data.url || "/" },
  };
  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((list) => {
        for (const client of list) {
          if ("focus" in client) {
            client.focus();
            if ("navigate" in client) client.navigate(target);
            return;
          }
        }
        if (self.clients.openWindow) return self.clients.openWindow(target);
      }),
  );
});

// Receive a posted message from a page (used for "notify when reply ready
// and the tab is in the background") and surface it as a local notification.
self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "wingman:notify") return;
  const { title, body, url } = event.data.payload || {};
  self.registration.showNotification(title || "Wingman", {
    body: body || "",
    icon: "/img/icon-192.png",
    badge: "/img/icon-192.png",
    tag: "wingman-local",
    data: { url: url || "/chat" },
  });
});

// Keeps the app, the last data and the map seen lately, so that it opens without a connection.
const VERSION = "v1";
const SHELL = `shell-${VERSION}`;
const DATA = `data-${VERSION}`;
const TILES = `tiles-${VERSION}`;
const PAGES = ["/", "/statistika/", "/cestarina/", "/o-podacima/"];
const LIMIT = { [SHELL]: 220, [DATA]: 120, [TILES]: 700 };
const SLOW_MS = 6000;

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL).then((c) => Promise.allSettled(PAGES.map((p) => c.add(p)))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (![SHELL, DATA, TILES].includes(name)) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

async function put(name, req, res) {
  const cache = await caches.open(name);
  await cache.put(req, res);
  if (Math.random() > 0.05) return;
  // The oldest go first.
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - LIMIT[name]))) await cache.delete(k);
}
const keep = (e, name, req, res) => {
  if (res.ok) e.waitUntil(put(name, req, res.clone()).catch(() => {}));
  return res;
};

async function cacheFirst(e, name) {
  const hit = await caches.match(e.request);
  return hit ?? keep(e, name, e.request, await fetch(e.request));
}

/** Fresh when the network answers; what was last seen when it fails or takes too long. */
async function networkFirst(e, name, key, ms) {
  const cached = () => caches.match(key, { ignoreSearch: true });
  const net = fetch(e.request).then((res) => keep(e, name, key, res));
  let timer;
  const slow = new Promise((ok) => (timer = setTimeout(async () => ok(await cached()), ms)));
  try {
    return (await Promise.race([net, slow])) ?? (await net);
  } catch (err) {
    const old = await cached();
    if (old) return old;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.hostname === "tiles.openfreemap.org") return e.respondWith(url.pathname.startsWith("/styles") || !/\d/.test(url.pathname) ? networkFirst(e, TILES, request.url, SLOW_MS) : cacheFirst(e, TILES));
  if (url.origin !== self.location.origin || url.pathname.startsWith("/push/")) return;
  if (request.mode === "navigate") return e.respondWith(networkFirst(e, SHELL, url.pathname, SLOW_MS));
  if (url.pathname.startsWith("/_next/static/")) return e.respondWith(cacheFirst(e, SHELL));
  if (url.pathname.startsWith("/data/")) return e.respondWith(networkFirst(e, DATA, url.pathname, SLOW_MS));
  e.respondWith(networkFirst(e, SHELL, url.pathname, SLOW_MS));
});

self.addEventListener("push", (e) => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title ?? "Promet", { body: d.body ?? "", tag: d.tag, icon: "/icon-192.png", badge: "/icon-192.png", data: { url: d.url ?? "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url ?? "/", self.location.origin).href;
  e.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      return open.navigate(url);
    })(),
  );
});

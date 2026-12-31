const CACHE_PREFIX = "madenflow-shell-";
const CACHE_VERSION = "9.22.0";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
const SHELL_FILES = ["./", "./index.html", "./style.css", "./app.js", "./storage.js", "./reminders.js", "./push-client.js", "./telegram-client.js", "./tasks.js", "./service.js", "./visits.js", "./cloud.js", "./manifest.json", "./sw.js", "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png",
  "./month-backgrounds/month-01.jpg", "./month-backgrounds/month-02.jpg", "./month-backgrounds/month-03.jpg", "./month-backgrounds/month-04.jpg",
  "./month-backgrounds/month-05.jpg", "./month-backgrounds/month-06.jpg", "./month-backgrounds/month-07.jpg", "./month-backgrounds/month-08.jpg",
  "./month-backgrounds/month-09.jpg", "./month-backgrounds/month-10.jpg", "./month-backgrounds/month-11.jpg", "./month-backgrounds/month-12.jpg"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(SHELL_FILES.map(async path => {
      try {
        const response = await fetch(new Request(path, { cache: "reload" }));
        if (response.ok) await cache.put(path, response);
      } catch (_) { /* Keep installing if an optional shell file is unavailable. */ }
    }));
    // First install activates immediately so offline support is available.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "MADENFLOW_SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put("./index.html", response.clone()).catch(() => {});
        }
        return response;
      } catch (_) {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(request)) || (await cache.match("./index.html")) || Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch (_) {
      return Response.error();
    }
  })());
});

// Ready to receive MD·planner pushes once a sender and subscription are configured.
self.addEventListener("push", event => {
  let payload;
  try { payload=event.data?.json(); } catch (_) { return; }
  if(payload?.type!=="madenflow-reminder") return;
  event.waitUntil(self.registration.showNotification("MD·planner", {
    body:String(payload.body||"Напоминание о деле").slice(0,300),
    icon:new URL("icons/icon-192.png",self.registration.scope).href,
    tag:String(payload.tag||"madenflow-reminder").slice(0,160),
    data:{app:"madenflow"}
  }));
});
self.addEventListener("notificationclick", event => {
  if(event.notification.data?.app!=="madenflow") return;
  event.notification.close();
  event.waitUntil((async()=>{
    const scope=self.registration.scope;
    const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const existing=windows.find(client=>client.url.startsWith(scope));
    if(existing) return existing.focus();
    return self.clients.openWindow(scope);
  })());
});

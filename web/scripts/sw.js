// Keeps the whole game on the device, so that it opens and races offline.
// scripts/offline.mjs fills in the version and the files at each build.
const NAME = "race-ahead-VERSION";
const FILES = ["FILES"];

addEventListener("install", (e) => {
  // Names in /assets/ change with their contents. The others must be asked for again.
  const files = FILES.map((f) => new Request(f, { cache: f.startsWith("/assets/") ? "default" : "no-cache" }));
  e.waitUntil(caches.open(NAME).then((c) => c.addAll(files)));
});

// This runs once no page uses the version before, so its files are not needed.
addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n !== NAME).map((n) => caches.delete(n)))));
});

addEventListener("fetch", (e) => {
  const { method, mode, url } = e.request;
  const { origin, pathname } = new URL(url);
  if (method !== "GET" || origin !== location.origin) return;
  // Every page is the same file. The newest one is used when there is a connection.
  if (mode === "navigate") e.respondWith(fetch(e.request).catch(() => caches.match("/")));
  else if (FILES.includes(pathname)) e.respondWith(caches.match(pathname).then((kept) => kept ?? fetch(e.request)));
});

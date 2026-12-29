// Démo SIBYX — mode hors connexion. Changer le numéro à chaque mise à jour.
const PREFIXE = "demo-2027-";
const RESERVE = PREFIXE + "v18";
const FICHIERS = ["./", "./index.html", "./manifest.webmanifest", "./coiffeur.html", "./balila.html", "./thiam.html", "./premium.html", "./coiffeur.webmanifest", "./icone-192.png", "./icone-512.png",
  "./polices/instrument-serif-latin-400-normal.woff2", "./polices/instrument-serif-latin-400-italic.woff2", "./polices/manrope-latin-wght-normal.woff2"];
self.addEventListener("install", e => e.waitUntil(caches.open(RESERVE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  // On ne supprime que les anciennes copies de CETTE appli, jamais celles des autres salons.
  .then(k => Promise.all(k.filter(x => x.startsWith(PREFIXE) && x !== RESERVE).map(x => caches.delete(x))))
  .then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return; // la vue à distance (POST) passe toujours en direct
  const net = fetch(r).then(rep => {
    if (rep && (rep.ok || rep.type === "opaque")) { const c = rep.clone(); caches.open(RESERVE).then(x => x.put(r, c)); }
    return rep;
  });
  const garde = () => caches.open(RESERVE).then(c => c.match(r, { ignoreSearch: true }));
  const lent = new Promise(ok => setTimeout(() => garde().then(m => m && ok(m)), 3000));
  e.respondWith(Promise.race([net, lent]).catch(() => caches.open(RESERVE).then(c => c.match(r, { ignoreSearch: true }).then(m =>
    m || (r.mode === "navigate" ? c.match("./index.html") : Response.error())))));
});

// Alerte du salon : arrive déjà déchiffrée par le téléphone, même appli fermée.
self.addEventListener("push", e => {
  let d = {}; try { d = e.data.json(); } catch (_) {}
  e.waitUntil(self.registration.showNotification(d.t || "Du nouveau au salon", { body: d.s || "", icon: "./icone-192.png", badge: "./icone-192.png", lang: "fr", data: { l: d.l } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const u = new URL(e.notification.data && e.notification.data.l || "./", self.registration.scope);
  if (u.origin !== location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(L => { const f = L.find(c => new URL(c.url).pathname === u.pathname); return f ? f.focus() : self.clients.openWindow(u.href); }));
});

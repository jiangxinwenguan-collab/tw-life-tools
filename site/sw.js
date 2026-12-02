/* 精打細算 service worker：連得上網路就拿最新的，拿到順手存一份；斷網時用存檔。
   資料（促銷、匯率、油價）每天更新，所以一律網路優先，不會卡舊資料。 */
const CACHE = "jdxs-v8";
const SHELL = [
  "./", "./index.html", "./holidays.html", "./flights.html", "./photos.html", "./wanted.html", "./events.html", "./family.html", "./money.html", "./eat.html",
  "./electricity.html", "./appliances.html", "./oil.html", "./exchange.html", "./salary.html", "./more.html", "./cloud.html",
  "./style.css", "./tokens.css", "./base.css", "./manifest.webmanifest",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;   // 外站（字型等）交給瀏覽器
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

/* 生活小幫手 service worker。
   殼（頁面、樣式、程式）：先用存檔立刻顯示、背景抓新的下次用——手機點分頁才不會等網路（使用者 2026-12-03：點擊有延遲感）。
   資料檔（/data/，促銷、匯率、油價等每天更新）：維持網路優先，不卡舊資料；斷網用存檔。 */
const CACHE = "jdxs-v34";
const SHELL = [
  "./", "./index.html", "./holidays.html", "./flights.html", "./photos.html", "./wanted.html", "./events.html", "./kids.html", "./family.html", "./money.html", "./eat.html",
  "./electricity.html", "./appliances.html", "./oil.html", "./exchange.html", "./salary.html", "./more.html", "./cloud.html", "./sources.html",
  "./style.css", "./tokens.css", "./base.css", "./manifest.webmanifest",
  "./data/twmap.js",   // 活動頁選地區的地圖（幾乎不變），先存起來離線也能開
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
  if (e.request.method !== "GET" || url.origin !== location.origin) return;   // 外站（字型、地圖等）交給瀏覽器

  const fetchAndStore = fetch(e.request).then(res => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
    }
    return res;
  });

  if (url.pathname.includes("/data/")) {
    // 資料：網路優先
    e.respondWith(fetchAndStore.catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  // 殼：存檔優先（stale-while-revalidate）；改版後第一次開還是舊的、第二次就是新的
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => {
      if (hit) { fetchAndStore.catch(() => {}); return hit; }   // 背景更新，斷網失敗不吵
      return fetchAndStore;
    })
  );
});

/* 推播（收藏的活動快結束）：FCM 送來的 web push，自己顯示通知；點了開待去清單或指定頁 */
self.addEventListener("push", e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (err) { p = { notification: { body: e.data && e.data.text() } }; }
  const n = p.notification || {};
  const link = (p.fcmOptions && p.fcmOptions.link) || (p.data && p.data.link) || "./wanted.html";
  e.waitUntil(self.registration.showNotification(n.title || "生活小幫手", {
    body: n.body || "", icon: n.icon || "./icons/icon-192.png", data: { link },
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || "./wanted.html";
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    for (const w of ws) if ("focus" in w) { w.navigate(link); return w.focus(); }
    return clients.openWindow(link);
  }));
});

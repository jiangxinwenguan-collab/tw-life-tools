/* 註冊 service worker（加到主畫面後可離線、有 App 外觀） */
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => { /* 註冊不了（舊瀏覽器等）就當一般網頁 */ });
  });
}

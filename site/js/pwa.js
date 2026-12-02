/* 註冊 service worker（加到主畫面後可離線、有 App 外觀） */
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => { /* 註冊不了（舊瀏覽器等）就當一般網頁 */ });
  });
}

/* 下拉重新整理：只在「加到主畫面」的全螢幕模式開（一般瀏覽器有自己的，不搶） */
(function () {
  "use strict";
  const standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone;
  const debug = new URLSearchParams(location.search).has("ptr");   // 測試用開關
  if ((!standalone && !debug) || !("ontouchstart" in window)) return;

  const THRESHOLD = 70;   // 拉超過這個距離（阻尼後）放開才重整
  const MAX = 110;

  const bar = document.createElement("div");
  bar.className = "ptr";
  bar.setAttribute("aria-hidden", "true");
  bar.innerHTML = '<span class="ptr__chip">下拉重新整理</span>';
  document.body.appendChild(bar);
  const chip = bar.firstChild;

  let startY = 0, pulling = false, dist = 0;
  const damped = () => Math.min(dist * 0.5, MAX);

  window.addEventListener("touchstart", e => {
    pulling = window.scrollY <= 0 && !bar.classList.contains("is-loading");
    if (pulling) { startY = e.touches[0].clientY; dist = 0; bar.classList.add("is-drag"); }
  }, { passive: true });

  window.addEventListener("touchmove", e => {
    if (!pulling) return;
    dist = e.touches[0].clientY - startY;
    if (dist <= 0 || window.scrollY > 0) { bar.style.setProperty("--pull", "0px"); return; }
    if (e.cancelable) e.preventDefault();          // 由我們畫指示器，不給橡皮筋捲動
    const d = damped();
    bar.style.setProperty("--pull", d + "px");
    chip.textContent = d >= THRESHOLD ? "放開重新整理" : "下拉重新整理";
    chip.classList.toggle("is-ready", d >= THRESHOLD);
  }, { passive: false });

  window.addEventListener("touchend", () => {
    if (!pulling) return;
    pulling = false;
    bar.classList.remove("is-drag");
    if (damped() >= THRESHOLD) {
      chip.textContent = "重新整理中…";
      bar.classList.add("is-loading");
      bar.style.setProperty("--pull", THRESHOLD + "px");
      location.reload();
    } else {
      bar.style.setProperty("--pull", "0px");
      chip.classList.remove("is-ready");
    }
  });
})();

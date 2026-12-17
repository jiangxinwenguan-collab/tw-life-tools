/* 註冊 service worker（加到主畫面後可離線、有 App 外觀） */
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  const reg = () => navigator.serviceWorker.register("sw.js").catch(() => { /* 註冊不了（舊瀏覽器等）就當一般網頁 */ });
  // 被預載（prerender）時不註冊，等使用者真的切過來才做
  const go = () => { if (document.readyState === "complete") reg(); else window.addEventListener("load", reg); };
  if (document.prerendering) document.addEventListener("prerenderingchange", go, { once: true }); else go();
}

/* 安卓 App 開進來會帶 ?src=apk：這支手機長期記住（App 跟 Chrome 共用儲存空間），更多頁才顯示「LINE 訊息」。
   不能只放 sessionStorage：換分頁或系統重開頁面就不見，入口會消失。 */
try { if (new URLSearchParams(location.search).get("src") === "apk") localStorage.setItem("jdxs_apk", "1"); } catch (e) { /* 存不了就不顯示 */ }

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

  // 只有「頁面在頂端、手指剛按下」才掛非 passive 的 touchmove，結束就拆掉；
  // 平常觸控不用等主執行緒（使用者 2026-12-04：點擊延遲感）。
  const onMove = e => {
    if (!pulling) return;
    dist = e.touches[0].clientY - startY;
    if (dist <= 0 || window.scrollY > 0) { bar.style.setProperty("--pull", "0px"); return; }
    if (e.cancelable) e.preventDefault();          // 由我們畫指示器，不給橡皮筋捲動
    const d = damped();
    bar.style.setProperty("--pull", d + "px");
    chip.textContent = d >= THRESHOLD ? "放開重新整理" : "下拉重新整理";
    chip.classList.toggle("is-ready", d >= THRESHOLD);
  };
  const detach = () => window.removeEventListener("touchmove", onMove);

  window.addEventListener("touchstart", e => {
    detach();
    pulling = window.scrollY <= 0 && !bar.classList.contains("is-loading");
    if (pulling) {
      startY = e.touches[0].clientY; dist = 0; bar.classList.add("is-drag");
      window.addEventListener("touchmove", onMove, { passive: false });
    }
  }, { passive: true });

  window.addEventListener("touchcancel", () => {
    detach();
    if (!pulling) return;
    pulling = false;
    bar.classList.remove("is-drag");
    bar.style.setProperty("--pull", "0px");
    chip.classList.remove("is-ready");
  }, { passive: true });

  window.addEventListener("touchend", () => {
    detach();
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
  }, { passive: true });
})();

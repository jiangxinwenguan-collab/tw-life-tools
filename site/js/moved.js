/* 搬家提示：只在舊網址（github.io）載入，由 tabbar.js 注入。
   已安裝的舊版會一直用手機裡的存檔，GitHub 的轉址帶不動它，所以要在頁面上講。
   新網址真的開得起來（讀得到它的 manifest）才顯示；還沒切換、憑證還沒好、斷網都不會出現。 */
(function () {
  "use strict";
  var NEW = "https://life.jiangxinlab.com/";
  var here = location.pathname.split("/").pop() || "index.html";

  function show() {
    var apk = false;
    try { apk = localStorage.getItem("jdxs_apk") === "1"; } catch (e) { /* 讀不到就當一般網頁 */ }
    var box = document.createElement("section");
    box.className = "moved";
    box.setAttribute("aria-labelledby", "moved-title");
    box.innerHTML = '<h2 id="moved-title">生活小幫手搬家了</h2>' +
      "<p>新網址：<b>life.jiangxinlab.com</b></p>" +
      '<p>先開<a href="money.html">記帳頁</a>，最下面顯示「已存到你的帳號」再換；沒存到帳號的記錄不會跟過去。</p>' +
      "<p>" + (apk ? "安卓 App 要改裝新版。" : "換過去後要重新登入、重新加到主畫面，通知也要再開一次。") + "</p>" +
      '<a class="moved__go" href="' + NEW + (/^[a-z]+\.html$/.test(here) ? here : "") + '">到新網址</a>';
    // 登入畫面會蓋住整頁並停用底下內容：蓋著時提示放進登入畫面，拿掉時放回頁面最上面
    var place = function () {
      var host = document.querySelector(".gate__in") || document.querySelector("main .wrap") || document.body;
      if (box.parentNode !== host) host.insertBefore(box, host.firstChild);
    };
    place();
    new MutationObserver(place).observe(document.body, { childList: true });
  }
  fetch(NEW + "manifest.webmanifest", { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (m) { if (m && m.name === "生活小幫手") show(); })
    .catch(function () { /* 新網址還不通：什麼都不做 */ });
})();

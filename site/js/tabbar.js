/* 底部分頁列（手機）：全站注入，單一來源；分頁選取照網址判斷。
   2026-12 大整改，依 文件/細節/使用慣性-2026-12.md。 */
(function () {
  "use strict";
  if (document.querySelector(".tabbar")) return;

  var IC = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7V20h-6v-6h-5v6h-6z"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/></svg>',
    money: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M3.5 10h17"/><circle cx="16.5" cy="14.5" r="1.3" fill="currentColor" stroke="none"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 21c-4-4-7-7.6-7-11.4A7 7 0 0 1 19 9.6C19 13.4 16 17 12 21z"/><circle cx="12" cy="9.6" r="2.4"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>'
  };
  var TABS = [
    ["index.html", "首頁", "home"],
    ["holidays.html", "行事曆", "cal"],
    ["money.html", "記帳", "money"],
    ["wanted.html", "待去", "pin"],
    ["more.html", "更多", "more"]
  ];
  var here = (location.pathname.split("/").pop() || "index.html");
  var primary = TABS.some(function (t) { return t[0] === here; });

  var nav = document.createElement("nav");
  nav.className = "tabbar";
  nav.setAttribute("aria-label", "主要分頁");
  nav.innerHTML = TABS.map(function (t) {
    var on = (t[0] === here) || (!primary && t[0] === "more.html");
    return '<a href="' + t[0] + '"' + (on ? ' aria-current="page"' : "") +
      '><span class="tabbar__ic">' + IC[t[2]] + "</span><span>" + t[1] + "</span></a>";
  }).join("");
  document.body.appendChild(nav);

  // 主按鈕（.fab）通用行為：data-fab-focus="選擇器" → 捲到該欄位並聚焦
  var fab = document.querySelector(".fab[data-fab-focus]");
  if (fab) fab.addEventListener("click", function () {
    var el = document.querySelector(fab.dataset.fabFocus);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  });
})();

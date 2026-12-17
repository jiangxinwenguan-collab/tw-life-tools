/* 底部分頁列（手機）：全站注入，單一來源。
   首尾固定「首頁／更多」，中間三格使用者自選（更多頁按「釘選」，存 jdxs_tabs_v1）。
   2026-12 大整改，依 文件/細節/使用慣性-2026-12.md。 */
(function () {
  "use strict";
  if (document.querySelector(".tabbar")) return;

  /* 換頁預載（Speculation Rules，單一來源：每頁都載 tabbar.js，所以由這裡插入，不用改每頁 HTML）。
     底部分頁列與首頁格子 eager prefetch；其餘同源 .html 連結在手指快按下時 prerender。
     不支援的瀏覽器（iOS Safari 等）會忽略。 */
  if (HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules") && location.protocol !== "file:") {
    var sr = document.createElement("script");
    sr.type = "speculationrules";
    sr.textContent = JSON.stringify({
      prefetch: [{ where: { selector_matches: ".tabbar a, a.cell" }, eagerness: "eager" }],
      prerender: [{
        where: { and: [{ href_matches: "/*.html" }, { not: { href_matches: "/appliances.html" } }] },
        eagerness: "moderate"
      }]
    });
    document.head.appendChild(sr);
  }

  var S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">';
  var IC = {
    home: S + '<path d="M3.5 11 12 4l8.5 7V20h-6v-6h-5v6h-6z"/></svg>',
    holidays: S + '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/></svg>',
    money: S + '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M3.5 10h17"/><circle cx="16.5" cy="14.5" r="1.3" fill="currentColor" stroke="none"/></svg>',
    wanted: S + '<path d="M12 21c-4-4-7-7.6-7-11.4A7 7 0 0 1 19 9.6C19 13.4 16 17 12 21z"/><circle cx="12" cy="9.6" r="2.4"/></svg>',
    more: S + '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>',
    eat: S + '<path d="M4 11a8 8 0 0 0 16 0"/><path d="M4 11h16"/></svg>',
    flights: S + '<path d="M3 13.5 21 6l-7.5 14-2.3-6.2z"/><path d="M11.2 13.8 21 6"/></svg>',
    events: S + '<path d="M12 3.5 14.5 9l6 .6-4.5 4 1.3 5.9L12 16.4l-5.3 3.1L8 13.6l-4.5-4 6-.6z"/></svg>',
    kids: S + '<circle cx="8" cy="6.5" r="2.3"/><circle cx="16.5" cy="9" r="1.8"/><path d="M4.5 20v-5.5a3.5 3.5 0 0 1 7 0V20M13.5 20v-4a3 3 0 0 1 6 0v4"/></svg>',
    electricity: S + '<path d="M13 3 5 13.5h5L10.5 21 19 10.5h-5z"/></svg>',
    oil: S + '<path d="M12 3.5c3.5 4.2 6 7.4 6 10.5a6 6 0 0 1-12 0c0-3.1 2.5-6.3 6-10.5z"/></svg>',
    exchange: S + '<path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
    salary: S + '<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/></svg>',
    photos: S + '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4.5 18 10 13l3 3 3.5-3.5 3 3"/></svg>',
    family: S + '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.5 14.4a4.6 4.6 0 0 1 5 4.6"/></svg>',
    cloud: S + '<path d="M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 8.6 3.8 3.8 0 0 1 17.2 16M12 20v-7M9.5 15.5 12 13l2.5 2.5"/></svg>'
  };
  // key → [檔名, 分頁列上的短名]
  var PAGES = {
    holidays: ["holidays.html", "行事曆"], money: ["money.html", "記帳"],
    wanted: ["wanted.html", "待去"], eat: ["eat.html", "吃什麼"],
    flights: ["flights.html", "機票"], events: ["events.html", "活動"],
    kids: ["kids.html", "親子"],
    electricity: ["electricity.html", "用電"], oil: ["oil.html", "油價"],
    exchange: ["exchange.html", "匯率"], salary: ["salary.html", "薪資"],
    photos: ["photos.html", "照片"], family: ["family.html", "家人"], cloud: ["cloud.html", "雲端"]
  };
  var DEFAULT = ["holidays", "money", "wanted"];
  var pins;
  try { pins = JSON.parse(localStorage.getItem("jdxs_tabs_v1")); } catch (e) { pins = null; }
  if (!Array.isArray(pins) || !pins.every(k => PAGES[k])) pins = DEFAULT;
  pins = pins.slice(0, 3);

  var here = (location.pathname.split("/").pop() || "index.html");
  var tabs = [["index.html", "首頁", IC.home]]
    .concat(pins.map(k => [PAGES[k][0], PAGES[k][1], IC[k]]))
    .concat([["more.html", "更多", IC.more]]);
  var primary = tabs.some(t => t[0] === here);

  var nav = document.createElement("nav");
  nav.className = "tabbar";
  nav.setAttribute("aria-label", "主要分頁");
  nav.innerHTML = tabs.map(function (t) {
    var on = (t[0] === here) || (!primary && t[0] === "more.html");
    return '<a href="' + t[0] + '"' + (on ? ' aria-current="page"' : "") +
      '><span class="tabbar__ic">' + t[2] + "</span><span>" + t[1] + "</span></a>";
  }).join("");
  document.body.appendChild(nav);

  // 帳號同步（選用，js/account.js）：單一來源由這裡注入，不用改每頁 HTML
  if (!document.querySelector('script[src$="js/account.js"]')) {
    var ac = document.createElement("script");
    ac.src = "js/account.js";
    document.body.appendChild(ac);
  }

  // 舊網址才載搬家提示（新網址通了才會顯示）
  if (location.hostname === "jiangxinwenguan-collab.github.io") {
    var mv = document.createElement("script");
    mv.src = "js/moved.js";
    document.body.appendChild(mv);
  }

  // 給更多頁的釘選設定用
  window.JDXS_TABS = { PAGES: PAGES, DEFAULT: DEFAULT, pins: pins, KEY: "jdxs_tabs_v1", IC: IC, el: nav };

  // 主按鈕（.fab）通用行為：data-fab-focus="選擇器" → 捲到該欄位並聚焦
  var fab = document.querySelector(".fab[data-fab-focus]");
  if (fab) fab.addEventListener("click", function () {
    var el = document.querySelector(fab.dataset.fabFocus);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  });
})();

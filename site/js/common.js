/* 共用：日期工具與首頁「今天的數字」 */
(function () {
  "use strict";

  const W = window;

  // 夏月：6/1–9/30（台電表燈電價表的夏月定義；見 data/來源.md）
  W.isSummer = function (d) {
    const m = d.getMonth() + 1;
    return m >= 6 && m <= 9;
  };

  W.fmtDate = function (s) { // "20261225" → "12/25"
    return Number(s.slice(4, 6)) + "/" + Number(s.slice(6, 8));
  };

  W.fmtMoney = function (n) {
    return n.toLocaleString("zh-TW", { maximumFractionDigits: 0 });
  };

  // 待辦小圖標（首頁迷你月曆與行事曆頁共用；存在待辦的 icon 欄）
  var _I = function (d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  W.TODO_ICONS = {
    cake: _I('<path d="M5 19.5h14M6 19.5V13h12v6.5M6 15.5h12M12 13V9.5"/><path d="M12 7.5c-.9-.8-.9-1.9 0-2.7.9.8.9 1.9 0 2.7z"/>'),
    work: _I('<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M9.5 8V6.8A1.8 1.8 0 0 1 11.3 5h1.4a1.8 1.8 0 0 1 1.8 1.8V8M4 12.5h16"/>'),
    med: _I('<path d="M12 5.5v13M5.5 12h13"/>'),
    bill: _I('<rect x="3.5" y="7" width="17" height="10" rx="1.5"/><circle cx="12" cy="12" r="2.4"/>'),
    trip: _I('<path d="M3 13.5 21 6l-7.5 14-2.3-6.2z"/>'),
    food: _I('<path d="M4 11a8 8 0 0 0 16 0"/><path d="M4 11h16"/>'),
  };
  W.TODO_ICON_NAMES = { cake: "生日、慶祝", work: "工作", med: "看診吃藥", bill: "繳費", trip: "出遊", food: "聚餐" };
  W.todoOccursOn = function (t, key) {
    var wd = function (k) { return new Date(k.slice(0, 4), k.slice(4, 6) - 1, k.slice(6, 8)).getDay(); };
    if (t.repeat === "daily") return key >= t.date;
    if (t.repeat === "weekly") return wd(t.date) === wd(key) && key >= t.date;
    if (t.repeat === "monthly") return t.date.slice(6, 8) === key.slice(6, 8) && key >= t.date;
    if (t.repeat === "yearly") return t.date.slice(4, 8) === key.slice(4, 8) && key >= t.date;
    return t.date === key;
  };

  // 從辦公日曆找出連續放假區段（off=true 的連續日）
  W.findStreaks = function (days, minLen) {
    const out = [];
    let run = [];
    for (const d of days) {
      if (d.off) { run.push(d); continue; }
      if (run.length >= minLen) out.push(run);
      run = [];
    }
    if (run.length >= minLen) out.push(run);
    return out;
  };

  W.streakName = function (run) {
    const names = run.map(d => d.n).filter(n => n && n !== "補假");
    return names.length ? Array.from(new Set(names)).join("、") : "週末";
  };

  // 導覽下拉：開一個就關另一個；點外面關閉
  const menus = Array.from(document.querySelectorAll(".nav__menu"));
  for (const m of menus) {
    m.addEventListener("toggle", () => {
      if (m.open) for (const o of menus) if (o !== m) o.open = false;
    });
  }
  document.addEventListener("click", e => {
    if (!e.target.closest(".nav__menu")) for (const o of menus) o.open = false;
  });

  // 首頁「今天的數字」
  const el = document.querySelector("[data-today]");
  if (!el) return;

  const today = new Date();
  const ymd = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();

  // 油價走勢小圖（近一年，白線）
  const sparkEl = el.querySelector("[data-spark]");
  if (sparkEl && W.DATA_OIL && W.DATA_OIL.history && W.DATA_OIL.history["95"]) {
    const data = W.DATA_OIL.history["95"].slice(-52);
    const ys = data.map(d => d[1]);
    const lo = Math.min(...ys), hi = Math.max(...ys), span = (hi - lo) || 1;
    const Wd = 600, Hd = 56, pad = 4;
    const pts = data.map((d, i) =>
      (pad + i / (data.length - 1) * (Wd - 2 * pad)).toFixed(1) + "," +
      (pad + (1 - (d[1] - lo) / span) * (Hd - 2 * pad)).toFixed(1)).join(" ");
    sparkEl.innerHTML = '<svg viewBox="0 0 ' + Wd + ' ' + Hd + '" preserveAspectRatio="none" role="img" aria-label="95 無鉛近一年走勢">' +
      '<polyline points="' + pts + '" fill="none" stroke="var(--color-accent-2)" stroke-width="2"/></svg>';
  }

  // 油價
  if (W.DATA_OIL) {
    const o = W.DATA_OIL;
    el.querySelector("[data-oil-92]").textContent = o.current["92"].toFixed(1);
    el.querySelector("[data-oil-95]").textContent = o.current["95"].toFixed(1);
    el.querySelector("[data-oil-diesel]").textContent = o.current.diesel.toFixed(1);
    const r = o.effective_roc; // 例 "1151130"
    el.querySelector("[data-oil-date]").textContent =
      "牌價生效 " + (Number(r.slice(0, 3)) + 1911) + "/" + Number(r.slice(3, 5)) + "/" + Number(r.slice(5, 7));
  }

  // 電價季節
  const summer = W.isSummer(today);
  el.querySelector("[data-season]").textContent = summer ? "夏月費率" : "非夏月費率";
  el.querySelector("[data-season-note]").textContent = summer
    ? "夏月（6/1–9/30）各級距單價較高"
    : "10/1–5/31 適用非夏月單價";

  // 匯率小格
  if (W.DATA_FX) {
    const u = el.querySelector("[data-fx-usd]"), j = el.querySelector("[data-fx-jpy]"), dd = el.querySelector("[data-fx-date]");
    const by = {}; for (const r of W.DATA_FX.rates) by[r.code] = r.twd;
    if (u && by.USD) u.textContent = by.USD.toFixed(2);
    if (j && by.JPY) j.textContent = by.JPY.toFixed(3);
    if (dd) dd.textContent = W.DATA_FX.date + " 參考價";
  }

  // 機票促銷則數
  const pc = el.querySelector("[data-promo-count]");
  if (pc && W.DATA_PROMOS) {
    pc.textContent = W.DATA_PROMOS.airlines
      .filter(a => !a.manual && a.items)
      .reduce((n, a) => n + a.items.length, 0);
  }

  // 首頁迷你月曆（本月，紅字假日）
  const mini = el.querySelector("[data-mini-cal]");
  if (mini && W.DATA_HOLIDAYS) {
    const y = today.getFullYear(), m = today.getMonth() + 1;
    const days = (W.DATA_HOLIDAYS.years[String(y)] || []);
    const byDate = {};
    for (const d of days) byDate[d.d] = d;
    const pad2 = n => String(n).padStart(2, "0");
    let iconTodos = [];
    try { iconTodos = ((JSON.parse(localStorage.getItem("jdxs_todos_v1")) || {}).todos || []).filter(t => t.icon && W.TODO_ICONS[t.icon]); } catch (e) {}
    const first = new Date(y, m - 1, 1).getDay();
    const nDays = new Date(y, m, 0).getDate();
    let cells = ["日", "一", "二", "三", "四", "五", "六"].map(w => `<span class="wd">${w}</span>`).join("");
    cells += '<span class="cal__d"></span>'.repeat(first);
    for (let dd = 1; dd <= nDays; dd++) {
      const key = String(y) + pad2(m) + pad2(dd);
      const d = byDate[key];
      let cls = "cal__d";
      if (d && d.off) cls += d.n ? " cal__d--name" : " cal__d--off";
      if (dd === today.getDate()) cls += " cal__d--today";
      const ict = iconTodos.find(t => W.todoOccursOn(t, key));
      cells += `<span class="${cls}">${dd}${ict ? `<i class="mc-ic">${W.TODO_ICONS[ict.icon]}</i>` : ""}</span>`;
    }
    mini.innerHTML = `<span class="cell__minical-title">${m} 月</span><span class="cal__grid">${cells}</span>`;
  }

  // 下個連假（3天以上）
  if (W.DATA_HOLIDAYS) {
    const all = Object.values(W.DATA_HOLIDAYS.years).flat();
    const streaks = W.findStreaks(all, 3).filter(run => Number(run[0].d) > ymd);
    if (streaks.length) {
      const next = streaks[0];
      const start = next[0].d;
      const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const diffDays = Math.round((new Date(start.slice(0, 4), start.slice(4, 6) - 1, start.slice(6, 8)) - todayMid) / 864e5);
      el.querySelector("[data-holiday-days]").textContent = diffDays;
      el.querySelector("[data-holiday-name]").textContent =
        W.streakName(next) + " " + W.fmtDate(next[0].d) + "–" + W.fmtDate(next[next.length - 1].d) + "，放 " + next.length + " 天";
    } else {
      el.querySelector("[data-holiday-name]").textContent = "資料涵蓋年份內已無連假";
    }
  }
})();

/* 首頁：記帳格子的本月支出 */
(function () {
  "use strict";
  var el = document.querySelector("[data-money-exp]");
  if (!el) return;
  var exp = 0, n = 0;
  try {
    var s = JSON.parse(localStorage.getItem("jdxs_money_v1")) || {};
    var now = new Date();
    var ym = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");   // 本地時間，不用 UTC
    (s.entries || []).forEach(function (x) {
      if (x.type === "exp" && (x.date || "").slice(0, 7) === ym) { exp += x.amount; n++; }
    });
  } catch (e) {}
  el.textContent = exp.toLocaleString("zh-Hant-TW");
  var note = document.querySelector("[data-money-note]");
  if (note && n) note.textContent = "本月已記 " + n + " 筆。";
})();

/* 連假攻略：月／年行事曆（含假名、翻月、今天、日期詳情、.ics 匯出）＋連假清單 */
(function () {
  "use strict";
  const D = window.DATA_HOLIDAYS;
  if (!D) return;

  const YEARS = Object.keys(D.years).sort();               // ["2026","2027"]
  const ALL = YEARS.flatMap(y => D.years[y]);
  const BY_DATE = {};
  for (const d of ALL) BY_DATE[d.d] = d;

  const $ = s => document.querySelector(s);
  const pad2 = n => String(n).padStart(2, "0");
  const todayObj = new Date();
  const TODAY = todayObj.getFullYear() + pad2(todayObj.getMonth() + 1) + pad2(todayObj.getDate());

  function fmtRange(run) {
    return window.fmtDate(run[0].d) + "–" + window.fmtDate(run[run.length - 1].d);
  }

  // ── 連假 run 與請假建議 ──
  const runs = [];
  let start = -1;
  ALL.forEach((d, i) => {
    if (d.off && start < 0) start = i;
    if (!d.off && start >= 0) { runs.push([start, i - 1]); start = -1; }
  });
  if (start >= 0) runs.push([start, ALL.length - 1]);

  function tips(runIdx) {
    const out = [];
    const [s, e] = runs[runIdx];
    const len = e - s + 1;
    if (runIdx > 0) {
      const [ps, pe] = runs[runIdx - 1];
      const gap = s - pe - 1;
      if (gap >= 1 && gap <= 4) {
        const gapDays = ALL.slice(pe + 1, s).map(d => window.fmtDate(d.d)).join("、");
        out.push(`往前請 ${gap} 天（${gapDays}），連休 ${len + gap + (pe - ps + 1)} 天`);
      }
    }
    if (runIdx < runs.length - 1) {
      const [ns, ne] = runs[runIdx + 1];
      const gap = ns - e - 1;
      if (gap >= 1 && gap <= 4) {
        const gapDays = ALL.slice(e + 1, ns).map(d => window.fmtDate(d.d)).join("、");
        out.push(`往後請 ${gap} 天（${gapDays}），連休 ${len + gap + (ne - ns + 1)} 天`);
      }
    }
    return out;
  }

  // ── 共用：一天的狀態 ──
  function dayInfo(key) {
    const d = BY_DATE[key];
    const wday = new Date(key.slice(0, 4), key.slice(4, 6) - 1, key.slice(6, 8)).getDay();
    const weekend = wday === 0 || wday === 6;
    if (!d) return null;
    if (d.off) return { off: true, name: d.n || "", makeup: false, weekend };
    return { off: false, name: "", makeup: weekend, weekend }; // 週末卻上班＝補班
  }

  // ── 月檢視 ──
  const WD = ["日", "一", "二", "三", "四", "五", "六"];
  let curY = Number(TODAY.slice(0, 4)), curM = Number(TODAY.slice(4, 6));
  const minYM = Number(YEARS[0]) * 100 + 1, maxYM = Number(YEARS[YEARS.length - 1]) * 100 + 12;
  if (curY * 100 + curM < minYM) { curY = Number(YEARS[0]); curM = 1; }
  if (curY * 100 + curM > maxYM) { curY = Number(YEARS[YEARS.length - 1]); curM = 12; }
  let selected = BY_DATE[TODAY] ? TODAY : null;

  // ── 待辦（存 localStorage；登入後由 account.js 逐筆同步到自己的帳號） ──
  const COLORS = { "accent": "var(--color-accent)", "accent-2": "var(--color-accent-2)", "mint": "var(--color-mint-deep)", "accent-3": "var(--color-accent-3)", "kraft": "var(--color-kraft)" };
  const PRI_TAG = { hi: "高", lo: "低" };
  const ICONS = window.TODO_ICONS || {};
  const ICON_NAMES = window.TODO_ICON_NAMES || {};
  const PRI_RANK = { hi: 0, md: 1, lo: 2 };
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const LS_KEY = "jdxs_todos_v1";
  let seen;   // 手上這份是從哪個內容讀來的
  function loadStore() {
    seen = localStorage.getItem(LS_KEY);
    let s = null;
    try {
      const d = JSON.parse(seen);
      if (d && Array.isArray(d.todos)) s = d;
    } catch (e) { /* 讀不到就當空 */ }
    if (s) s.todos = s.todos.map(t => cleanTodo(t, 0, null, true)).filter(Boolean);   // 載入時也逐筆檢查，不改編號
    s = s || { todos: [], filters: [], lastBackup: null };
    if (!Array.isArray(s.filters)) s.filters = [];   // 舊備份沒有這欄
    if (!s.checks || typeof s.checks !== "object") s.checks = {};   // 重複待辦「哪一天有勾」的紀錄
    return s;
  }
  function saveStore() {
    try { const s = JSON.stringify(store); localStorage.setItem(LS_KEY, s); seen = s; } catch (e) { /* 存不進去（無痕等）就算了 */ }
  }
  let store = loadStore();
  // 同步下來、別的分頁改過、從背景或上一頁回來：先換成最新的，之後存檔才不會蓋掉新資料
  function refreshStore() {
    if (localStorage.getItem(LS_KEY) === seen) return;
    store = loadStore();
    renderFilters(); refresh();
  }
  ["jdxs:ledger", "storage", "pageshow"].forEach(ev => window.addEventListener(ev, refreshStore));
  ["visibilitychange", "prerenderingchange"].forEach(ev => document.addEventListener(ev, refreshStore));
  window.JDXS_LEDGER_LIVE = true;
  const iconHtml = (t, cls) => typeof t.icon === "string" && own(ICONS, t.icon) ? `<i class="${cls}">${ICONS[t.icon]}</i>` : "";
  const colorOf = (t, dflt) => own(COLORS, t.color) ? COLORS[t.color] : dflt;
  const repeatTag = t => own(REPEAT_TAG, t.repeat) ? REPEAT_TAG[t.repeat] : "";
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let editId = null;   // 目前展開編輯面板的待辦

  function wdayOf(key) { return new Date(key.slice(0, 4), key.slice(4, 6) - 1, key.slice(6, 8)).getDay(); }
  function occursOn(t, key) {
    if (t.repeat === "daily") return key >= t.date;
    if (t.repeat === "weekly") return wdayOf(t.date) === wdayOf(key) && key >= t.date;
    if (t.repeat === "monthly") return t.date.slice(6, 8) === key.slice(6, 8) && key >= t.date;
    if (t.repeat === "yearly") return t.date.slice(4, 8) === key.slice(4, 8) && key >= t.date;
    return t.date === key;
  }
  function todosFor(key) { return store.todos.filter(t => occursOn(t, key)); }
  // 重複的待辦：完成與否記在「那一天」；不重複的記在待辦本身
  function isDone(t, key) { return t.repeat !== "none" ? !!store.checks[t.id + ":" + key] : !!t.done; }
  function setDone(t, key, v) {
    if (t.repeat !== "none") { if (v) store.checks[t.id + ":" + key] = 1; else delete store.checks[t.id + ":" + key]; }
    else t.done = v;
  }

  function shortName(n) {
    return n.split("/").pop().replace(/紀念日$/, "").slice(0, 4);
  }

  function renderMonth() {
    $("#mv-title").textContent = curY + " 年 " + curM + " 月";
    const first = new Date(curY, curM - 1, 1);
    const nDays = new Date(curY, curM, 0).getDate();
    let cells = WD.map(w => `<span class="wd">${w}</span>`).join("");
    cells += '<span class="cal__d"></span>'.repeat(first.getDay());
    for (let dd = 1; dd <= nDays; dd++) {
      const key = String(curY) + pad2(curM) + pad2(dd);
      const info = dayInfo(key);
      let cls = "cal__d cal__d--big", label = "";
      if (info) {
        if (info.off) { cls += info.name ? " cal__d--name" : " cal__d--off"; if (info.name) label = shortName(info.name); }
        else if (info.makeup) { cls += " cal__d--makeup"; label = "補班"; }
      }
      if (key === TODAY) cls += " cal__d--today";
      if (key === selected) cls += " cal__d--sel";
      const state = info ? (info.off ? (info.name ? "放假，" + info.name : "放假") : (info.makeup ? "補班日" : "上班日")) : "";
      const dts = todosFor(key).slice(0, 3).map(t => typeof t.icon === "string" && own(ICONS, t.icon)
        ? `<i class="cal__ic" style="color:${colorOf(t, "var(--color-ink-2)")}">${ICONS[t.icon]}</i>`
        : `<i style="background:${colorOf(t, COLORS.accent)}"></i>`).join("");
      cells += `<button type="button" class="${cls}" data-day="${key}" aria-label="${curM}月${dd}日，${state}">
        <span class="num">${dd}</span>${label ? `<small>${label}</small>` : ""}${dts ? `<span class="cal__todos">${dts}</span>` : ""}</button>`;
    }
    $("#mv-grid").innerHTML = cells;
    $("#mv-prev").disabled = curY * 100 + curM <= minYM;
    $("#mv-next").disabled = curY * 100 + curM >= maxYM;
    renderDetail();
  }

  function renderDetail() {
    const el = $("#day-detail");
    if (!selected) { el.textContent = "點一個日期看詳情。"; return; }
    const info = dayInfo(selected);
    const dObj = BY_DATE[selected];
    const label = selected.slice(0, 4) + "/" + Number(selected.slice(4, 6)) + "/" + Number(selected.slice(6, 8)) + "（" + (dObj ? dObj.w : "") + "）";
    const diff = Math.round((new Date(selected.slice(0, 4), selected.slice(4, 6) - 1, selected.slice(6, 8)) -
      new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate())) / 864e5);
    const when = diff === 0 ? "就是今天" : diff > 0 ? `距今 ${diff} 天` : `${-diff} 天前`;
    let what;
    if (!info) what = "不在資料範圍內";
    else if (info.off && info.name) what = "放假：" + info.name;
    else if (info.off) what = "放假（週末）";
    else if (info.makeup) what = "補班日，這個週末要上班";
    else what = "上班日";
    el.textContent = `${label} ${what}。${when}。`;
  }

  // ── 年檢視 ──
  function renderYear(year) {
    const calEl = $("#cal");
    let html = "";
    for (let m = 1; m <= 12; m++) {
      const first = new Date(Number(year), m - 1, 1);
      const nDays = new Date(Number(year), m, 0).getDate();
      let cells = WD.map(w => `<span class="wd">${w}</span>`).join("");
      cells += '<span class="cal__d"></span>'.repeat(first.getDay());
      for (let dd = 1; dd <= nDays; dd++) {
        const key = year + pad2(m) + pad2(dd);
        const info = dayInfo(key);
        let cls = "cal__d", tip = "";
        if (info) {
          if (info.off) { cls += info.name ? " cal__d--name" : " cal__d--off"; tip = info.name; }
          else if (info.makeup) { cls += " cal__d--makeup"; tip = "補班日"; }
        }
        if (key === TODAY) cls += " cal__d--today";
        cells += `<span class="${cls}"${tip ? ` title="${tip}"` : ""}>${dd}</span>`;
      }
      // 這個月的假期清單（同名連續日合併成「起–迄 名稱」）
      const monthDays = D.years[year].filter(d => Number(d.d.slice(4, 6)) === m && d.off && d.n);
      const groups = [];
      for (const d of monthDays) {
        const g = groups[groups.length - 1];
        if (g && g.n === d.n && Number(d.d) === Number(g.end) + 1) g.end = d.d;
        else groups.push({ n: d.n, start: d.d, end: d.d });
      }
      const listHtml = groups.length
        ? `<ul class="cal__list">${groups.map(g => `<li><span class="num">${window.fmtDate(g.start)}${g.end !== g.start ? "–" + window.fmtDate(g.end) : ""}</span>　${g.n}</li>`).join("")}</ul>`
        : "";
      html += `<div class="cal__month"><h3><button type="button" class="cal__mbtn" data-month="${m}" data-year="${year}">${m} 月</button></h3><div class="cal__grid">${cells}</div>${listHtml}</div>`;
    }
    calEl.innerHTML = html;
  }

  // 假期 .ics 檔由 tools/build_ics.mjs 產生成靜態的 site/holidays.ics，訂閱連結在 HTML 裡。

  // ── 連假清單 ──
  const list = $("#streak-list");
  const title = $("#list-title");
  function renderList(year) {
    const items = [];
    runs.forEach(([s, e], i) => {
      if (e - s + 1 < 3) return;
      if (!ALL[s].d.startsWith(year)) return;
      items.push({ run: ALL.slice(s, e + 1), tips: tips(i) });
    });
    title.textContent = year + " 年的連假（3 天以上，共 " + items.length + " 個）";
    const maxDays = Math.max(...items.map(it => it.run.length));
    list.innerHTML = items.map(it => `
      <div class="streak">
        <span class="streak__days">${it.run.length}<small style="font-family:var(--font-body);font-size:var(--text-xs)"> 天</small></span>
        <span class="streak__name">${window.streakName(it.run)}<span class="streak__dates num">　${fmtRange(it.run)}</span></span>
        <span class="streak__bar" style="--len:${(it.run.length / maxDays * 100).toFixed(0)}" aria-hidden="true"></span>
        ${it.tips.map(t => `<span class="streak__tip">${t}</span>`).join("")}
      </div>`).join("");
  }

  // ── 事件 ──
  function yearSel() { return document.querySelector('input[name="year"]:checked').value; }
  function viewSel() { return document.querySelector('input[name="calview"]:checked').value; }

  function refresh() {
    const v = viewSel();
    $("#month-view").hidden = v !== "month";
    $("#week-view").hidden = v !== "week";
    $("#cal").hidden = v !== "year";
    if (v === "month") renderMonth();
    else if (v === "week") renderWeek();
    else renderYear(yearSel());
    $("#cal-title").textContent = (v === "year" ? yearSel() + " 年行事曆" : "行事曆") + "（依政府行政機關辦公日曆表）";
  }

  // ── 週檢視（可拖曳改期） ──
  let weekStart = (() => {   // 本週的週日
    const d = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
    d.setDate(d.getDate() - d.getDay());
    return d;
  })();
  const keyOf = d => d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());

  function renderWeek() {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStart); d.setDate(weekStart.getDate() + i);
      days.push(d);
    }
    $("#wv-title").textContent = window.fmtDate(keyOf(days[0])) + "–" + window.fmtDate(keyOf(days[6]));
    $("#wk-grid").innerHTML = days.map((d, i) => {
      const key = keyOf(d);
      const info = dayInfo(key);
      const hcls = info && info.off ? " wk-day__head--off" : "";
      const list = todosFor(key);
      return `<div class="wk-day${key === TODAY ? " wk-day--today" : ""}" data-day="${key}">
        <button type="button" class="wk-day__head${hcls}" data-goto="${key}">
          <span class="num">${Number(key.slice(4, 6))}/${Number(key.slice(6, 8))}</span>（${WD[i]}）
          ${info && info.off && info.name ? `<small>${shortName(info.name)}</small>` : (info && info.makeup ? "<small>補班</small>" : "")}
        </button>
        ${list.map(t => `<div class="wk-todo${isDone(t, key) ? " is-done" : ""}" data-id="${esc(t.id)}" data-key="${key}" draggable="${t.repeat === "none"}">
          <i style="background:${colorOf(t, COLORS.accent)}"></i>${iconHtml(t, "li-ic")}<span>${esc(t.text)}</span>
          ${t.repeat === "none" ? `<span class="wk-move"><button type="button" data-mv="-1" aria-label="移到前一天">◀</button><button type="button" data-mv="1" aria-label="移到後一天">▶</button></span>` : `<em>${repeatTag(t)}</em>`}
        </div>`).join("") || '<p class="wk-empty">－</p>'}
      </div>`;
    }).join("");
  }

  function shiftTodoDate(t, deltaDays) {
    const d = new Date(t.date.slice(0, 4), t.date.slice(4, 6) - 1, Number(t.date.slice(6, 8)) + deltaDays);
    t.date = keyOf(d);
    todoChanged();
  }

  $("#wv-prev").addEventListener("click", () => { weekStart.setDate(weekStart.getDate() - 7); renderWeek(); });
  $("#wv-next").addEventListener("click", () => { weekStart.setDate(weekStart.getDate() + 7); renderWeek(); });

  $("#wk-grid").addEventListener("click", e => {
    const go = e.target.closest("[data-goto]");
    const mv = e.target.closest("[data-mv]");
    if (mv) {
      const box = mv.closest(".wk-todo");
      const t = store.todos.find(x => String(x.id) === box.dataset.id);
      if (t) shiftTodoDate(t, Number(mv.dataset.mv));
    } else if (go) {
      selected = go.dataset.goto;
      curY = Number(selected.slice(0, 4)); curM = Number(selected.slice(4, 6));
      document.querySelector('input[name="calview"][value="month"]').checked = true;
      refresh();
    }
  });
  let dragId = null;
  $("#wk-grid").addEventListener("dragstart", e => {
    const box = e.target.closest(".wk-todo");
    if (!box) return;
    dragId = box.dataset.id;
    e.dataTransfer.effectAllowed = "move";
  });
  $("#wk-grid").addEventListener("dragover", e => {
    if (dragId && e.target.closest(".wk-day")) e.preventDefault();
  });
  $("#wk-grid").addEventListener("drop", e => {
    const day = e.target.closest(".wk-day");
    if (!day || !dragId) return;
    e.preventDefault();
    const t = store.todos.find(x => String(x.id) === dragId);
    dragId = null;
    if (t && t.repeat === "none" && t.date !== day.dataset.day) { t.date = day.dataset.day; todoChanged(); }
  });

  document.getElementById("year-form").addEventListener("change", () => { renderList(yearSel()); refresh(); });
  document.querySelectorAll('input[name="calview"]').forEach(r => r.addEventListener("change", refresh));

  $("#mv-prev").addEventListener("click", () => { curM--; if (curM < 1) { curM = 12; curY--; } renderMonth(); });
  $("#mv-next").addEventListener("click", () => { curM++; if (curM > 12) { curM = 1; curY++; } renderMonth(); });
  $("#btn-today").addEventListener("click", () => {
    curY = Number(TODAY.slice(0, 4)); curM = Number(TODAY.slice(4, 6)); selected = TODAY;
    document.querySelector('input[name="calview"][value="month"]').checked = true;
    refresh();
  });
  // 手機主按鈕「新增待辦」：非月檢視就切回月檢視、沒選日期就選今天，再捲到輸入框並聚焦
  $("#fab-todo").addEventListener("click", () => {
    const radio = document.querySelector('input[name="calview"][value="month"]');
    let changed = false;
    if (viewSel() !== "month") { radio.checked = true; changed = true; }
    if (!selected) {
      selected = TODAY;
      curY = Number(TODAY.slice(0, 4)); curM = Number(TODAY.slice(4, 6));
      changed = true;
    }
    if (changed) refresh();
    const el = $("#todo-text");
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  });
  $("#mv-grid").addEventListener("click", e => {
    const b = e.target.closest("[data-day]");
    if (!b) return;
    selected = b.dataset.day;
    renderMonth();
  });
  $("#cal").addEventListener("click", e => {
    const b = e.target.closest(".cal__mbtn");
    if (!b) return;
    curY = Number(b.dataset.year); curM = Number(b.dataset.month);
    document.querySelector('input[name="calview"][value="month"]').checked = true;
    refresh();
  });
  // ── 待辦畫面 ──
  const REPEAT_TAG = { daily: "每天", weekly: "每週", monthly: "每月", yearly: "每年" };
  function fmtKey(key) { return Number(key.slice(4, 6)) + "/" + Number(key.slice(6, 8)); }

  function editorHtml(t) {
    return `<div class="todo-editor">
      <label>備註<textarea data-f="note" rows="2" maxlength="200" placeholder="補充說明">${esc(t.note || "")}</textarea></label>
      <div class="todo-editor__row">
        <label>標籤<input data-f="tags" maxlength="60" placeholder="逗號分開，例：家裡,帳單" value="${esc((t.tags || []).join(","))}"></label>
        <label>小圖標<select data-f="icon">
          <option value="">無</option>
          ${Object.keys(ICONS).map(k => `<option value="${k}"${t.icon === k ? " selected" : ""}>${ICON_NAMES[k] || k}</option>`).join("")}
        </select></label>
        <label>優先順序<select data-f="pri">
          <option value="md"${!t.pri || t.pri === "md" ? " selected" : ""}>普通</option>
          <option value="hi"${t.pri === "hi" ? " selected" : ""}>高</option>
          <option value="lo"${t.pri === "lo" ? " selected" : ""}>低</option>
        </select></label>
      </div>
      <div class="todo-subs">
        <p>子任務</p>
        <ul>${(t.subs || []).map((s, i) => `<li><label><input type="checkbox" data-sub="${i}" ${s.done ? "checked" : ""}><span>${esc(s.text)}</span></label><button type="button" class="todo-del" data-subdel="${i}" aria-label="刪除子任務">✕</button></li>`).join("")}</ul>
        <form class="todo-subform"><input type="text" maxlength="40" placeholder="新增子任務" aria-label="子任務內容"><button type="submit" class="linkchip">加入</button></form>
      </div>
      <div class="calbar"><button type="button" class="linkchip todo-ics">下載提醒檔（.ics）</button>
      <span class="result-note">加進手機行事曆就會在當天 09:00 跳提醒${t.repeat !== "none" ? "（含重複規則）" : ""}。</span></div></div>`;
  }

  function icsEscape(s) { return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n"); }
  function icsEvent(t, stamp) {
    const rr = { daily: "FREQ=DAILY", weekly: "FREQ=WEEKLY", monthly: "FREQ=MONTHLY", yearly: "FREQ=YEARLY" }[t.repeat];
    return [
      "BEGIN:VEVENT",
      "UID:jdxs-" + t.id + "@jiangxinwenguan-collab.github.io",   // 只是識別碼，搬網域也不能改，不然重匯會變兩份
      "DTSTAMP:" + stamp,
      "DTSTART:" + t.date + "T090000",
      "DTEND:" + t.date + "T093000",
      rr ? "RRULE:" + rr : "",
      "SUMMARY:" + icsEscape(t.text),
      t.note ? "DESCRIPTION:" + icsEscape(t.note) : "",
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsEscape(t.text), "TRIGGER:-PT0M", "END:VALARM",
      "END:VEVENT",
    ].filter(Boolean);
  }
  function saveIcs(events, filename) {
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//jingdaxisuan//todo//ZH",
      "X-WR-CALNAME:生活小幫手待辦", ...events, "END:VCALENDAR"];
    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function downloadIcs(t) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    saveIcs(icsEvent(t, stamp), "提醒-" + t.text.slice(0, 12) + ".ics");
  }

  function todoItemHtml(t, occKey, showDate) {
    const subs = t.subs || [];
    const subsDone = subs.filter(s => s.done).length;
    const done = isDone(t, occKey);
    const editing = editId === t.id + "|" + occKey;   // 以「id＋那一天」辨識，重複待辦只展開被按的那一列
    return `<li class="todo-item${done ? " is-done" : ""}" data-id="${esc(t.id)}" data-key="${occKey}">
      <label><input type="checkbox" ${done ? "checked" : ""} aria-label="完成">
        <i style="background:${colorOf(t, COLORS.accent)}"></i>${iconHtml(t, "li-ic")}
        ${showDate ? `<span class="num" style="color:var(--color-muted)">${fmtKey(occKey)}</span>` : ""}
        ${own(PRI_TAG, t.pri) ? `<b class="todo-pri todo-pri--${t.pri}">${PRI_TAG[t.pri]}</b>` : ""}
        <span>${esc(t.text)}${(t.tags || []).map(g => `<small class="tagchip">${esc(g)}</small>`).join("")}</span></label>
      ${subs.length ? `<em class="num" title="子任務完成數">${subsDone}/${subs.length}</em>` : ""}
      ${t.note ? `<em title="${esc(t.note)}">備註</em>` : ""}
      ${t.repeat !== "none" ? `<em>${repeatTag(t)}${t.repeat === "daily" ? "" : " " + fmtKey(t.date)}</em>` : ""}
      <button type="button" class="todo-edit${editing ? " is-on" : ""}" aria-label="編輯詳情" aria-expanded="${editing}">✎</button>
      <button type="button" class="todo-del" aria-label="刪除">✕</button>
      ${editing ? editorHtml(t) : ""}</li>`;
  }

  function renderTodos() {
    if (!selected) { $("#todo-box").hidden = true; return; }
    $("#todo-box").hidden = false;
    $("#todo-title").textContent = fmtKey(selected) + " 的待辦";
    const list = todosFor(selected);
    $("#todo-list").innerHTML = list.length
      ? list.map(t => todoItemHtml(t, selected, false)).join("")
      : '<li class="result-note" style="padding:var(--space-2xs) 0">這天還沒有待辦，下面加一筆。</li>';
  }

  function renderAgenda() {
    const q = $("#todo-search").value.trim();
    const items = [];
    if (q) {
      for (const t of store.todos) {
        const blob = t.text + " " + (t.note || "") + " " + (t.tags || []).join(" ");
        if (blob.includes(q)) items.push({ key: t.date, t });
      }
    } else {
      const base = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
      for (let i = 0; i < 30; i++) {
        const d = new Date(base); d.setDate(base.getDate() + i);
        const key = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
        for (const t of todosFor(key)) if (!isDone(t, key) || t.repeat !== "none") items.push({ key, t });
      }
    }
    // 同一天內，優先高的排前面
    items.sort((a, b) => a.key.localeCompare(b.key) || (PRI_RANK[a.t.pri] ?? 1) - (PRI_RANK[b.t.pri] ?? 1));
    $("#agenda").innerHTML = items.length
      ? items.map(x => todoItemHtml(x.t, x.key, true)).join("")
      : `<li class="result-note" style="padding:var(--space-2xs) 0">${q ? "找不到符合的待辦。" : "接下來 30 天沒有待辦。點上面月曆的日期就能新增。"}</li>`;

    // 備份提醒
    const n = store.todos.length;
    const warn = $("#backup-warn");
    const days = store.lastBackup ? Math.floor((Date.now() - store.lastBackup) / 864e5) : null;
    $("#backup-note").textContent = store.lastBackup ? "上次備份：" + new Date(store.lastBackup).toLocaleDateString("zh-TW") : "還沒備份過";
    if (n > 0 && !localStorage.getItem("jdxs_base_" + LS_KEY) && (days === null || days > 30)) {   // 已同步到帳號就不用催備份
      warn.hidden = false;
      warn.textContent = days === null
        ? `你有 ${n} 筆待辦還沒備份過，建議按下面的「匯出備份」存一份。`
        : `距離上次備份已 ${days} 天，建議再匯出一份。`;
    } else warn.hidden = true;
  }

  function todoChanged() {
    saveStore(); renderTodos(); renderAgenda(); renderHabits();
    if (viewSel() === "week") renderWeek(); else if (viewSel() === "month") renderMonth();
  }

  function handleListClick(e) {
    const li = e.target.closest(".todo-item");
    if (!li) return;
    const t = store.todos.find(x => String(x.id) === li.dataset.id);
    if (!t) return;
    const subdel = e.target.closest("[data-subdel]");
    if (subdel) {                                           // 刪子任務（在刪整筆之前判斷）
      t.subs.splice(Number(subdel.dataset.subdel), 1);
      todoChanged();
    } else if (e.target.closest(".todo-ics")) {             // 單筆提醒檔
      downloadIcs(t);
    } else if (e.target.closest(".todo-edit")) {            // 展開／收合編輯面板
      const ek = t.id + "|" + li.dataset.key;
      editId = editId === ek ? null : ek;
      renderTodos(); renderAgenda();
    } else if (e.target.closest(".todo-del")) {
      if (!confirm("刪除「" + t.text + "」？" + (t.repeat !== "none" ? "（整個重複系列都會刪）" : ""))) return;
      if (editId && editId.startsWith(t.id + "|")) editId = null;
      store.todos = store.todos.filter(x => x !== t);
      for (const k of Object.keys(store.checks)) if (k.startsWith(t.id + ":")) delete store.checks[k];
      todoChanged();
    } else if (e.target.matches("input[data-sub]")) {       // 勾子任務
      t.subs[Number(e.target.dataset.sub)].done = e.target.checked;
      saveStore(); renderTodos(); renderAgenda();
    } else if (e.target.matches('input[type="checkbox"]')) {
      setDone(t, li.dataset.key, e.target.checked);
      todoChanged();
    }
  }
  function handleListChange(e) {
    const f = e.target.dataset.f;
    if (!f) return;
    const li = e.target.closest(".todo-item");
    const t = li && store.todos.find(x => String(x.id) === li.dataset.id);
    if (!t) return;
    if (f === "note") t.note = e.target.value.trim();
    if (f === "tags") t.tags = e.target.value.split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean).slice(0, 5);
    if (f === "pri") t.pri = e.target.value;
    if (f === "icon") t.icon = e.target.value;
    saveStore(); renderTodos(); renderAgenda();
    if (f === "icon") refresh();
  }
  function handleListSubmit(e) {
    const form = e.target.closest(".todo-subform");
    if (!form) return;
    e.preventDefault();
    const li = form.closest(".todo-item");
    const t = li && store.todos.find(x => String(x.id) === li.dataset.id);
    if (!t) return;
    const v = form.querySelector("input").value.trim();
    if (!v) return;
    (t.subs = t.subs || []).push({ text: v, done: false });
    saveStore(); renderTodos(); renderAgenda();
  }
  for (const id of ["#todo-list", "#agenda"]) {
    $(id).addEventListener("click", handleListClick);
    $(id).addEventListener("change", handleListChange);
    $(id).addEventListener("submit", handleListSubmit);
  }

  $("#todo-form").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("#todo-text").value.trim();
    if (!text || !selected) return;
    store.todos.push({
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      date: selected, text,
      color: document.querySelector('input[name="todocolor"]:checked').value,
      icon: (document.querySelector('input[name="todoicon"]:checked') || {}).value || "",
      repeat: $("#todo-repeat").value,
      pri: $("#todo-pri").value,
      tags: $("#todo-tags").value.split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean).slice(0, 5),
      note: "", subs: [],
      done: false,
    });
    $("#todo-text").value = "";
    $("#todo-tags").value = "";
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e2) {}
    todoChanged();
  });

  $("#todo-search").addEventListener("input", renderAgenda);

  // ── 快速輸入：中文日期語法 ──
  const WD_CH = { "日": 0, "天": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6 };
  function nextWeekday(wd) {
    const base = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
    let add = (wd - base.getDay() + 7) % 7;
    if (add === 0) add = 7;                            // 「週五」在週五當天指下一個週五
    base.setDate(base.getDate() + add);
    return base;
  }
  function parseQuick(raw) {
    let s = raw.trim();
    if (!s) return null;
    const out = { repeat: "none", pri: "md", tags: [] };
    s = s.replace(/#([^\s#!]{1,10})/g, (_, g) => { out.tags.push(g); return " "; });
    s = s.replace(/[!！]高/g, () => { out.pri = "hi"; return " "; });
    s = s.replace(/[!！]低/g, () => { out.pri = "lo"; return " "; });
    const base = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
    let date = null;
    const rules = [
      [/每天/, () => { out.repeat = "daily"; date = new Date(base); }],
      [/每(?:週|周|星期|禮拜)([日一二三四五六天])/, m => { out.repeat = "weekly"; date = nextWeekday(WD_CH[m[1]]); }],
      [/每月\s?(\d{1,2})\s?[號日]/, m => {
        out.repeat = "monthly";
        const dd = Number(m[1]);
        // 從最近一個「有這一天」的月份開始（例如 2 月打「每月 30 號」就從 3/30 起算）
        for (let k = base.getDate() > dd ? 1 : 0, n = 0; n < 3; k++, n++) {
          date = new Date(base.getFullYear(), base.getMonth() + k, dd);
          if (date.getDate() === dd) break;
        }
        if (dd < 1 || dd > 31 || date.getDate() !== dd) out.bad = true;
      }],
      [/每年\s?(\d{1,2})\s?月\s?(\d{1,2})\s?[日號]?/, m => {
        out.repeat = "yearly";
        const mo = Number(m[1]), dd = Number(m[2]);
        date = new Date(base.getFullYear(), mo - 1, dd);
        if (date.getMonth() !== mo - 1 || date.getDate() !== dd) out.bad = true;   // 沒有這一天（如 2/30）
        if (date < base) date.setFullYear(date.getFullYear() + 1);
      }],
      [/今天/, () => { date = new Date(base); }],
      [/明天/, () => { date = new Date(base); date.setDate(date.getDate() + 1); }],
      [/後天/, () => { date = new Date(base); date.setDate(date.getDate() + 2); }],
      [/下(?:週|周|星期|禮拜)([日一二三四五六天])/, m => {
        date = new Date(base);
        date.setDate(date.getDate() + (7 - date.getDay()) + WD_CH[m[1]]);   // 下週日起算
      }],
      [/(?:週|周|星期|禮拜)([日一二三四五六天])/, m => { date = nextWeekday(WD_CH[m[1]]); }],
      [/(\d{1,2})\s?月\s?(\d{1,2})\s?[日號]/, m => {
        const mo = Number(m[1]), dd = Number(m[2]);
        date = new Date(base.getFullYear(), mo - 1, dd);
        if (date.getMonth() !== mo - 1 || date.getDate() !== dd) out.bad = true;
        if (date < base) date.setFullYear(date.getFullYear() + 1);
      }],
      [/(\d{1,2})\/(\d{1,2})/, m => {                     // 只收「/」，不收「.」（3.5 公斤不是 3 月 5 日）
        const mo = Number(m[1]), dd = Number(m[2]);
        date = new Date(base.getFullYear(), mo - 1, dd);
        if (date.getMonth() !== mo - 1 || date.getDate() !== dd) out.bad = true;
        if (date < base) date.setFullYear(date.getFullYear() + 1);
      }],
    ];
    for (const [re, fn] of rules) {
      const m = s.match(re);
      if (m) { fn(m); s = s.replace(re, " "); break; }
    }
    if (!date) date = new Date(base);                   // 沒寫日期＝今天
    out.date = keyOf(date);
    out.text = s.replace(/\s+/g, " ").trim();
    if (!out.text) return null;
    return out;
  }
  function quickPreview() {
    const p = parseQuick($("#qa-text").value);
    const el = $("#qa-preview");
    if (!p) {
      el.textContent = "看得懂的寫法：今天、明天、後天、週五、下週三、12/25、每天、每週一、每月5號、每年2月14日；「#標籤」加標籤、「!高」「!低」設優先。";
      return;
    }
    if (p.bad) { el.textContent = "沒有這一天，請改日期。"; return; }
    el.textContent = "會加成：" + (p.repeat !== "none" ? REPEAT_TAG[p.repeat] + (p.repeat === "daily" ? "" : "，從 " + window.fmtDate(p.date) + " 起") : window.fmtDate(p.date)) +
      "「" + p.text + "」" + (PRI_TAG[p.pri] ? "（優先：" + PRI_TAG[p.pri] + "）" : "") +
      (p.tags.length ? "，標籤：" + p.tags.join("、") : "");
  }
  $("#qa-text").addEventListener("input", quickPreview);
  $("#qa-form").addEventListener("submit", e => {
    e.preventDefault();
    const p = parseQuick($("#qa-text").value);
    if (!p || p.bad) return;
    store.todos.push({
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      date: p.date, text: p.text, color: "accent", repeat: p.repeat,
      pri: p.pri, tags: p.tags, note: "", subs: [], done: false,
    });
    $("#qa-text").value = "";
    quickPreview();
    $("#qa-preview").textContent = "已加到 " + fmtKey(p.date) + (p.repeat !== "none" ? "（" + REPEAT_TAG[p.repeat] + "）" : "");   // 下次輸入時由 quickPreview 蓋掉
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e2) {}
    todoChanged();
  });

  // ── 習慣追蹤（所有重複待辦，最近 28 天） ──
  function renderHabits() {
    const habits = store.todos.filter(t => t.repeat !== "none");
    $("#habit-sec").hidden = !habits.length;
    if (!habits.length) return;
    const base = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
    $("#habit-list").innerHTML = habits.map(t => {
      const cells = [];
      let due = 0, hit = 0;
      for (let i = 27; i >= 0; i--) {
        const d = new Date(base); d.setDate(base.getDate() - i);
        const key = keyOf(d);
        if (!occursOn(t, key)) { cells.push('<i class="hb hb--na"></i>'); continue; }
        due++;
        const ok = !!store.checks[t.id + ":" + key];
        if (ok) hit++;
        cells.push(`<i class="hb${ok ? " hb--ok" : ""}" title="${window.fmtDate(key)}${ok ? " 有勾" : " 沒勾"}"></i>`);
      }
      // 連續天數：從今天往回算連續有勾的應做日
      let streak = 0;
      for (let i = 0; i < 365; i++) {
        const d = new Date(base); d.setDate(base.getDate() - i);
        const key = keyOf(d);
        if (!occursOn(t, key)) continue;
        if (store.checks[t.id + ":" + key]) streak++;
        else { if (i === 0) continue; break; }          // 今天還沒勾不中斷
      }
      return `<div class="habit">
        <span class="habit__name"><i style="background:${colorOf(t, COLORS.accent)}"></i>${esc(t.text)}<em>${repeatTag(t)}</em></span>
        <span class="habit__dots">${cells.join("")}</span>
        <span class="habit__stat num">連續 ${streak} 次，28 天內 ${hit}/${due}</span>
      </div>`;
    }).join("");
  }

  // ── 提醒 ──
  function todayUndone() {
    return todosFor(TODAY).filter(t => !isDone(t, TODAY));
  }
  function updateNotifyUi() {
    const btn = $("#notify-btn"), note = $("#notify-note");
    if (!("Notification" in window)) { btn.disabled = true; note.textContent = "這個瀏覽器不支援通知。"; return; }
    if (Notification.permission === "granted" && store.notify) { btn.disabled = true; note.textContent = "已開啟：打開這一頁會通知今天還沒完成的待辦。"; }
    else if (Notification.permission === "denied") { btn.disabled = true; note.textContent = "通知被瀏覽器封鎖了，要在網址列左邊的網站設定裡解除。"; }
  }
  $("#notify-btn").addEventListener("click", async () => {
    if (!("Notification" in window)) return;
    const p = await Notification.requestPermission();
    if (p === "granted") { store.notify = true; saveStore(); notifyToday(); }
    updateNotifyUi();
  });
  function notifyToday() {
    if (!("Notification" in window) || Notification.permission !== "granted" || !store.notify) return;
    const list = todayUndone();
    if (!list.length) return;
    try {
      new Notification("今天還有 " + list.length + " 件待辦", { body: list.slice(0, 5).map(t => "・" + t.text).join("\n"), tag: "jdxs-today" });
    } catch (e) { /* 部分環境建構子不可用就算了 */ }
  }
  updateNotifyUi();
  if (document.prerendering) document.addEventListener("prerenderingchange", notifyToday, { once: true }); else notifyToday();   // 預載時不跳通知

  // ── 儲存的搜尋 ──
  function renderFilters() {
    $("#filter-chips").innerHTML = store.filters.map((f, i) =>
      `<span class="filterchip"><button type="button" data-apply="${i}">${esc(f)}</button><button type="button" data-fdel="${i}" aria-label="刪除儲存的搜尋 ${esc(f)}">✕</button></span>`).join("");
  }
  $("#filter-save").addEventListener("click", () => {
    const q = $("#todo-search").value.trim();
    if (!q) { alert("先在搜尋框輸入關鍵字，再按「儲存這個搜尋」。"); return; }
    if (!store.filters.includes(q)) {
      store.filters.push(q);
      saveStore(); renderFilters();
    }
  });
  $("#filter-chips").addEventListener("click", e => {
    const del = e.target.closest("[data-fdel]");
    if (del) { store.filters.splice(Number(del.dataset.fdel), 1); saveStore(); renderFilters(); return; }
    const ap = e.target.closest("[data-apply]");
    if (ap) { $("#todo-search").value = store.filters[Number(ap.dataset.apply)]; renderAgenda(); }
  });
  renderFilters();

  $("#todo-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), todos: store.todos, filters: store.filters, checks: store.checks }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "生活小幫手-待辦備份-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
    store.lastBackup = Date.now();
    saveStore(); renderAgenda();
  });

  // 一筆待辦逐欄檢查（匯入、載入共用）：不合格回 null。
  // 匯入（onLoad 為 false）：照固定欄位重建、編號不合格或重複就換新。
  // 載入（onLoad 為 true）：只留原有的欄位、照原本的欄位順序、不改編號，正常資料洗完內容不變。
  function cleanTodo(t, i, ids, onLoad) {
    const TODO_KEYS = ["id", "date", "text", "color", "icon", "repeat", "pri", "tags", "note", "subs", "done"];
    if (!t || typeof t !== "object" || Array.isArray(t)) return null;
    if (typeof t.date !== "string" || !/^\d{8}$/.test(t.date)) return null;
    const dt = new Date(t.date.slice(0, 4), t.date.slice(4, 6) - 1, t.date.slice(6, 8));
    if (dt.getFullYear() + pad2(dt.getMonth() + 1) + pad2(dt.getDate()) !== t.date) return null;   // 月日不存在（如 20260230）
    if (t.text == null || typeof t.text === "object") return null;
    const text = (onLoad ? String(t.text) : String(t.text).trim()).slice(0, 80);   // 快速輸入框最多 80 字
    if (!text.trim()) return null;
    let id;
    if (onLoad) id = typeof t.id === "string" || Number.isFinite(t.id) ? t.id : undefined;
    else {
      id = t.id == null || typeof t.id === "object" ? "" : String(t.id);
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || ids.has(id)) id = Date.now() + "" + i + Math.floor(Math.random() * 100000);
      ids.add(id);
    }
    const REPEATS = ["none", "daily", "weekly", "monthly", "yearly"];
    const strs = a => (Array.isArray(a) ? a : []).filter(s => typeof s === "string");
    const v = {
      id, date: t.date, text,
      color: own(COLORS, t.color) ? t.color : "accent",
      icon: typeof t.icon === "string" && (own(ICONS, t.icon) || (onLoad && /^[A-Za-z0-9_-]{1,30}$/.test(t.icon) && !(t.icon in Object.prototype))) ? t.icon : "",
      repeat: REPEATS.includes(t.repeat) ? t.repeat : "none",
      pri: own(PRI_RANK, t.pri) ? t.pri : "md",
      tags: strs(t.tags).map(s => s.trim().slice(0, 60)).filter(Boolean).slice(0, 40),
      note: t.note == null || typeof t.note === "object" ? "" : String(t.note).slice(0, 200),
      subs: (Array.isArray(t.subs) ? t.subs : []).filter(s => s && typeof s === "object" && s.text != null && typeof s.text !== "object")
        .map(s => ({ text: String(s.text).slice(0, 40), done: !!s.done })),
      done: !!t.done,
    };
    if (!onLoad) return Object.fromEntries(TODO_KEYS.map(k => [k, v[k]]));
    const out = {};
    for (const k of Object.keys(t)) if (own(v, k) && v[k] !== undefined) out[k] = v[k];
    return out;
  }

  $("#todo-import").addEventListener("change", e => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(reader.result);
        const todos = Array.isArray(d) ? d : d && d.todos;
        if (!Array.isArray(todos)) throw new Error("格式不對");
        if (!confirm("匯入 " + todos.length + " 筆待辦，並取代現有的 " + store.todos.length + " 筆？帳號裡的也會一起換掉（無法復原）。")) return;
        // 逐筆重建，只留格式合格的
        const ids = new Set(), clean = [];
        todos.forEach((t, i) => {
          const c = cleanTodo(t, i, ids);
          if (c) clean.push(c);
        });
        const skipped = todos.length - clean.length;
        store.todos = clean;
        if (d && !Array.isArray(d) && Array.isArray(d.filters)) store.filters = d.filters.filter(f => typeof f === "string");
        if (d && !Array.isArray(d) && d.checks && typeof d.checks === "object" && !Array.isArray(d.checks)) {
          const ck = {};
          for (const k of Object.keys(d.checks)) if (/^.+:\d{8}$/.test(k) && d.checks[k]) ck[k] = 1;
          store.checks = ck;
        }
        renderFilters();
        todoChanged();
        if (skipped) alert("匯入完成，略過 " + skipped + " 筆格式不對的。");
      } catch (err) {
        alert("讀不懂這個備份檔：" + err.message);
      } finally {
        e.target.value = "";
      }
    };
    reader.readAsText(f);
  });

  // ── 整批匯到手機行事曆（.ics）／從行事曆檔匯入 ──
  $("#ics-export").addEventListener("click", () => {
    const todos = store.todos.filter(t => t.repeat !== "none" || !t.done);   // 已完成的一次性待辦不用再提醒
    if (!todos.length) { alert("沒有可匯出的待辦（已完成的一次性待辦不會匯出）。"); return; }
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    saveIcs(todos.flatMap(t => icsEvent(t, stamp)), "生活小幫手-待辦-" + new Date().toISOString().slice(0, 10) + ".ics");
  });

  function parseIcs(text) {
    // 摺行展開（下一行以空白開頭＝接續）
    const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
    const out = [];
    let ev = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (line === "BEGIN:VEVENT") { ev = {}; continue; }
      if (line === "END:VEVENT") { if (ev && ev.SUMMARY && ev.DTSTART) out.push(ev); ev = null; continue; }
      if (!ev) continue;
      const i = line.indexOf(":");
      if (i < 0) continue;
      const key = line.slice(0, i).split(";")[0].toUpperCase();
      const val = line.slice(i + 1);
      if (["SUMMARY", "DTSTART", "RRULE", "DESCRIPTION"].includes(key) && !(key in ev)) ev[key] = val;
    }
    return out.map(e => {
      const m = e.DTSTART.match(/(\d{8})/);
      if (!m) return null;
      const un = s => s.replace(/\\n/g, "\n").replace(/\\([;,\\])/g, "$1");
      const freq = (e.RRULE || "").match(/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)/i);
      const repeat = freq ? { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" }[freq[1].toUpperCase()] : "none";
      return { date: m[1], text: un(e.SUMMARY).slice(0, 60), note: e.DESCRIPTION ? un(e.DESCRIPTION).slice(0, 200) : "", repeat };
    }).filter(Boolean);
  }

  // 新增表單的小圖標選擇列（圖示定義在 common.js）
  $("#todo-icons").innerHTML =
    `<label class="key key--ic"><input type="radio" name="todoicon" value="" checked><span title="不用小圖標">無</span></label>` +
    Object.keys(ICONS).map(k =>
      `<label class="key key--ic"><input type="radio" name="todoicon" value="${k}"><span title="${ICON_NAMES[k] || k}">${ICONS[k]}</span></label>`).join("");

  // iPhone：把 iCloud 公開行事曆的 webcal:// 連結換成可下載的 https 連結
  const wcIn = $("#webcal-in"), wcOut = $("#webcal-out");
  if (wcIn) wcIn.addEventListener("input", () => {
    const v = wcIn.value.trim();
    if (/^webcal:\/\//i.test(v)) { wcOut.href = "https://" + v.slice(9); wcOut.hidden = false; }
    else wcOut.hidden = true;
  });

  $("#ics-import").addEventListener("change", e => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const evs = parseIcs(String(reader.result));
      if (!evs.length) { alert("這個 .ics 檔裡沒有讀得懂的行程。"); e.target.value = ""; return; }
      if (!confirm("讀到 " + evs.length + " 筆行程，加入待辦（不會取代現有的）？")) { e.target.value = ""; return; }
      for (const ev of evs) {
        // 同日同內容已存在就跳過，重複匯入不會灌爆
        if (store.todos.some(t => t.date === ev.date && t.text === ev.text && t.repeat === ev.repeat)) continue;
        store.todos.push({
          id: Date.now() + "" + Math.floor(Math.random() * 100000),
          date: ev.date, text: ev.text, color: "accent-2", repeat: ev.repeat,
          pri: "md", tags: [], note: ev.note, subs: [], done: false,
        });
      }
      e.target.value = "";
      todoChanged();
    };
    reader.readAsText(f);
  });

  // 點日期時同步更新待辦區（掛在原本的點擊處理之後）
  $("#mv-grid").addEventListener("click", e => { if (e.target.closest("[data-day]")) { renderTodos(); } });

  const _refresh = refresh;
  refresh = function () { _refresh(); renderTodos(); renderAgenda(); renderHabits(); };

  renderList(yearSel());
  refresh();
})();

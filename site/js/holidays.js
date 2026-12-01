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

  // ── 待辦（存 localStorage，只在這台裝置） ──
  const LS_KEY = "jdxs_todos_v1";
  function loadStore() {
    try {
      const d = JSON.parse(localStorage.getItem(LS_KEY));
      if (d && Array.isArray(d.todos)) return d;
    } catch (e) { /* 讀不到就當空 */ }
    return { todos: [], lastBackup: null };
  }
  function saveStore() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) { /* 存不進去（無痕等）就算了 */ }
  }
  let store = loadStore();
  const COLORS = { "accent": "var(--color-accent)", "accent-2": "var(--color-accent-2)", "mint": "var(--color-mint-deep)", "accent-3": "var(--color-accent-3)", "kraft": "var(--color-kraft)" };

  function occursOn(t, key) {
    if (t.repeat === "monthly") return t.date.slice(6, 8) === key.slice(6, 8) && key >= t.date;
    if (t.repeat === "yearly") return t.date.slice(4, 8) === key.slice(4, 8) && key >= t.date;
    return t.date === key;
  }
  function todosFor(key) { return store.todos.filter(t => occursOn(t, key)); }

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
      const dts = todosFor(key).slice(0, 3).map(t => `<i style="background:${COLORS[t.color] || COLORS.accent}"></i>`).join("");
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
    $("#cal").hidden = v !== "year";
    if (v === "month") renderMonth();
    else renderYear(yearSel());
    $("#cal-title").textContent = (v === "month" ? "行事曆" : yearSel() + " 年行事曆") + "（依政府行政機關辦公日曆表）";
  }

  document.getElementById("year-form").addEventListener("change", () => { renderList(yearSel()); refresh(); });
  document.querySelectorAll('input[name="calview"]').forEach(r => r.addEventListener("change", refresh));

  $("#mv-prev").addEventListener("click", () => { curM--; if (curM < 1) { curM = 12; curY--; } renderMonth(); });
  $("#mv-next").addEventListener("click", () => { curM++; if (curM > 12) { curM = 1; curY++; } renderMonth(); });
  $("#btn-today").addEventListener("click", () => {
    curY = Number(TODAY.slice(0, 4)); curM = Number(TODAY.slice(4, 6)); selected = TODAY;
    document.querySelector('input[name="calview"][value="month"]').checked = true;
    refresh();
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
  const REPEAT_TAG = { monthly: "每月", yearly: "每年" };
  function fmtKey(key) { return Number(key.slice(4, 6)) + "/" + Number(key.slice(6, 8)); }

  function todoItemHtml(t, dateKey) {
    return `<li class="todo-item${t.done ? " is-done" : ""}" data-id="${t.id}">
      <label><input type="checkbox" ${t.done ? "checked" : ""} aria-label="完成">
        <i style="background:${COLORS[t.color] || COLORS.accent}"></i>
        <span>${t.text}</span></label>
      ${t.repeat !== "none" ? `<em>${REPEAT_TAG[t.repeat]} ${fmtKey(t.date)}</em>` : (dateKey ? `<em class="num">${fmtKey(t.date)}</em>` : "")}
      <button type="button" class="todo-del" aria-label="刪除">✕</button></li>`;
  }

  function renderTodos() {
    if (!selected) { $("#todo-box").hidden = true; return; }
    $("#todo-box").hidden = false;
    $("#todo-title").textContent = fmtKey(selected) + " 的待辦";
    const list = todosFor(selected);
    $("#todo-list").innerHTML = list.length
      ? list.map(t => todoItemHtml(t)).join("")
      : '<li class="result-note" style="padding:var(--space-2xs) 0">這天還沒有待辦，下面加一筆。</li>';
  }

  function renderAgenda() {
    const q = $("#todo-search").value.trim();
    const items = [];
    if (q) {
      for (const t of store.todos) {
        if (t.text.includes(q)) items.push({ key: t.date, t });
      }
      items.sort((a, b) => a.key.localeCompare(b.key));
    } else {
      const base = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
      for (let i = 0; i < 30; i++) {
        const d = new Date(base); d.setDate(base.getDate() + i);
        const key = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
        for (const t of todosFor(key)) if (!t.done || t.repeat !== "none") items.push({ key, t });
      }
    }
    $("#agenda").innerHTML = items.length
      ? items.map(x => `<li class="todo-item${x.t.done ? " is-done" : ""}" data-id="${x.t.id}">
          <label><input type="checkbox" ${x.t.done ? "checked" : ""} aria-label="完成">
            <i style="background:${COLORS[x.t.color] || COLORS.accent}"></i>
            <span class="num" style="color:var(--color-muted)">${fmtKey(x.key)}</span>
            <span>${x.t.text}</span></label>
          ${x.t.repeat !== "none" ? `<em>${REPEAT_TAG[x.t.repeat]}</em>` : ""}
          <button type="button" class="todo-del" aria-label="刪除">✕</button></li>`).join("")
      : `<li class="result-note" style="padding:var(--space-2xs) 0">${q ? "找不到符合的待辦。" : "接下來 30 天沒有待辦。點上面月曆的日期就能新增。"}</li>`;

    // 備份提醒
    const n = store.todos.length;
    const warn = $("#backup-warn");
    const days = store.lastBackup ? Math.floor((Date.now() - store.lastBackup) / 864e5) : null;
    $("#backup-note").textContent = store.lastBackup ? "上次備份：" + new Date(store.lastBackup).toLocaleDateString("zh-TW") : "還沒備份過";
    if (n > 0 && (days === null || days > 30)) {
      warn.hidden = false;
      warn.textContent = days === null
        ? `你有 ${n} 筆待辦還沒備份過，建議按下面的「匯出備份」存一份。`
        : `距離上次備份已 ${days} 天，建議再匯出一份。`;
    } else warn.hidden = true;
  }

  function todoChanged() { saveStore(); renderMonth(); renderTodos(); renderAgenda(); }

  function handleListClick(e) {
    const li = e.target.closest(".todo-item");
    if (!li) return;
    const t = store.todos.find(x => String(x.id) === li.dataset.id);
    if (!t) return;
    if (e.target.closest(".todo-del")) {
      if (!confirm("刪除「" + t.text + "」？" + (t.repeat !== "none" ? "（整個重複系列都會刪）" : ""))) return;
      store.todos = store.todos.filter(x => x !== t);
      todoChanged();
    } else if (e.target.matches('input[type="checkbox"]')) {
      t.done = e.target.checked;
      todoChanged();
    }
  }
  $("#todo-list").addEventListener("click", handleListClick);
  $("#agenda").addEventListener("click", handleListClick);

  $("#todo-form").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("#todo-text").value.trim();
    if (!text || !selected) return;
    store.todos.push({
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      date: selected, text,
      color: document.querySelector('input[name="todocolor"]:checked').value,
      repeat: $("#todo-repeat").value,
      done: false,
    });
    $("#todo-text").value = "";
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e2) {}
    todoChanged();
  });

  $("#todo-search").addEventListener("input", renderAgenda);

  $("#todo-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), todos: store.todos }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "精打細算-待辦備份-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
    store.lastBackup = Date.now();
    saveStore(); renderAgenda();
  });

  $("#todo-import").addEventListener("change", e => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(reader.result);
        const todos = Array.isArray(d) ? d : d.todos;
        if (!Array.isArray(todos)) throw new Error("格式不對");
        if (!confirm("匯入 " + todos.length + " 筆待辦，並取代現有的 " + store.todos.length + " 筆？")) return;
        store.todos = todos.filter(t => t && t.date && t.text);
        todoChanged();
      } catch (err) {
        alert("讀不懂這個備份檔：" + err.message);
      }
      e.target.value = "";
    };
    reader.readAsText(f);
  });

  // 點日期時同步更新待辦區（掛在原本的點擊處理之後）
  $("#mv-grid").addEventListener("click", e => { if (e.target.closest("[data-day]")) { renderTodos(); } });

  const _refresh = refresh;
  refresh = function () { _refresh(); renderTodos(); renderAgenda(); };

  renderList(yearSel());
  refresh();
})();

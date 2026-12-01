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
      cells += `<button type="button" class="${cls}" data-day="${key}" aria-label="${curM}月${dd}日，${state}">
        <span class="num">${dd}</span>${label ? `<small>${label}</small>` : ""}</button>`;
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
      html += `<div class="cal__month"><h3><button type="button" class="cal__mbtn" data-month="${m}" data-year="${year}">${m} 月</button></h3><div class="cal__grid">${cells}</div></div>`;
    }
    calEl.innerHTML = html;
  }

  // ── .ics 匯出：節日、補假與補班日（連續同名合併成一個事件） ──
  function buildIcs() {
    const evs = [];
    let i = 0;
    while (i < ALL.length) {
      const d = ALL[i];
      const info = dayInfo(d.d);
      let name = null;
      if (info && info.off && info.name) name = info.name;
      else if (info && info.makeup) name = "補班日（要上班）";
      if (!name) { i++; continue; }
      let j = i;
      while (j + 1 < ALL.length) {
        const n2 = ALL[j + 1];
        const i2 = dayInfo(n2.d);
        const name2 = i2 && i2.off && i2.name ? i2.name : (i2 && i2.makeup ? "補班日（要上班）" : null);
        if (name2 !== name) break;
        j++;
      }
      const startD = ALL[i].d;
      const endD = ALL[j].d;
      const end = new Date(endD.slice(0, 4), endD.slice(4, 6) - 1, Number(endD.slice(6, 8)) + 1);
      const endKey = end.getFullYear() + pad2(end.getMonth() + 1) + pad2(end.getDate());
      evs.push(["BEGIN:VEVENT", `UID:${startD}-holiday@jing-da-xi-suan`, `DTSTART;VALUE=DATE:${startD}`,
        `DTEND;VALUE=DATE:${endKey}`, `SUMMARY:${name}`, "END:VEVENT"].join("\r\n"));
      i = j + 1;
    }
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//jing-da-xi-suan//holidays//ZH",
      `X-WR-CALNAME:台灣國定假日 ${YEARS.join("-")}`, evs.join("\r\n"), "END:VCALENDAR"].join("\r\n");
  }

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
  $("#btn-ics").addEventListener("click", () => {
    const blob = new Blob([buildIcs()], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "台灣國定假日-" + YEARS.join("-") + ".ics";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  renderList(yearSel());
  refresh();
})();

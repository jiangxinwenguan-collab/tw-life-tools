/* 連假攻略：從辦公日曆表推算連假與請假建議 */
(function () {
  "use strict";
  const D = window.DATA_HOLIDAYS;
  if (!D) return;

  // 兩年併成一條時間軸，跨年連假與請假建議才算得準
  const ALL = Object.keys(D.years).sort().flatMap(y => D.years[y]);

  function fmtRange(run) {
    return window.fmtDate(run[0].d) + "–" + window.fmtDate(run[run.length - 1].d);
  }

  // 在 ALL 裡找出所有放假 run 的起訖索引
  const runs = [];
  let start = -1;
  ALL.forEach((d, i) => {
    if (d.off && start < 0) start = i;
    if (!d.off && start >= 0) { runs.push([start, i - 1]); start = -1; }
  });
  if (start >= 0) runs.push([start, ALL.length - 1]);

  // 請假建議：和前/後一個放假 run 之間只隔 1–2 個上班日時，建議補上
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

  const list = document.getElementById("streak-list");
  const title = document.getElementById("list-title");
  const calEl = document.getElementById("cal");
  const calTitle = document.getElementById("cal-title");

  // 整年行事曆：放假塗薄荷綠、節日加深、週末補班標框
  function renderCalendar(year) {
    const days = D.years[year];
    const byDate = {};
    for (const d of days) byDate[d.d] = d;
    const WD = ["日", "一", "二", "三", "四", "五", "六"];
    let html = "";
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      const first = new Date(Number(year), m - 1, 1);
      const nDays = new Date(Number(year), m, 0).getDate();
      let cells = WD.map(w => `<span class="wd">${w}</span>`).join("");
      cells += '<span class="cal__d"></span>'.repeat(first.getDay());
      for (let dd = 1; dd <= nDays; dd++) {
        const key = year + mm + String(dd).padStart(2, "0");
        const d = byDate[key];
        const wday = new Date(Number(year), m - 1, dd).getDay();
        let cls = "cal__d", tip = "";
        if (d && d.off) {
          cls += d.n ? " cal__d--name" : " cal__d--off";
          if (d.n) tip = d.n;
        } else if (wday === 0 || wday === 6) {
          cls += " cal__d--makeup";             // 週末卻要上班＝補班
          tip = "補班日";
        }
        cells += `<span class="${cls}"${tip ? ` title="${tip}"` : ""}>${dd}</span>`;
      }
      html += `<div class="cal__month"><h3>${m} 月</h3><div class="cal__grid">${cells}</div></div>`;
    }
    calEl.innerHTML = html;
    calTitle.textContent = year + " 年行事曆（依政府行政機關辦公日曆表）";
  }

  function render() {
    const year = document.querySelector('input[name="year"]:checked').value;
    const items = [];
    runs.forEach(([s, e], i) => {
      if (e - s + 1 < 3) return;
      if (!ALL[s].d.startsWith(year)) return;
      items.push({ run: ALL.slice(s, e + 1), tips: tips(i) });
    });
    renderCalendar(year);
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

  document.getElementById("year-form").addEventListener("change", render);
  render();
})();

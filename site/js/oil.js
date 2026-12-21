/* 油價：本週牌價、單油品走勢（SVG 線圖＋游標提示）、最近調價表 */
(function () {
  "use strict";
  const D = window.DATA_OIL;
  if (!D) return;

  const NAMES = { "92": "92 無鉛", "95": "95 無鉛", "98": "98 無鉛", diesel: "超級柴油" };
  const $ = s => document.querySelector(s);

  // 生效日
  const r = D.effective_roc;
  $("#effective").textContent = "牌價生效 " + (Number(r.slice(0, 3)) + 1911) + "/" + Number(r.slice(3, 5)) + "/" + Number(r.slice(5, 7)) + "。";

  // 本週牌價
  $("#price-grid").innerHTML = Object.keys(NAMES).map(k => `
    <div class="today__cell">
      <p class="what">${NAMES[k]}</p>
      <p class="figure">${D.current[k].toFixed(1)}<small> 元/公升</small></p>
    </div>`).join("");

  // ── 走勢圖（單序列，主題綠） ──
  const W = 720, H = 260, PAD = { t: 16, r: 16, b: 28, l: 44 };
  const chartEl = $("#chart");

  function draw(key) {
    const data = D.history[key];
    if (!data || !data.length) { chartEl.textContent = "沒有這個油品的歷史資料。"; return; }
    const ys = data.map(d => d[1]);
    const yMin = Math.floor(Math.min(...ys) - 1), yMax = Math.ceil(Math.max(...ys) + 1);
    const x = i => PAD.l + (i / (data.length - 1)) * (W - PAD.l - PAD.r);
    const y = v => PAD.t + (1 - (v - yMin) / (yMax - yMin)) * (H - PAD.t - PAD.b);

    // y 軸刻度：整數，取 4 條
    const step = Math.max(1, Math.round((yMax - yMin) / 4));
    let grid = "", yLabels = "";
    for (let v = yMin; v <= yMax; v += step) {
      grid += `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--color-rule)" stroke-width="1"/>`;
      yLabels += `<text x="${PAD.l - 8}" y="${y(v) + 4}" text-anchor="end" class="axis">${v}</text>`;
    }
    // x 軸：每年 1 月標年份
    let xLabels = "";
    let lastYear = "";
    data.forEach((d, i) => {
      const yr = d[0].slice(0, 4);
      if (yr !== lastYear) {
        xLabels += `<text x="${x(i)}" y="${H - 8}" class="axis">${yr}</text>`;
        lastYear = yr;
      }
    });

    const path = data.map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(d[1]).toFixed(1)).join("");
    const last = data[data.length - 1];

    chartEl.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${NAMES[key]}歷史每週牌價走勢，最新 ${last[1]} 元">
        <style>.axis{font:11px var(--font-outlier);fill:var(--color-muted)}</style>
        ${grid}${yLabels}${xLabels}
        <path d="${path}" fill="none" stroke="var(--color-accent-2)" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="${x(data.length - 1)}" cy="${y(last[1])}" r="4" fill="var(--color-accent-2)"/>
        <text x="${x(data.length - 1) - 6}" y="${y(last[1]) - 10}" text-anchor="end" class="axis" fill="var(--color-ink)">${last[1].toFixed(1)}</text>
        <g id="hover" visibility="hidden">
          <line id="hover-line" y1="${PAD.t}" y2="${H - PAD.b}" stroke="var(--color-muted)" stroke-width="1" stroke-dasharray="3 3"/>
          <circle id="hover-dot" r="4" fill="var(--color-accent-2)" stroke="var(--color-card)" stroke-width="2"/>
        </g>
        <rect id="hit" x="${PAD.l}" y="${PAD.t}" width="${W - PAD.l - PAD.r}" height="${H - PAD.t - PAD.b}" fill="transparent"/>
      </svg>
      <p class="result-note num" id="tooltip" aria-live="polite">點或滑過線圖看各週價格。</p>`;

    const svg = chartEl.querySelector("svg");
    const hover = svg.querySelector("#hover");
    const hLine = svg.querySelector("#hover-line");
    const hDot = svg.querySelector("#hover-dot");
    const tip = chartEl.querySelector("#tooltip");

    function onMove(ev) {
      const rect = svg.getBoundingClientRect();
      const px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left) / rect.width * W;
      const i = Math.max(0, Math.min(data.length - 1,
        Math.round((px - PAD.l) / (W - PAD.l - PAD.r) * (data.length - 1))));
      hover.setAttribute("visibility", "visible");
      hLine.setAttribute("x1", x(i)); hLine.setAttribute("x2", x(i));
      hDot.setAttribute("cx", x(i)); hDot.setAttribute("cy", y(data[i][1]));
      tip.textContent = data[i][0] + "：" + data[i][1].toFixed(1) + " 元/公升";
    }
    svg.addEventListener("mousemove", onMove);
    svg.addEventListener("click", onMove);
    svg.addEventListener("touchstart", onMove, { passive: true });
    svg.addEventListener("touchmove", onMove, { passive: true });
    svg.addEventListener("mouseleave", () => hover.setAttribute("visibility", "hidden"));

    $("#chart-note").textContent =
      "每週一筆（週一生效），範圍 " + data[0][0] + " 到 " + last[0] + "，共 " + data.length + " 週。";
  }

  // ── 最近 10 次變動 ──
  const keys = ["92", "95", "98", "diesel"];
  const byDate = {};
  for (const k of keys) for (const [d, v] of D.history[k]) (byDate[d] = byDate[d] || {})[k] = v;
  const dates = Object.keys(byDate).sort();
  const changes = [];
  for (let i = dates.length - 1; i > 0 && changes.length < 10; i--) {
    const cur = byDate[dates[i]], prev = byDate[dates[i - 1]];
    if (keys.some(k => cur[k] !== prev[k])) changes.push(dates[i]);
  }
  $("#recent-table tbody").innerHTML = changes.map(d => `
    <tr><td class="mono">${d}</td>${keys.map(k =>
      `<td class="num">${byDate[d][k] != null ? byDate[d][k].toFixed(1) : ""}</td>`).join("")}</tr>`).join("");

  document.getElementById("series-form").addEventListener("change", () => {
    draw(document.querySelector('input[name="series"]:checked').value);
  });
  draw("95");
})();

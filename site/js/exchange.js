/* 匯率：換算、走勢圖、各幣別表 */
(function () {
  "use strict";
  const D = window.DATA_FX;
  if (!D) {
    const m = document.querySelector("main");
    if (m) m.insertAdjacentHTML("afterbegin", '<p class="result-note" role="alert">資料載入失敗，請重新整理。</p>');
    return;
  }

  const $ = s => document.querySelector(s);
  $("#fx-date").textContent = "資料日期 " + D.date + "。";

  const byCode = {};
  for (const r of D.rates) byCode[r.code] = r;

  // 換算器
  const sel = $("#fx-cur");
  sel.innerHTML = D.rates.map(r => `<option value="${r.code}">${r.name} ${r.code}</option>`).join("");
  sel.value = "JPY";

  function fmt(n, digits) {
    return n.toLocaleString("zh-TW", { maximumFractionDigits: digits });
  }

  function convert() {
    const raw = $("#fx-amount").value.trim();
    const amt = Number(raw);
    const r = byCode[sel.value];
    if (raw === "" || !(amt >= 0) || !r) { $("#fx-result").textContent = "請輸入金額。"; return; }
    const twd = amt * r.twd;
    const back = amt / r.twd;
    $("#fx-result").innerHTML =
      `${fmt(amt, 2)} ${r.name} ≈ <mark>${fmt(twd, 0)} 台幣</mark>；` +
      `${fmt(amt, 0)} 台幣 ≈ ${fmt(back, back < 100 ? 2 : 0)} ${r.name}`;
  }
  $("#fx-amount").addEventListener("input", convert);
  sel.addEventListener("change", convert);
  convert();

  // 各幣別表
  $("#fx-table tbody").innerHTML = D.rates.map(r => `
    <tr><td>${r.name}<span class="num" style="color:var(--color-muted)">　${r.code}</span></td>
    <td class="num">${r.twd < 1 ? r.twd.toFixed(5) : r.twd.toFixed(3)}</td>
    <td class="num">${fmt(10000 / r.twd, r.twd < 1 ? 0 : 1)}</td></tr>`).join("");

  // 走勢圖（沿用油價的畫法）
  const W = 720, H = 260, PAD = { t: 16, r: 16, b: 28, l: 52 };
  const chartEl = $("#chart");
  function draw(key) {
    const data = D.hist[key];
    if (!data || data.length < 2) { chartEl.textContent = "沒有歷史資料。"; return; }
    const name = byCode[key].name;
    const ys = data.map(d => d[1]);
    const yMin = Math.min(...ys), yMax = Math.max(...ys);
    const padY = (yMax - yMin) * 0.08 || 0.01;
    const lo = yMin - padY, hi = yMax + padY;
    const x = i => PAD.l + (i / (data.length - 1)) * (W - PAD.l - PAD.r);
    const y = v => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    let grid = "", yLabels = "";
    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * k / 4;
      grid += `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--color-rule)" stroke-width="1"/>`;
      yLabels += `<text x="${PAD.l - 8}" y="${y(v) + 4}" text-anchor="end" class="axis">${v.toFixed(key === "JPY" ? 3 : 2)}</text>`;
    }
    let xLabels = "", lastM = "";
    data.forEach((d, i) => {
      const m = d[0].slice(0, 7);
      if (m !== lastM && i % 2 === 0) {
        if (Number(m.slice(5)) % 3 === 1) xLabels += `<text x="${x(i)}" y="${H - 8}" class="axis">${m}</text>`;
        lastM = m;
      }
    });
    const path = data.map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(d[1]).toFixed(1)).join("");
    const last = data[data.length - 1];
    chartEl.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${name}近一年走勢，最新 ${last[1]} 台幣">
        <style>.axis{font:11px var(--font-outlier);fill:var(--color-muted)}</style>
        ${grid}${yLabels}${xLabels}
        <path d="${path}" fill="none" stroke="var(--color-accent-2)" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="${x(data.length - 1)}" cy="${y(last[1])}" r="4" fill="var(--color-accent-2)"/>
        <g id="hover" visibility="hidden">
          <line id="hover-line" y1="${PAD.t}" y2="${H - PAD.b}" stroke="var(--color-muted)" stroke-width="1" stroke-dasharray="3 3"/>
          <circle id="hover-dot" r="4" fill="var(--color-accent-2)" stroke="var(--color-card)" stroke-width="2"/>
        </g>
        <rect id="hit" x="${PAD.l}" y="${PAD.t}" width="${W - PAD.l - PAD.r}" height="${H - PAD.t - PAD.b}" fill="transparent"/>
      </svg>
      <p class="result-note num" id="tooltip" aria-live="polite">點或滑過線圖看各日匯率。</p>`;
    const svg = chartEl.querySelector("svg");
    const hover = svg.querySelector("#hover"), hLine = svg.querySelector("#hover-line"),
      hDot = svg.querySelector("#hover-dot"), tip = chartEl.querySelector("#tooltip");
    function onMove(ev) {
      const rect = svg.getBoundingClientRect();
      const px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left) / rect.width * W;
      const i = Math.max(0, Math.min(data.length - 1, Math.round((px - PAD.l) / (W - PAD.l - PAD.r) * (data.length - 1))));
      hover.setAttribute("visibility", "visible");
      hLine.setAttribute("x1", x(i)); hLine.setAttribute("x2", x(i));
      hDot.setAttribute("cx", x(i)); hDot.setAttribute("cy", y(data[i][1]));
      tip.textContent = data[i][0] + "：1 " + name + " ≈ " + data[i][1] + " 台幣";
    }
    svg.addEventListener("mousemove", onMove);
    svg.addEventListener("click", onMove);
    svg.addEventListener("touchstart", onMove, { passive: true });
    svg.addEventListener("touchmove", onMove, { passive: true });
    svg.addEventListener("mouseleave", () => hover.setAttribute("visibility", "hidden"));
    $("#chart-note").textContent = "每營業日一筆，範圍 " + data[0][0] + " 到 " + last[0] + "，共 " + data.length + " 筆。";
  }
  document.getElementById("series-form").addEventListener("change", () => {
    draw(document.querySelector('input[name="series"]:checked').value);
  });
  draw("USD");
})();

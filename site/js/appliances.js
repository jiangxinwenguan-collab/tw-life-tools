/* 家電耗電查詢：冷氣 / 電冰箱 / 除濕機 */
(function () {
  "use strict";
  const D = window.DATA_APPLIANCES;
  if (!D) return;

  const MAX_ROWS = 50;
  const $ = s => document.querySelector(s);
  const thead = $("#list-table thead");
  const tbody = $("#list-table tbody");
  const note = $("#list-note");
  const method = $("#method-note");
  const title = $("#result-title");

  // 欄位索引
  const idx = (cat, col) => D[cat].cols.indexOf(col);

  const CATS = {
    ac: {
      name: "冷氣",
      heads: ["公司", "型號", "CSPF", "等級", "冷氣能力 kW", "估年耗電", "估年電費"],
      sortBy: r => -Number(r[idx("ac", "cspf")]),
      method: "年耗電估算 = 額定冷氣能力 × 每年使用時數 ÷ CSPF（概估；CSPF 是整季效率值，實際耗電依環境與設定而異）。",
      row(r, hours, tariff) {
        const cspf = Number(r[2]), kw = Number(r[4]);
        const kwh = cspf > 0 && hours > 0 ? (kw * hours) / cspf : null;
        return [r[0], r[1], r[2], r[3], r[4],
          kwh ? Math.round(kwh) + " 度" : "—",
          kwh && tariff > 0 ? window.fmtMoney(kwh * tariff) + " 元" : "—"];
      },
    },
    fridge: {
      name: "電冰箱",
      heads: ["公司", "型號", "EF", "等級", "容積 L", "估年耗電", "估年電費"],
      sortBy: r => -Number(r[idx("fridge", "ef")]),
      method: "年耗電估算 = 有效內容積 ÷ EF × 12（由 EF 單位「公升/(度/月)」推得的概估，與官方標示的年耗電量可能略有差異）。冰箱全年插電，不用使用時數。",
      row(r, hours, tariff) {
        const ef = Number(r[2]), liters = Number(r[4]);
        const kwh = ef > 0 ? (liters / ef) * 12 : null;
        return [r[0], r[1], r[2], r[3], r[4],
          kwh ? Math.round(kwh) + " 度" : "—",
          kwh && tariff > 0 ? window.fmtMoney(kwh * tariff) + " 元" : "—"];
      },
    },
    dehumidifier: {
      name: "除濕機",
      heads: ["公司", "型號", "EF（公升/度）", "等級", "除濕能力 L/日", "每除 1 公升耗電"],
      sortBy: r => -Number(r[idx("dehumidifier", "ef")]),
      method: "EF 越高越省電：每除 1 公升水的耗電 = 1 ÷ EF 度。除濕量隨天氣差很多，所以不估年電費。",
      row(r) {
        const ef = Number(r[2]);
        return [r[0], r[1], r[2], r[3], r[4], ef > 0 ? (1 / ef).toFixed(2) + " 度" : "—"];
      },
    },
  };

  function render() {
    const cat = document.querySelector('input[name="cat"]:checked').value;
    const q = $("#q").value.trim().toLowerCase();
    const hours = Number($("#hours").value) || 0;
    const tariff = Number($("#tariff").value) || 0;
    const C = CATS[cat];

    $("#hours-field").style.display = cat === "ac" ? "" : "none";

    let rows = D[cat].rows;
    if (q) rows = rows.filter(r => (r[0] + " " + r[1]).toLowerCase().includes(q));
    rows = rows.slice().sort((a, b) => C.sortBy(a) - C.sortBy(b));

    thead.innerHTML = "<tr>" + C.heads.map((h, i) =>
      `<th${i >= 2 ? ' class="num"' : ""}>${h}</th>`).join("") + "</tr>";

    if (!rows.length) {
      tbody.innerHTML = "";
      note.textContent = "找不到符合的型號。可以少打幾個字，或改用公司名稱找。";
      method.textContent = "";
      title.textContent = C.name + "：0 筆";
      return;
    }

    const shown = rows.slice(0, MAX_ROWS);
    tbody.innerHTML = shown.map(r => {
      const cells = C.row(r, hours, tariff);
      return "<tr>" + cells.map((c, i) =>
        `<td${i >= 2 ? ` class="num" data-label="${C.heads[i]}"` : i === 1 ? ' class="is-title"' : ""}>${c}</td>`).join("") + "</tr>";
    }).join("");

    title.textContent = C.name + "：" + rows.length.toLocaleString("zh-TW") + " 筆（效率高的排前面）";
    const badNum = (cat === "ac" && !(hours > 0)) || (cat !== "dehumidifier" && !(tariff > 0));
    note.textContent = badNum
      ? "請輸入大於 0 的數字（" + (cat === "ac" ? "使用時數與電價" : "電價") + "），否則不顯示耗電與電費。"
      : rows.length > MAX_ROWS ? `只顯示前 ${MAX_ROWS} 筆，輸入關鍵字縮小範圍。` : "";
    method.textContent = C.method;
  }

  $("#search-form").addEventListener("input", render);
  $("#search-form").addEventListener("submit", e => e.preventDefault());
  render();
})();

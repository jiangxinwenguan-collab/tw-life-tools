/* 電費試算：累進 vs 簡易時間電價（二段、三段） */
(function () {
  "use strict";
  const D = window.DATA_ELEC;
  if (!D) return;

  // ── 從資料檔取費率（不在程式裡寫死數字） ──
  // 累進級距：把「120度以下部分」這類名稱解析成上限
  function parseTiers(obj) {
    const tiers = [];
    for (const [name, v] of Object.entries(obj)) {
      let upper;
      let m;
      if ((m = name.match(/^(\d+)度以下部分$/))) upper = Number(m[1]);
      else if ((m = name.match(/^\d+~(\d+)度部分$/))) upper = Number(m[1]);
      else if (name.match(/^\d+度以上部分$/)) upper = Infinity;
      else continue;
      tiers.push({ upper, summer: v["夏月"]["單價"], winter: v["非夏月"]["單價"] });
    }
    tiers.sort((a, b) => a.upper - b.upper);
    return tiers;
  }
  const TIERS = parseTiers(D.tiered["住宅用"]);

  function tieredMonthly(kwh, summer) {
    let cost = 0, prev = 0;
    for (const t of TIERS) {
      const take = Math.min(kwh, t.upper) - prev;
      if (take <= 0) break;
      cost += take * (summer ? t.summer : t.winter);
      prev = t.upper;
    }
    return cost;
  }

  // 簡易時間電價：基本費與各時段單價
  function touRates(plan) {
    const flow = plan["流動電費"];
    const wk = flow["週一至週五"];
    const base = plan["基本電費"]["按戶計收"]["單價"];
    const over = flow["每月總度數超過2,000度之部分"]["單價"]; // 字串「加1.04」
    const surcharge = Number(String(over).replace(/[^\d.]/g, ""));
    return { base, wk, surcharge };
  }
  const TOU2 = touRates(D.tou2);
  const TOU3 = touRates(D.tou3);

  function price(section, season) {
    const s = section && section[season];
    return s ? s["單價"] : null;
  }

  // 二段式：非離峰全部算尖峰
  function tou2Monthly(kwh, offShare, summer) {
    const season = summer ? "夏月" : "非夏月";
    const peak = price(TOU2.wk["尖峰時間"], season);
    const off = price(TOU2.wk["離峰時間"], season);
    let c = TOU2.base + kwh * (offShare * off + (1 - offShare) * peak);
    if (kwh > 2000) c += (kwh - 2000) * TOU2.surcharge;
    return c;
  }

  // 三段式：夏月的非離峰拆成尖峰（16–22時，占比由使用者輸入）與半尖峰；非夏月沒有尖峰
  function tou3Monthly(kwh, offShare, eveningShare, summer) {
    const season = summer ? "夏月" : "非夏月";
    const half = price(TOU3.wk["半尖峰時間"], season);
    const off = price(TOU3.wk["離峰時間"], season);
    let onShare = 1 - offShare;
    let c = TOU3.base;
    if (summer) {
      const peak = price(TOU3.wk["尖峰時間"], "夏月");
      const pk = Math.min(eveningShare, onShare);
      c += kwh * (offShare * off + pk * peak + (onShare - pk) * half);
    } else {
      c += kwh * (offShare * off + onShare * half);
    }
    if (kwh > 2000) c += (kwh - 2000) * TOU3.surcharge;
    return c;
  }

  // ── 畫面 ──
  const $ = s => document.querySelector(s);
  const tbody = $("#result-table tbody");
  const note = $("#result-note");
  const err = $("#form-error");

  function render() {
    const kwh = Number($("#kwh").value);
    const offShare = Number($("#offpeak").value) / 100;
    const evening = Number($("#evening").value) / 100;
    if (!(kwh > 0) || offShare < 0 || offShare > 1 || evening < 0 || evening > 1) {
      err.textContent = "請輸入正的度數，占比要在 0 到 100 之間。";
      tbody.innerHTML = "";
      return;
    }
    err.textContent = "";

    const plans = [
      { name: "累進電價（預設，不用申請）", s: tieredMonthly(kwh, true), w: tieredMonthly(kwh, false) },
      { name: "簡易時間電價・二段式", s: tou2Monthly(kwh, offShare, true), w: tou2Monthly(kwh, offShare, false) },
      { name: "簡易時間電價・三段式", s: tou3Monthly(kwh, offShare, evening, true), w: tou3Monthly(kwh, offShare, evening, false) },
    ];
    for (const p of plans) p.year = p.s * 4 + p.w * 8;
    const best = plans.reduce((a, b) => (b.year < a.year ? b : a));

    const bigrow = document.getElementById("bigrow");
    if (bigrow) {
      bigrow.innerHTML = plans.map(p => `
        <div class="bigfig${p === best ? " bigfig--best" : ""}">
          <p class="what">${p.name.replace("簡易時間電價・", "時間電價")}，一年約</p>
          <p class="val">${window.fmtMoney(p.year)}<small> 元</small></p>
          <p class="note">${p === best ? "三個方案裡最省" : "比最省的多 " + window.fmtMoney(p.year - best.year) + " 元"}</p>
        </div>`).join("");
    }

    tbody.innerHTML = plans.map(p => `
      <tr${p === best ? ' class="is-best"' : ""}>
        <td>${p.name}${p === best ? ' <span class="stamp">最省</span>' : ""}</td>
        <td class="num">${window.fmtMoney(p.s)} 元</td>
        <td class="num">${window.fmtMoney(p.w)} 元</td>
        <td class="num">${window.fmtMoney(p.year)} 元</td>
      </tr>`).join("");

    const diff = Math.round(plans[0].year - best.year);
    note.textContent = best === plans[0]
      ? "照這個用電型態，維持累進電價就好。"
      : `照這個假設，改「${best.name}」一年約省 ${window.fmtMoney(diff)} 元；離峰占比是你填的假設，請先看自家實際用電時段再決定。`;
  }

  // 級距表
  const tierBody = $("#tier-table tbody");
  tierBody.innerHTML = Object.entries(D.tiered["住宅用"]).map(([name, v]) =>
    `<tr><td>${name.replace("部分", "")}</td><td class="num">${v["夏月"]["單價"].toFixed(2)}</td><td class="num">${v["非夏月"]["單價"].toFixed(2)}</td></tr>`
  ).join("");

  document.getElementById("calc-form").addEventListener("input", render);
  document.getElementById("calc-form").addEventListener("submit", e => e.preventDefault());
  render();

  // 功能切換：電費試算 / 家電查詢（#appliance 可直達）
  const modeForm = document.getElementById("mode-form");
  if (modeForm) {
    const panes = { calc: document.getElementById("mode-calc"), appliance: document.getElementById("mode-appliance") };
    function setMode(m) {
      for (const k in panes) panes[k].hidden = k !== m;
    }
    modeForm.addEventListener("change", () => {
      const m = document.querySelector('input[name="mode"]:checked').value;
      setMode(m);
      history.replaceState(null, "", m === "appliance" ? "#appliance" : "#");
    });
    if (location.hash === "#appliance") {
      document.querySelector('input[name="mode"][value="appliance"]').checked = true;
      setMode("appliance");
    }
  }
})();

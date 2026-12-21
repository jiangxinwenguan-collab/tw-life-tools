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

  // 離峰日：週六、週日整天離峰，加上台電時間電價日曆表的離峰日（國定假日、春節等；資料在 offDays）
  const OFFD = D.offDays || {};
  const YEARS = Object.keys(OFFD).filter(k => /^\d{4}$/.test(k)).map(Number);
  const thisYear = new Date().getFullYear();
  // 用今年的日曆；今年沒資料就用不晚於今年的最近一年，再不行用最早一年
  const YEAR = YEARS.includes(thisYear) ? thisYear
    : (YEARS.filter(y => y < thisYear).sort().pop() || YEARS.slice().sort()[0] || thisYear);
  const OFFSET = new Set(OFFD[String(YEAR)] || []);
  const HAS_CAL = OFFSET.size > 0;
  // 某月「整天離峰」的天數占比（週六、週日、離峰日）；回傳 { frac, offDays, days, extra }，extra＝週一至週五的離峰日數
  function monthOffDays(m) {
    const days = new Date(YEAR, m, 0).getDate();
    let off = 0, extra = 0;
    for (let d = 1; d <= days; d++) {
      const wd = new Date(YEAR, m - 1, d).getDay();
      const iso = YEAR + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      const weekend = wd === 0 || wd === 6;
      const listed = OFFSET.has(iso);
      if (weekend || listed) off++;
      if (!weekend && listed) extra++;
    }
    return { frac: off / days, offDays: off, days, extra };
  }
  // 有效離峰占比：整天離峰的日子全部離峰；其餘平日再乘上使用者填的平日離峰占比
  function effOff(frac, weekdayOff) { return frac + (1 - frac) * weekdayOff; }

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
      const br = document.getElementById("bigrow");
      if (br) br.innerHTML = "";
      note.textContent = "";
      return;
    }
    err.textContent = "";

    // 逐月算（每月 kwh 度），夏月（6–9 月）與非夏月各取平均；一年＝12 個月加總
    const plans = [
      { name: "累進電價（預設，不用申請）", f: (m, sm) => tieredMonthly(kwh, sm) },
      { name: "簡易時間電價・二段式", f: (m, sm) => tou2Monthly(kwh, effOff(m.frac, offShare), sm) },
      { name: "簡易時間電價・三段式", f: (m, sm) => tou3Monthly(kwh, effOff(m.frac, offShare), evening * (1 - m.frac), sm) },
    ];
    for (const p of plans) {
      let sSum = 0, sN = 0, wSum = 0, wN = 0;
      for (let mo = 1; mo <= 12; mo++) {
        const sm = mo >= 6 && mo <= 9; // 夏月 6/1–9/30（台電電價表）
        const c = p.f(monthOffDays(mo), sm);
        if (sm) { sSum += c; sN++; } else { wSum += c; wN++; }
      }
      p.s = sSum / sN;
      p.w = wSum / wN;
      p.year = sSum + wSum;
    }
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
        <td class="is-title">${p.name}${p === best ? ' <span class="stamp">最省</span>' : ""}</td>
        <td class="num" data-label="夏月每月約">${window.fmtMoney(p.s)} 元</td>
        <td class="num" data-label="非夏月每月約">${window.fmtMoney(p.w)} 元</td>
        <td class="num" data-label="一年合計約">${window.fmtMoney(p.year)} 元</td>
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

  // 假設說明：用哪一年的日曆、該年有幾天整天離峰
  const calNote = document.getElementById("cal-note");
  if (calNote) {
    let total = 0, extra = 0, days = 0;
    for (let mo = 1; mo <= 12; mo++) { const x = monthOffDays(mo); total += x.offDays; extra += x.extra; days += x.days; }
    calNote.textContent = HAS_CAL
      ? `時間電價依台電公告的 ${YEAR} 年（民國 ${YEAR - 1911} 年）時間電價日曆表：週六、週日與離峰日整天算離峰價。這一年共 ${days} 天，其中 ${total} 天整天離峰（含 ${extra} 天落在週一至週五的離峰日，如春節、國定假日）。`
      : "時間電價假設週六、週日整天算離峰價。";
  }

  document.getElementById("calc-form").addEventListener("input", render);
  document.getElementById("calc-form").addEventListener("submit", e => e.preventDefault());
  render();

  // 功能切換：電費試算 / 家電查詢（#appliance 可直達）
  const modeForm = document.getElementById("mode-form");
  if (modeForm) {
    const panes = { calc: document.getElementById("mode-calc"), appliance: document.getElementById("mode-appliance") };
    // 家電資料檔 1.5 MB，只有切到家電區（或網址 #appliance）才載入；電費試算不等它
    let appLoad = null;
    const loadScript = src => new Promise((ok, fail) => {
      const el = document.createElement("script");
      el.src = src; el.onload = ok; el.onerror = () => fail(new Error(src));
      document.body.appendChild(el);
    });
    function loadAppliances() {
      if (appLoad) return appLoad;
      const note = document.getElementById("list-note");
      note.textContent = "載入家電資料中…";
      appLoad = loadScript("data/appliances.js").then(() => loadScript("js/appliances.js")).catch(() => {
        appLoad = null;
        note.textContent = "家電資料載入失敗，檢查網路後切換一下分頁再試。";
      });
      return appLoad;
    }
    function setMode(m) {
      for (const k in panes) panes[k].hidden = k !== m;
      if (m === "appliance") loadAppliances();
    }
    const appRadio = document.querySelector('input[name="mode"][value="appliance"]');
    if (appRadio) appRadio.addEventListener("pointerdown", loadAppliances, { passive: true });   // 手指一按就先開始載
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

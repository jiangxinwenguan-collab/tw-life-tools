/* 機票促銷：促銷卡片＋航空公司篩選；人工連結另列 */
(function () {
  "use strict";
  const D = window.DATA_PROMOS;
  if (!D) {
    const m = document.querySelector("main");
    if (m) m.insertAdjacentHTML("afterbegin", '<p class="result-note" role="alert">資料載入失敗，請重新整理。</p>');
    return;
  }
  // 抓來的標題是外部文字，進頁面一律逃逸；連結只收 http(s)
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u) ? esc(u) : "";

  document.getElementById("fetched-at").textContent = "上次更新 " + D.fetched_at + "。";

  const auto = D.airlines.filter(a => !a.manual);
  const manual = D.airlines.filter(a => a.manual);

  // 每家一個色籤（取主題的紙色）
  const TINT = { airasia: "var(--color-accent-3)", starlux: "var(--color-sand)", cal: "var(--color-sugar)", cal2: "var(--color-sugar)", cathay: "var(--color-mint)", tigerair: "var(--color-hill-2)" };

  // 把抓回的長標題拆成 標題／價格／訂票期限（只拆得出來才拆，拆不出就原樣）
  function parseItem(it) {
    let title = it.title;
    let price = null, book = null;
    const pm = title.match(/（([\d,]+) TWD 起）/);
    if (pm) { price = pm[1]; title = title.replace(pm[0], "").trim(); }
    const bm = title.match(/(\d{4})年(\d{1,2})月(\d{1,2})日前預訂/);
    if (bm) { book = `${bm[1]}/${bm[2]}/${bm[3]} 前預訂`; title = title.replace(bm[0], "").trim(); }
    title = title.replace(/\|?\s*於\d{4}年\d{1,2}月\d{1,2}日至\d{1,2}月\d{1,2}日出發/, (m) => { book = (book ? book + "，" : "") + m.replace(/^\|?\s*/, ""); return ""; }).trim();
    title = title.replace(/\s*\|\s*$/, "").trim();
    if (it.deadline) book = (book ? book + "，" : "") + "期限 " + it.deadline;
    return { title, price, book };
  }

  const keysEl = document.getElementById("air-keys");
  keysEl.innerHTML = `<label class="key"><input type="radio" name="air" value="all" checked><span>全部</span></label>` +
    auto.map(a => `<label class="key"><input type="radio" name="air" value="${esc(a.key)}"><span>${esc(a.name.replace(/（.+）/, ""))}</span></label>`).join("");

  function render() {
    const sel = document.querySelector('input[name="air"]:checked').value;
    const shown = auto.filter(a => sel === "all" || a.key === sel);
    document.getElementById("promo-list").innerHTML = shown.map(a => {
      if (a.error) {
        return `<a class="promo" href="${safeUrl(a.home)}">
          <span class="promo__air" style="--tint:${TINT[a.key] || "var(--color-paper-3)"}">${esc(a.name)}</span>
          <span class="promo__title">這次沒抓到，點進官網促銷頁看</span></a>`;
      }
      if (!(a.items || []).length && !a.note) {
        return `<p class="result-note" style="grid-column:1/-1;margin:0">${esc(a.name)}：這家目前沒有促銷。</p>`;
      }
      return (a.note ? `<p class="result-note" style="grid-column:1/-1;margin:0">${esc(a.name)}：${esc(a.note)}。</p>` : "") +
        (a.items || []).map(it => {
          const p = parseItem(it);
          return `<a class="promo" href="${safeUrl(it.url) || safeUrl(a.home)}">
            <span class="promo__air" style="--tint:${TINT[a.key] || "var(--color-paper-3)"}">${esc(a.name.replace(/（.+）/, ""))}</span>
            <span class="promo__title">${esc(p.title)}</span>
            ${p.price ? `<span class="promo__price">${esc(p.price)}<small> TWD 起</small></span>` : ""}
            ${p.book ? `<span class="promo__meta">${esc(p.book)}</span>` : ""}
            <span class="promo__go">官網詳情</span>
          </a>`;
        }).join("");
    }).join("");
  }

  document.getElementById("air-filter").addEventListener("change", render);
  render();

  document.getElementById("manual-list").innerHTML = manual.map(a =>
    `<a class="linkchip" href="${safeUrl(a.home)}">${esc(a.name)} 官網</a>`
  ).join("");

  // 參考票價（Travelpayouts 快取歷史價）＋低價判斷與走勢（tools/fares_stats.mjs 每天算好）
  const F = window.DATA_FARES;
  const faresSec = document.querySelector('[aria-label="參考票價"]');
  if (!F || !F.routes || !F.routes.length) {
    if (faresSec) faresSec.hidden = true;
  } else {
    const WKEY = "jdxs_fares_watch_v1";
    const loadW = () => { try { return JSON.parse(localStorage.getItem(WKEY)) || { w: {} }; } catch (e) { return { w: {} }; } };
    const saveW = w => { try { localStorage.setItem(WKEY, JSON.stringify(w)); } catch (e) {} };
    const money = n => "NT$ " + Number(n).toLocaleString("zh-Hant-TW");

    // 超過 2 天沒更新＝來源可能出問題（每日排程默默失敗時看得出來）
    const upMs = Date.parse(F.updated.replace(" ", "T") + ":00Z");   // updated 是 UTC
    const age = (Date.now() - upMs) / 3600000;
    const upTw = new Date(upMs + 8 * 3600000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");
    document.getElementById("fares-note").innerHTML = esc(
      `搜尋快取裡的歷史最低來回價（新台幣），不是即時報價，點價格開 Google 航班查現價。上次更新 ${upTw}。`) +
      (age > 48 ? `<br><strong class="fare-warn">票價已經 ${Math.floor(age / 24)} 天沒更新，來源可能出問題，提醒暫停。</strong>` : "");

    function sparkSvg(ps) {
      if (!ps || ps.length < 3) return "";
      const lo = Math.min(...ps), hi = Math.max(...ps), W = 120, H = 28, span = hi - lo || 1;
      const pts = ps.map((p, i) => `${(i / (ps.length - 1) * W).toFixed(1)},${(H - 3 - (p - lo) / span * (H - 6)).toFixed(1)}`);
      const last = pts[pts.length - 1].split(",");
      return `<svg class="fare__spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="近 ${ps.length} 天走勢，最低 ${money(lo)}、最高 ${money(hi)}">
        <polyline points="${pts.join(" ")}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
        <circle cx="${last[0]}" cy="${last[1]}" r="2.5" fill="currentColor"/></svg>`;
    }

    function drawFares() {
      const W = loadW();
      const pushOn = localStorage.getItem("jdxs_push_v1") === "1";
      document.getElementById("fares-list").innerHTML = F.routes.map(r => {
        const g = "https://www.google.com/travel/flights?q=" + encodeURIComponent(`TPE to ${r.dest}`);
        const dates = r.depart ? `${esc(r.depart.slice(5))} 去${r.ret ? `、${esc(r.ret.slice(5))} 回` : ""}` : "";
        const w = W.w[r.dest];
        const stat = r.avg ? `平常約 ${money(r.avg)}` : (r.low30 ? `前 30 天最低 ${money(r.low30)}` : "");
        return `<div class="promo fare${r.deal ? " fare--deal" : ""}">
          <span class="fare__head"><span class="promo__air" style="--tint:var(--color-paper-3)">${esc(r.city)}</span>${r.deal ? `<span class="tagchip tagchip--due">${esc(r.why)}</span>` : ""}</span>
          <a class="fare__link" href="${g}"><span class="promo__price">${money(r.price)} <small>起</small></span><span class="promo__meta num">${dates}</span></a>
          ${sparkSvg(r.spark)}
          ${stat ? `<span class="promo__meta">${stat}${r.n < 7 ? "（紀錄還少，滿 7 天才判斷低價）" : ""}</span>` : ""}
          <span class="fare__watch">
            <button type="button" class="linkchip" data-watch="${esc(r.dest)}" aria-pressed="${w ? "true" : "false"}">${w ? "已開低價提醒" : "低價提醒"}</button>
            ${w ? `<label class="fare__max">低於 NT$ <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" data-max="${esc(r.dest)}" value="${w.max || ""}" placeholder="不填" aria-label="${esc(r.city)} 低於多少也通知"> 也通知</label>` : ""}
            ${w && !pushOn ? `<span class="promo__meta">通知還沒開，不會收到提醒</span>` : ""}
          </span>
        </div>`;
      }).join("");
    }
    drawFares();

    const list = document.getElementById("fares-list");
    list.addEventListener("click", e => {
      const b = e.target.closest("[data-watch]");
      if (!b) return;
      const W = loadW(), k = b.dataset.watch;
      if (W.w[k]) delete W.w[k]; else W.w[k] = { max: 0 };
      saveW(W); drawFares();
      const nb = list.querySelector(`[data-watch="${k}"]`); if (nb) nb.focus();
    });
    list.addEventListener("change", e => {
      const i = e.target.closest("[data-max]");
      if (!i) return;
      const W = loadW(), k = i.dataset.max, v = parseInt(String(i.value).replace(/[^0-9]/g, ""), 10) || 0;
      if (W.w[k]) { W.w[k].max = v; saveW(W); i.value = v || ""; }
    });

    // 通知狀態提示：提醒要靠推播送
    const hint = document.getElementById("fares-hint");
    if (hint) {
      const on = localStorage.getItem("jdxs_push_v1") === "1";
      hint.innerHTML = on
        ? "開了提醒的航線，每天早上判斷到低價（或低於你設的價格）就推播通知你，同一條航線 7 天內不重複，除非又更便宜。"
        : '開了提醒的航線，低價時會推播通知你。<a href="more.html#acct-box">先到「更多」開啟通知</a>。';
    }
  }
})();

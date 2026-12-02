/* 機票促銷：促銷卡片＋航空公司篩選；人工連結另列 */
(function () {
  "use strict";
  const D = window.DATA_PROMOS;
  if (!D) return;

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
    auto.map(a => `<label class="key"><input type="radio" name="air" value="${a.key}"><span>${a.name.replace(/（.+）/, "")}</span></label>`).join("");

  function render() {
    const sel = document.querySelector('input[name="air"]:checked').value;
    const shown = auto.filter(a => sel === "all" || a.key === sel);
    document.getElementById("promo-list").innerHTML = shown.map(a => {
      if (a.error) {
        return `<a class="promo" href="${a.home}">
          <span class="promo__air" style="--tint:${TINT[a.key] || "var(--color-paper-3)"}">${a.name}</span>
          <span class="promo__title">這次沒抓到，點進官網促銷頁看</span></a>`;
      }
      return (a.note ? `<p class="result-note" style="grid-column:1/-1;margin:0">${a.name}：${a.note}。</p>` : "") +
        a.items.map(it => {
          const p = parseItem(it);
          return `<a class="promo" href="${it.url}">
            <span class="promo__air" style="--tint:${TINT[a.key] || "var(--color-paper-3)"}">${a.name.replace(/（.+）/, "")}</span>
            <span class="promo__title">${p.title}</span>
            ${p.price ? `<span class="promo__price">${p.price}<small> TWD 起</small></span>` : ""}
            ${p.book ? `<span class="promo__meta">${p.book}</span>` : ""}
            <span class="promo__go">官網詳情</span>
          </a>`;
        }).join("");
    }).join("");
  }

  document.getElementById("air-filter").addEventListener("change", render);
  render();

  document.getElementById("manual-list").innerHTML = manual.map(a =>
    `<a class="linkchip" href="${a.home}">${a.name} 官網</a>`
  ).join("");
})();

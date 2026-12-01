/* 機票促銷：渲染各航空促銷清單與人工連結 */
(function () {
  "use strict";
  const D = window.DATA_PROMOS;
  if (!D) return;

  document.getElementById("fetched-at").textContent = "上次更新 " + D.fetched_at + "。";

  const auto = D.airlines.filter(a => !a.manual);
  const manual = D.airlines.filter(a => a.manual);

  document.getElementById("promo-list").innerHTML = auto.map(a => {
    if (a.error) {
      return `<section aria-label="${a.name}"><h2>${a.name}</h2>
        <p class="result-note">這次沒抓到（${a.error}）。可以直接看<a href="${a.home}">官網促銷頁</a>。</p></section>`;
    }
    return `<section aria-label="${a.name}">
      <h2>${a.name}<small style="font-weight:500;color:var(--color-muted)">　${a.items.length} 則</small></h2>
      ${a.note ? `<p class="result-note">${a.note}。</p>` : ""}
      <div class="streak-list">
        ${a.items.map(it => `
          <div class="streak" style="grid-template-columns:1fr">
            <span class="streak__name"><a href="${it.url}">${it.title}</a></span>
            ${it.deadline ? `<span class="streak__dates num">期限 ${it.deadline}</span>` : ""}
          </div>`).join("")}
      </div>
    </section>`;
  }).join("");

  document.getElementById("manual-list").innerHTML = manual.map(a =>
    `<a class="linkchip" href="${a.home}">${a.name} 官網</a>`
  ).join("");
})();

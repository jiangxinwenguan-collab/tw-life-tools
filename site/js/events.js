/* 活動快報：親子（縣市篩選）＋週末大型活動＋新聞報導的市集；「存到待去」寫進待去清單 */
(function () {
  "use strict";
  const D = window.DATA_EVENTS;
  if (!D) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u) ? esc(u) : "";

  $("#ev-updated").textContent = "上次更新 " + D.updated + "。";
  $("#wk-title").textContent = "週末大型活動（" + D.weekendRange.replace(/-/g, "/").replace("～", " ～ ") + "）";

  const fmtD = s => s ? Number(s.slice(5, 7)) + "/" + Number(s.slice(8, 10)) : "";
  function range(ev) {
    return ev.start === ev.end ? fmtD(ev.start) : fmtD(ev.start) + "–" + fmtD(ev.end);
  }
  function evItem(ev) {
    return `<li class="todo-item">
      <span class="num" style="color:var(--color-muted);flex:none">${range(ev)}</span>
      <span style="flex:1;min-width:0;overflow-wrap:anywhere">${ev.city ? `<small class="tagchip" style="margin-left:0;margin-right:var(--space-2xs)">${esc(ev.city)}</small>` : ""}${esc(ev.title)}
        ${ev.free ? `<small class="tagchip">免費</small>` : ""}<br><small style="color:var(--color-muted)">${esc(ev.place || "")}</small></span>
      <a class="linkchip" href="${safeUrl(ev.url)}" style="font-size:var(--text-xs)">詳情</a>
      <button type="button" class="todo-edit" data-save="${esc(ev.title)}" data-url="${safeUrl(ev.url)}" aria-label="存到待去清單">存到待去</button>
    </li>`;
  }

  // 縣市篩選
  const cities = [...new Set(D.kids.map(e => e.city).filter(Boolean))];
  $("#city-keys").innerHTML = `<label class="key"><input type="radio" name="city" value="all" checked><span>全部</span></label>` +
    cities.map(c => `<label class="key"><input type="radio" name="city" value="${esc(c)}"><span>${esc(c)}</span></label>`).join("");
  function renderKids() {
    const sel = document.querySelector('input[name="city"]:checked').value;
    const shown = D.kids.filter(e => sel === "all" || e.city === sel);
    $("#kids-list").innerHTML = shown.length ? shown.map(evItem).join("")
      : '<li class="result-note" style="padding:var(--space-2xs) 0">這個縣市近兩週沒有收錄的親子活動。</li>';
  }
  $("#city-keys").addEventListener("change", renderKids);
  renderKids();

  $("#weekend-list").innerHTML = D.weekend.length ? D.weekend.map(evItem).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">這兩個週末沒有收錄到大型活動。</li>';

  const newsItem = n => `
    <li class="todo-item"><span style="flex:1;overflow-wrap:anywhere">${esc(n.title)}<small class="tagchip">${esc(n.source)}</small></span>
    <a class="linkchip" href="${safeUrl(n.url)}" style="font-size:var(--text-xs)">看報導</a></li>`;
  $("#life-list").innerHTML = (D.lifeNews || []).length ? D.lifeNews.map(newsItem).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">這幾天的新聞沒有停水停電、漲價類的民生消息。</li>';

  $("#market-list").innerHTML = (D.marketNews || []).length ? D.marketNews.map(n => `
    <li class="todo-item"><span style="flex:1;overflow-wrap:anywhere">${esc(n.title)}<small class="tagchip">${esc(n.source)}</small></span>
    <a class="linkchip" href="${safeUrl(n.url)}" style="font-size:var(--text-xs)">看報導</a></li>`).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">這幾天的新聞沒有市集、節慶類報導。</li>';

  // 存到待去清單（跟 wanted.html 同一份 localStorage）
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-save]");
    if (!b) return;
    let store;
    try { store = JSON.parse(localStorage.getItem("jdxs_wanted_v1")) || { items: [] }; } catch (err) { store = { items: [] }; }
    if (!Array.isArray(store.items)) store.items = [];
    if (store.items.some(it => it.name === b.dataset.save)) { b.textContent = "已在清單"; b.disabled = true; return; }
    store.items.unshift({
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      name: b.dataset.save.slice(0, 40), url: b.dataset.url, tag: "spot", note: "",
      status: "want", lat: null, lon: null, created: Date.now(),
    });
    try { localStorage.setItem("jdxs_wanted_v1", JSON.stringify(store)); } catch (err) {}
    b.textContent = "已存入";
    b.disabled = true;
  });
})();

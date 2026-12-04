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
  const cOf = e => e.cities || (e.city ? [e.city] : []);
  function evItem(ev) {
    return `<li class="ev">
      <p class="ev__head"><span class="num">${range(ev)}</span>${cOf(ev).length ? `<small class="tagchip">${esc(cOf(ev).join("、"))}</small>` : ""}${ev.free ? `<small class="tagchip tagchip--free">免費</small>` : ""}</p>
      <p class="ev__title">${esc(ev.title)}</p>
      ${ev.place ? `<p class="ev__place">${esc(ev.place)}</p>` : ""}
      <p class="ev__act"><a class="linkchip" href="${safeUrl(ev.url)}">詳情</a>
      <button type="button" class="linkchip" data-save="${esc(ev.title)}" data-url="${safeUrl(ev.url)}" aria-label="存到待去清單">存到待去</button></p>
    </li>`;
  }

  // 縣市篩選（親子、這週藝文、週末大型共用；城市看所有場次）
  const week = D.week || [];
  const cities = [...new Set([...D.kids, ...week, ...D.weekend].flatMap(cOf))];
  $("#city-keys").innerHTML = `<label class="key"><input type="radio" name="city" value="all" checked><span>全部</span></label>` +
    cities.map(c => `<label class="key"><input type="radio" name="city" value="${esc(c)}"><span>${esc(c)}</span></label>`).join("");
  const selCity = () => document.querySelector('input[name="city"]:checked').value;
  const inCity = (e, sel) => sel === "all" || cOf(e).includes(sel);

  // 這週藝文：類別籤、顯示更多
  if (D.weekFrom) $("#week-title").textContent = "這週藝文活動（" + fmtD(D.weekFrom) + " ～ " + fmtD(D.weekTo) + "）";
  const catOrder = ["音樂", "戲劇", "舞蹈", "展覽", "講座", "電影", "親子", "研習", "演唱會", "綜藝", "其他"];
  const cats = catOrder.filter(c => week.some(e => e.cat === c));
  $("#cat-keys").innerHTML = ["全部", ...cats].map((c, i) =>
    `<label class="key"><input type="radio" name="cat" value="${esc(c)}"${i ? "" : " checked"}><span>${esc(c)}</span></label>`).join("");
  const PAGE = 20;
  let shownN = PAGE;
  function weekItem(ev) {
    const when = ev.long ? "長期展" : range(ev);
    return `<li class="ev${ev.long ? " ev--long" : ""}">
      <p class="ev__head"><span class="num">${when}</span><small class="tagchip">${esc(ev.cat)}</small>${ev.free ? `<small class="tagchip tagchip--free">免費</small>` : ""}</p>
      <p class="ev__title">${esc(ev.title)}</p>
      <p class="ev__place">${esc(cOf(ev).join("、"))}${ev.place ? "　" + esc(ev.place) : ""}</p>
      <p class="ev__act"><a class="linkchip" href="${safeUrl(ev.url)}">詳情</a>
      <button type="button" class="linkchip" data-save="${esc(ev.title)}" data-url="${safeUrl(ev.url)}" aria-label="存到待去清單">存到待去</button></p>
    </li>`;
  }
  function renderWeek() {
    const sel = selCity(), cat = document.querySelector('input[name="cat"]:checked').value;
    const list = week.filter(e => inCity(e, sel) && (cat === "全部" || e.cat === cat));
    $("#week-list").innerHTML = list.length ? list.slice(0, shownN).map(weekItem).join("")
      : '<li class="result-note" style="padding:var(--space-2xs) 0">這個條件這週沒有收錄的活動。</li>';
    const more = $("#week-more");
    more.hidden = list.length <= shownN;
    more.textContent = "顯示更多（還有 " + (list.length - shownN) + " 筆）";
  }
  $("#week-more").addEventListener("click", () => { shownN += PAGE; renderWeek(); });
  $("#cat-keys").addEventListener("change", () => { shownN = PAGE; renderWeek(); });

  function renderKids() {
    const sel = selCity();
    const shown = D.kids.filter(e => inCity(e, sel));
    $("#kids-list").innerHTML = shown.length ? shown.map(evItem).join("")
      : '<li class="result-note" style="padding:var(--space-2xs) 0">這個縣市近兩週沒有收錄的親子活動。</li>';
  }
  function renderWeekend() {
    const sel = selCity();
    const shown = D.weekend.filter(e => inCity(e, sel));
    $("#weekend-list").innerHTML = shown.length ? shown.map(evItem).join("")
      : '<li class="result-note" style="padding:var(--space-2xs) 0">這兩個週末沒有收錄到大型活動。</li>';
  }
  $("#city-keys").addEventListener("change", () => { shownN = PAGE; renderKids(); renderWeek(); renderWeekend(); });
  renderKids(); renderWeek(); renderWeekend();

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

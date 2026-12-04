/* 活動快報：單一藝文活動清單（縣市＋類別＋時間三層篩選）＋新聞快訊；「存到待去」寫進待去清單 */
(function () {
  "use strict";
  const D = window.DATA_EVENTS;
  if (!D) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u) ? esc(u) : "";
  const LS = "jdxs_events_filter_v1";

  $("#ev-updated").textContent = "上次更新 " + D.updated + "。";
  const evs = D.events || [];
  const fmtD = s => s ? Number(s.slice(5, 7)) + "/" + Number(s.slice(8, 10)) : "";
  const range = ev => ev.start === ev.end ? fmtD(ev.start) : fmtD(ev.start) + "–" + fmtD(ev.end);

  // 縣市：有資料的才列，依活動數多到少
  const cnt = {};
  for (const e of evs) for (const c of e.cities) cnt[c] = (cnt[c] || 0) + 1;
  const cities = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
  // 類別：固定順序，只列資料有的；「節慶市集」放最後
  const catOrder = ["親子", "音樂", "戲劇", "舞蹈", "展覽", "講座", "電影", "演唱會", "綜藝", "獨立音樂", "閱讀", "研習課程", "競賽", "徵選", "其他", "節慶市集"];
  const cats = catOrder.filter(c => evs.some(e => e.cats.includes(c)));

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS)) || {}; } catch (err) {}
  const city0 = cities.includes(saved.city) ? saved.city : "all";
  const cat0 = cats.includes(saved.cat) ? saved.cat : "all";
  const keyHtml = (name, val, label, on) => `<label class="key"><input type="radio" name="${name}" value="${esc(val)}"${on ? " checked" : ""}><span>${esc(label)}</span></label>`;
  $("#city-keys").innerHTML = keyHtml("city", "all", "全部縣市", city0 === "all") + cities.map(c => keyHtml("city", c, c, c === city0)).join("");
  $("#cat-keys").innerHTML = keyHtml("cat", "all", "全部類別", cat0 === "all") + cats.map(c => keyHtml("cat", c, c, c === cat0)).join("");
  const val = n => document.querySelector(`input[name="${n}"]:checked`).value;

  const PAGE = 20;
  let shownN = PAGE;
  function item(ev) {
    return `<li class="ev${ev.long ? " ev--long" : ""}">
      <p class="ev__head"><span class="num">${ev.long ? "長期展" : range(ev)}</span><small class="tagchip">${esc(ev.cats.join("、"))}</small>${ev.free ? `<small class="tagchip tagchip--free">免費</small>` : ""}</p>
      <p class="ev__title">${esc(ev.title)}</p>
      <p class="ev__place">${esc(ev.cities.join("、"))}${ev.place ? "　" + esc(ev.place) : ""}</p>
      <p class="ev__act"><a class="linkchip" href="${safeUrl(ev.url)}">詳情</a>
      <button type="button" class="linkchip" data-save="${esc(ev.title)}" data-url="${safeUrl(ev.url)}" aria-label="存到待去清單">存到待去</button></p>
    </li>`;
  }

  // 新聞：市集報導跟縣市走（標題含縣市名或簡稱，臺台互通）；民生快訊全國不篩
  const newsItem = n => `
    <li class="todo-item"><span style="flex:1;overflow-wrap:anywhere">${esc(n.title)}<small class="tagchip">${esc(n.source)}</small></span>
    <a class="linkchip" href="${safeUrl(n.url)}" style="font-size:var(--text-xs)">看報導</a></li>`;
  $("#life-list").innerHTML = (D.lifeNews || []).length ? D.lifeNews.map(newsItem).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">這幾天的新聞沒有停水停電、漲價類的民生消息。</li>';
  const norm = s => s.replace(/臺/g, "台");
  const ALIAS = { 高雄: ["高市"], 台北: ["北市"], 台中: ["中市"], 台南: ["南市"] };
  const names = c => { const b = c.replace(/[市縣]$/, ""); return [c, b, ...(ALIAS[b] || [])]; };
  function renderNews(city) {
    const all = D.marketNews || [];
    const list = city === "all" ? all : all.filter(n => names(city).some(k => norm(n.title).includes(k)));
    $("#market-sec").hidden = !list.length;
    $("#market-list").innerHTML = list.map(newsItem).join("");
  }

  function render() {
    const city = val("city"), cat = val("cat"), time = val("time");
    try { localStorage.setItem(LS, JSON.stringify({ city, cat })); } catch (err) {}
    const list = evs.filter(e => (city === "all" || e.cities.includes(city)) && (cat === "all" || e.cats.includes(cat)) && (time === "two" || e.wk));
    $("#ev-list").innerHTML = list.length ? list.slice(0, shownN).map(item).join("")
      : `<li class="result-note" style="padding:var(--space-2xs) 0">${city === "all" ? "" : esc(city)}${time === "wk" ? "這個週末" : "兩週內"}沒有${cat === "all" ? "" : "「" + esc(cat) + "」類"}活動。可以換個縣市或類別看看。</li>`;
    $("#ev-count").textContent = list.length ? `共 ${list.length} 筆` : "";
    const more = $("#ev-more");
    more.hidden = list.length <= shownN;
    more.textContent = "顯示更多（還有 " + (list.length - shownN) + " 筆）";
    renderNews(city);
  }
  $("#ev-more").addEventListener("click", () => { shownN += PAGE; render(); });
  for (const id of ["#city-keys", "#cat-keys", "#time-keys"]) $(id).addEventListener("change", () => { shownN = PAGE; render(); });
  render();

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

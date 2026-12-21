/* 活動快報：單一藝文活動清單（地區多選＋類別開關＋時間）＋新聞快訊；「存到待去」寫進待去清單
   地區用 Q 版台灣地圖（內政部國土測繪中心縣市界線簡化，site/data/twmap.js）在 <dialog> 裡多選 */
(function () {
  "use strict";
  const D = window.DATA_EVENTS;
  if (!D) {
    const m = document.querySelector("main");
    if (m) m.insertAdjacentHTML("afterbegin", '<p class="result-note" role="alert">資料載入失敗，請重新整理。</p>');
    return;
  }
  const M = window.DATA_TWMAP;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u) ? esc(u) : "";
  const LS = "jdxs_events_filter_v2", LS_OLD = "jdxs_events_filter_v1";
  const SVGNS = "http://www.w3.org/2000/svg";

  $("#ev-updated").textContent = "上次更新 " + D.updated + "。";
  const evs = D.events || [];
  const fmtD = s => s ? Number(s.slice(5, 7)) + "/" + Number(s.slice(8, 10)) : "";
  const range = ev => ev.start === ev.end ? fmtD(ev.start) : fmtD(ev.start) + "–" + fmtD(ev.end);

  // 22 縣市（地圖的順序：北到南、離島最後）；地圖檔沒載到時退回資料裡有的縣市
  const ALL_CITIES = M ? M.counties.map(c => c.name) : [...new Set(evs.flatMap(e => e.cities))];
  // 類別：固定順序，只列資料有的；「節慶市集」放最後
  const catOrder = ["親子", "音樂", "戲劇", "舞蹈", "展覽", "講座", "電影", "演唱會", "綜藝", "獨立音樂", "閱讀", "研習課程", "競賽", "徵選", "其他", "節慶市集"];
  const cats = catOrder.filter(c => evs.some(e => e.cats.includes(c)));

  // ── 狀態：picked＝選的縣市（空＝全部）、off＝關掉的類別 ──
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(LS)); } catch (err) {}
  if (!saved) {
    saved = {};
    try {
      const old = JSON.parse(localStorage.getItem(LS_OLD));
      if (old && old.city && old.city !== "all") saved.cities = [old.city];
    } catch (err) {}
  }
  const picked = new Set((Array.isArray(saved.cities) ? saved.cities : []).filter(c => ALL_CITIES.includes(c)));
  const off = new Set((Array.isArray(saved.off) ? saved.off : []).filter(c => cats.includes(c)));
  const store = () => { try { localStorage.setItem(LS, JSON.stringify({ cities: [...picked], off: [...off] })); } catch (err) {} };
  const timeVal = () => document.querySelector('input[name="time"]:checked').value;

  // 有結束日而且早於今天（本地日期）的不顯示；長期活動照原邏輯
  const localToday = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const notEnded = (e, today) => e.long || !e.end || e.end >= today;
  const inTime = e => (timeVal() === "two" || e.wk) && notEnded(e, localToday());
  const inCity = e => !picked.size || e.cities.some(c => picked.has(c));
  const inCat = e => e.cats.some(c => !off.has(c));

  // ── 清單 ──
  const PAGE = 20;
  let shownN = PAGE;
  // 已存到待去清單的（名稱截 40 字，與存入時一致；或網址相同）
  function savedKeys() {
    const names = new Set(), urls = new Set();
    try {
      const s = JSON.parse(localStorage.getItem("jdxs_wanted_v1"));
      for (const it of (s && Array.isArray(s.items) ? s.items : [])) { if (it.name) names.add(it.name); if (it.url) urls.add(it.url); }
    } catch (err) {}
    return { names, urls };
  }
  function item(ev, sv) {
    const saved = sv && (sv.names.has(String(ev.title).slice(0, 40)) || (/^https?:\/\//i.test(ev.url) && sv.urls.has(ev.url)));
    return `<li class="ev${ev.long ? " ev--long" : ""}">
      <p class="ev__head"><span class="num">${ev.long ? "長期展" : range(ev)}</span><small class="tagchip">${esc(ev.cats.join("、"))}</small>${ev.free ? `<small class="tagchip tagchip--free">免費</small>` : ""}</p>
      <p class="ev__title">${esc(ev.title)}</p>
      <p class="ev__place">${esc(ev.cities.join("、"))}${ev.place ? "　" + esc(ev.place) : ""}${ev.src ? `<small class="ev__src">　來源：${esc(ev.src)}</small>` : ""}</p>
      <p class="ev__act"><a class="linkchip" href="${safeUrl(ev.url)}">詳情</a>
      <button type="button" class="linkchip" data-save="${esc(ev.title)}" data-url="${safeUrl(ev.url)}" data-end="${ev.long ? "" : esc(ev.end || "")}" aria-label="存到待去清單：${esc(ev.title)}"${saved ? " disabled" : ""}>${saved ? "已存入" : "存到待去"}</button></p>
    </li>`;
  }

  // 新聞：市集報導跟地區走（標題含縣市名或常見簡稱，臺台互通）；民生快訊全國不篩
  const newsItem = n => `
    <li class="todo-item"><span style="flex:1;overflow-wrap:anywhere">${esc(n.title)}<small class="tagchip">${esc(n.source)}</small></span>
    <a class="linkchip" href="${safeUrl(n.url)}" style="font-size:var(--text-xs)">看報導</a></li>`;
  $("#life-list").innerHTML = (D.lifeNews || []).length ? D.lifeNews.map(newsItem).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">這幾天的新聞沒有停水停電、漲價類的民生消息。</li>';
  const norm = s => s.replace(/臺/g, "台");
  // 常見簡稱；「北市」前面不能是「新」，免得新北市的新聞算到台北
  const ALIAS = {
    台北市: [/(?<!新)北市/], 新北市: [], 基隆市: [/基市/], 桃園市: [/桃市/], 新竹市: [/竹市/], 新竹縣: [/竹縣/],
    台中市: [/中市/], 台南市: [/南市/], 高雄市: [/高市/], 嘉義市: [/嘉市/], 嘉義縣: [/嘉縣/],
    彰化縣: [/彰縣/], 雲林縣: [/雲縣/], 南投縣: [/投縣/], 屏東縣: [/屏縣/], 宜蘭縣: [/宜縣/], 花蓮縣: [/花縣/], 台東縣: [/東縣/],
    連江縣: [/馬祖/],
  };
  const hits = (title, c) => {
    const t = norm(title), base = c.replace(/[市縣]$/, "");
    return t.includes(c) || t.includes(base) || (ALIAS[c] || []).some(re => re.test(t));
  };
  function renderNews() {
    const all = D.marketNews || [];
    const list = picked.size ? all.filter(n => [...picked].some(c => hits(n.title, c))) : all;
    $("#market-sec").hidden = !list.length;
    $("#market-list").innerHTML = list.map(newsItem).join("");
  }

  // ── 類別開關 ──
  $("#cat-keys").innerHTML = cats.map(c =>
    `<button type="button" class="ev-tog" data-cat="${esc(c)}" aria-pressed="true"><span>${esc(c)}</span><small class="num"></small></button>`).join("");
  function renderCats() {
    const base = evs.filter(e => inTime(e) && inCity(e));
    for (const b of document.querySelectorAll("#cat-keys [data-cat]")) {
      const c = b.dataset.cat, n = base.filter(e => e.cats.includes(c)).length;
      b.setAttribute("aria-pressed", String(!off.has(c)));
      b.classList.toggle("is-zero", !n);
      b.querySelector("small").textContent = n;
      b.setAttribute("aria-label", `${c}，${n} 筆，${off.has(c) ? "不顯示" : "顯示"}`);
    }
  }
  $("#cat-keys").addEventListener("click", e => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    const c = b.dataset.cat;
    off.has(c) ? off.delete(c) : off.add(c);
    shownN = PAGE; render();
  });
  const setAll = on => { off.clear(); if (!on) cats.forEach(c => off.add(c)); shownN = PAGE; render(); };
  $("#cat-all").addEventListener("click", () => setAll(true));
  $("#cat-none").addEventListener("click", () => setAll(false));

  // ── 地區列（頁面上）──
  function renderRegion() {
    const box = $("#region-chips");
    box.innerHTML = picked.size
      ? ALL_CITIES.filter(c => picked.has(c)).map(c =>
          `<button type="button" class="ev-chip" data-unpick="${esc(c)}" aria-label="取消 ${esc(c)}">${esc(c)}<span aria-hidden="true">×</span></button>`).join("")
      : '<span class="ev-region__all">全部縣市</span>';
    $("#region-open").textContent = picked.size ? "改地區" : "選地區";
  }
  $("#region-chips").addEventListener("click", e => {
    const b = e.target.closest("[data-unpick]");
    if (!b) return;
    picked.delete(b.dataset.unpick);
    shownN = PAGE; render();
    // 取消後焦點留在地區列（被點的籤已經不見）
    const next = $("#region-chips [data-unpick]") || $("#region-open");
    next.focus();
  });

  // ── 主畫面 ──
  function render() {
    store();
    const time = timeVal();
    const list = evs.filter(e => inTime(e) && inCity(e) && inCat(e));
    const where = picked.size ? ALL_CITIES.filter(c => picked.has(c)).join("、") : "";
    const ul = $("#ev-list");
    if (off.size === cats.length) {
      ul.innerHTML = `<li class="ev-empty"><p>沒有選任何類別。</p><button type="button" class="linkchip" data-allcats>全部類別都顯示</button></li>`;
    } else {
      ul.innerHTML = list.length ? (sv => list.slice(0, shownN).map(ev => item(ev, sv)).join(""))(savedKeys())
        : `<li class="ev-empty"><p>${esc(where)}${time === "wk" ? "這個週末" : "兩週內"}沒有符合的活動。可以多開幾個類別或換個地區看看。</p></li>`;
    }
    $("#ev-count").textContent = list.length ? `共 ${list.length} 筆` : "";
    const more = $("#ev-more");
    more.hidden = list.length <= shownN;
    more.textContent = "顯示更多（還有 " + (list.length - shownN) + " 筆）";
    renderCats();
    renderRegion();
    renderNews();
    if (dlg && dlg.open) renderMap();
  }
  $("#ev-list").addEventListener("click", e => { if (e.target.closest("[data-allcats]")) { setAll(true); $("#cat-all").focus(); } });
  $("#ev-more").addEventListener("click", () => { shownN += PAGE; render(); });
  $("#time-keys").addEventListener("change", () => { shownN = PAGE; render(); });

  // ── 地圖 Modal ──
  const dlg = $("#region-dlg");
  const COLORS = ["var(--color-sugar)", "var(--color-accent)", "var(--color-mint)", "var(--color-accent-3)", "var(--color-sand)", "var(--color-hill-2)"];
  // 相鄰縣市不同色（手排，6 色輪替）
  const COLOR_OF = {
    基隆市: 3, 台北市: 1, 新北市: 0, 桃園市: 2, 新竹縣: 4, 新竹市: 3, 苗栗縣: 1, 宜蘭縣: 2, 台中市: 3, 彰化縣: 0,
    南投縣: 2, 雲林縣: 4, 嘉義縣: 1, 嘉義市: 0, 花蓮縣: 4, 台南市: 2, 高雄市: 0, 台東縣: 3, 屏東縣: 1,
    澎湖縣: 1, 金門縣: 2, 連江縣: 3,
  };
  let mapBuilt = false;
  const el = (tag, attrs) => { const n = document.createElementNS(SVGNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
  function buildMap() {
    if (mapBuilt || !M) return;
    mapBuilt = true;
    const svg = el("svg", { viewBox: M.viewBox, role: "group", "aria-label": "台灣縣市地圖，點選縣市" });
    const under = el("g", { class: "tw-under", "aria-hidden": "true" });
    const shapes = el("g", { class: "tw-shapes" });
    const sel = el("g", { class: "tw-sel", "aria-hidden": "true" });
    const labels = el("g", { class: "tw-labels", "aria-hidden": "true" });
    for (const c of M.counties) {
      const color = COLORS[COLOR_OF[c.name] ?? 0];
      if (c.bubble) {
        const [x, y, w, h] = c.bubble;
        under.appendChild(el("rect", { x, y, width: w, height: h, rx: 14, class: "tw-bubble", "data-c": c.name }));
        under.appendChild(el("path", { d: c.d, class: "tw-isle" }));
      } else {
        under.appendChild(el("path", { d: c.d }));
      }
      const p = el("path", { d: c.d, class: "tw-c", tabindex: "0", role: "button", "data-c": c.name, style: "--c:" + color });
      shapes.appendChild(p);
      const t = el("text", { x: c.label[0], y: c.label[1], class: "tw-lbl" + (c.bubble ? " tw-lbl--bubble" : ""), "data-c": c.name, "text-anchor": c.anchor || "middle" });
      const name = el("tspan", {}); name.textContent = c.short;
      const num = el("tspan", c.bubble ? { class: "tw-n", dx: 4 } : { class: "tw-n", x: c.label[0], dy: 11 });
      t.append(name, num);
      if (c.dot) {
        // 小縣市：引線＋海上標籤，標籤底下放一塊透明點擊區
        labels.appendChild(el("line", { x1: c.dot[0], y1: c.dot[1], x2: c.label[0], y2: c.label[1] + 3, class: "tw-lead" }));
        labels.appendChild(el("circle", { cx: c.dot[0], cy: c.dot[1], r: 1.8, class: "tw-dot" }));
        labels.appendChild(el("rect", { x: c.label[0] - 20, y: c.label[1] - 13, width: 40, height: 30, rx: 8, class: "tw-hit", "data-c": c.name }));
      }
      labels.appendChild(t);
    }
    svg.append(under, shapes, sel, labels);
    $("#region-map").appendChild(svg);

    const toggle = name => {
      picked.has(name) ? picked.delete(name) : picked.add(name);
      shownN = PAGE; render();
    };
    svg.addEventListener("click", e => {
      const t = e.target.closest("[data-c]");
      if (!t) return;
      toggle(t.dataset.c);
    });
    svg.addEventListener("keydown", e => {
      const t = e.target.closest(".tw-c");
      if (!t || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      toggle(t.dataset.c);
    });
    // 焦點框：另畫一層在最上面，避免被旁邊縣市蓋住
    svg.addEventListener("focusin", e => {
      const t = e.target.closest(".tw-c");
      svg.querySelector(".tw-focus")?.remove();
      if (!t || !t.matches(":focus-visible")) return;   // 滑鼠／手指點的不畫框，鍵盤才畫
      labels.before(el("path", { d: t.getAttribute("d"), class: "tw-focus", "aria-hidden": "true" }));
    });
    svg.addEventListener("focusout", () => svg.querySelector(".tw-focus")?.remove());
  }
  function renderMap() {
    if (!M) return;
    const base = evs.filter(e => inTime(e) && inCat(e));
    const n = {};
    for (const e of base) for (const c of e.cities) n[c] = (n[c] || 0) + 1;
    const svg = $("#region-map svg");
    const sel = svg.querySelector(".tw-sel");
    sel.replaceChildren();
    for (const p of svg.querySelectorAll(".tw-c")) {
      const c = p.dataset.c, on = picked.has(c), k = n[c] || 0;
      p.setAttribute("aria-pressed", String(on));
      p.setAttribute("aria-label", `${c}，${k} 筆活動`);
      p.classList.toggle("is-zero", !k);
      if (on) sel.appendChild(el("path", { d: p.getAttribute("d"), class: "tw-on", style: p.getAttribute("style") }));
    }
    for (const t of svg.querySelectorAll(".tw-lbl")) {
      const c = t.dataset.c;
      t.classList.toggle("is-on", picked.has(c));
      t.lastChild.textContent = n[c] || 0;
    }
    for (const b of svg.querySelectorAll(".tw-bubble")) b.classList.toggle("is-on", picked.has(b.dataset.c));
    const total = evs.filter(e => inTime(e) && inCity(e) && inCat(e)).length;
    $("#region-picked").textContent = picked.size
      ? "已選：" + ALL_CITIES.filter(c => picked.has(c)).join("、")
      : "還沒選＝看全部縣市";
    $("#region-ok").textContent = `完成（${total} 筆活動）`;
    $("#region-clear").disabled = !picked.size;
  }
  const opener = $("#region-open");
  if (!M || !dlg || typeof dlg.showModal !== "function") {
    opener.hidden = true;   // 地圖檔或 <dialog> 不支援：只留地區小籤可取消
  } else {
    opener.addEventListener("click", () => {
      buildMap();
      renderMap();
      dlg.showModal();
    });
    const close = () => dlg.close();
    $("#region-ok").addEventListener("click", close);
    $("#region-x").addEventListener("click", close);
    $("#region-clear").addEventListener("click", () => { picked.clear(); shownN = PAGE; render(); });
    // 點背景（dialog 本身，內容外面）關閉
    dlg.addEventListener("click", e => { if (e.target === dlg) close(); });
    dlg.addEventListener("close", () => opener.focus());
  }

  render();

  // 存到待去清單（跟 wanted.html 同一份 localStorage）
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-save]");
    if (!b) return;
    let store;
    try { store = JSON.parse(localStorage.getItem("jdxs_wanted_v1")) || { items: [] }; } catch (err) { store = { items: [] }; }
    if (!Array.isArray(store.items)) store.items = [];
    const nm = b.dataset.save.slice(0, 40);
    if (store.items.some(it => it.name === nm || (b.dataset.url && it.url === b.dataset.url))) { b.textContent = "已在清單"; b.disabled = true; return; }
    store.items.unshift({
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      name: nm, url: b.dataset.url, tag: "spot", note: "",
      status: "want", lat: null, lon: null, created: Date.now(),
      end: b.dataset.end || undefined,   // 推播「收藏的活動快結束」用
    });
    try { localStorage.setItem("jdxs_wanted_v1", JSON.stringify(store)); } catch (err) {}
    b.textContent = "已存入";
    b.disabled = true;
  });
})();

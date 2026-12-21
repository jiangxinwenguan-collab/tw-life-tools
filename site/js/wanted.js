/* 待去清單：連結＋名稱＋分類＋想去/去過；自訂清單、離我最近、Leaflet＋OSM 彩色標點；
   KML/CSV 匯出；Android 分享接收。存 localStorage，登入後由 account.js 同步到自己的帳號。
   2026-12：參考 Wanderlog／Funliday／Google 清單／Yaay 補功能（文件/細節/行程App功能研究-2026-12.md）。 */
(function () {
  "use strict";
  const F = window.jdxsFilter;   // 分類、營業時間、篩選：wanted-filter.js
  const A = window.jdxsAuto;     // 自動分類：wanted-auto.js
  const $ = s => document.querySelector(s);
  const LS = "jdxs_wanted_v1";
  const TAGS = { food: "美食", spot: "景點", shop: "店家", other: "其他" };
  // 地圖標記顏色跟分類走（Leaflet 的 SVG 吃不到 CSS 變數，用近似主題色的實色）
  const TAG_COLOR = { food: "#e05a4e", spot: "#3673c5", shop: "#b98a4e", other: "#7a7f88" };
  const BEEN_COLOR = "#9aa0a6";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u) ? esc(u) : "";
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };

  // ── 每筆資料逐欄檢查（載入、匯入、分享連結、共編都過這裡）：只留認得的欄位，照原本的欄位順序重建，正常資料洗完內容不變 ──
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const newId = () => Date.now() + "" + Math.floor(Math.random() * 100000);
  const txt = n => v => String(v == null ? "" : v).slice(0, n);
  const numIn = (lo, hi, int) => v => {
    let n = Number(v);
    if (!Number.isFinite(n)) n = 0;
    if (int) n = Math.floor(n);
    return Math.min(hi, Math.max(lo, n));
  };
  const coord = max => v => {
    const n = typeof v === "string" && v.trim() ? Number(v) : v;
    return typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max ? n : null;
  };
  const ITEM_FIELDS = {
    id: v => (typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v)) || (Number.isSafeInteger(v) && v >= 0) ? v : newId(),
    name: txt(200),
    url: v => typeof v === "string" && /^https?:\/\//i.test(v) ? v.slice(0, 4000) : "",
    tag: v => typeof v === "string" && own(TAGS, v) ? v : "other",
    note: txt(2000),
    status: v => v === "been" ? "been" : "want",
    list: txt(40),
    lat: coord(90), lon: coord(180),
    created: numIn(0, 1e14, false),
    ty: v => Array.isArray(v) ? v.filter(s => typeof s === "string").slice(0, 5).map(s => s.slice(0, 20)) : [],
    co: txt(60), ci: txt(60), di: txt(60), ad: txt(300), hr: txt(1000), shut: txt(20),
    g: v => (typeof v === "string" || typeof v === "number") && /^\d{0,30}$/.test(String(v)) ? v : "",
    stars: numIn(0, 5, true),
    cost: numIn(0, 1e10, false),
    day: numIn(0, 31, true),
    ord: numIn(-1e16, 1e16, false),
    end: txt(30),   // 活動結束日（親子、活動頁收藏時帶的，推播用）
  };
  function cleanItem(x) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return null;
    const out = {};
    for (const k of Object.keys(x)) if (own(ITEM_FIELDS, k) && x[k] !== undefined) out[k] = ITEM_FIELDS[k](x[k]);
    if (!out.name) return null;
    if (!own(out, "id")) out.id = newId();
    return out;
  }
  const cleanItems = a => Array.isArray(a) ? a.map(cleanItem).filter(Boolean) : [];
  const cleanPack = a => Array.isArray(a) ? a.filter(p => p && typeof p === "object" && !Array.isArray(p)) : null;
  // 顯示用：天數、星等一律是範圍內的整數
  const dayOf = x => { const n = Math.floor(Number(x.day) || 0); return n > 0 && n <= 31 ? n : 0; };
  const starsOf = x => Math.min(5, Math.max(0, Math.floor(Number(x.stars) || 0)));

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(LS));
      if (d && Array.isArray(d.items)) {
        const before = JSON.stringify(d.items);
        d.items = cleanItems(d.items);
        if (JSON.stringify(d.items) !== before) {   // 洗掉了東西才寫回
          try { localStorage.setItem(LS, JSON.stringify(d)); } catch (e) {}
        }
        return d;
      }
    } catch (e) { /* 壞檔當空 */ }
    return { items: [] };
  }
  function save() {
    try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) {}
    document.dispatchEvent(new CustomEvent("jdxs:saved", { detail: { remote: window.__jdxsRemoteWrite || false } }));
  }
  let store = load();
  store.pack = store.pack || {};    // 行李打包清單：清單名 → [{g,t,c}]
  store.split = store.split || {};  // 預算分攤人數：清單名 → 人數
  let placingId = null;          // 正在標位置的那一筆
  let mePos = null;              // 現在位置 [lat, lon]（只放記憶體，不存檔）
  let groupSel = "all";          // 目前看的清單
  let lastShown = store.items;   // 目前清單畫面顯示的那些（地圖跟著畫）
  let planMode = false;          // 排行程模式（選了特定清單才有）
  const DAY_COLOR = ["#3673c5", "#e05a4e", "#2c8a5b", "#b9712e", "#7a5bbf", "#2c7f8a", "#c25c8a"];
  const CH = d => `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="${d === "up" ? "M6 14l6-6 6 6" : "M6 10l6 6 6-6"}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  // ── 分享接收（Android share target 會帶 ?url/text/title 進來） ──
  const sp = new URLSearchParams(location.search);
  const sharedRaw = [sp.get("url"), sp.get("text"), sp.get("title")].filter(Boolean).join(" ");
  let pendingCap = "";   // 分享帶來的文案：先存著，加入時放進備註
  let pendingMap = null; // Google 地圖分享來的 { full 完整店名, addr 地址 }
  if (sharedRaw) {
    const um = sharedRaw.match(/https?:\/\/\S+/);
    if (um) $("#w-url").value = um[0];
    // 分享文字去掉網址和 hashtag，剩下的當文案
    pendingCap = sharedRaw.replace(/https?:\/\/\S+/g, " ").replace(/#\S+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    const title = (sp.get("title") || "").trim();
    if (title && !/^https?:/.test(title)) $("#w-name").value = title.slice(0, 40);
    else if (pendingCap) $("#w-name").value = pendingCap.split(/[，。！!？?\n]/)[0].slice(0, 20);   // 沒標題就拿文案第一句當名字
    const note = $("#share-note");
    note.hidden = false;
    if (um && A.isMaps(um[0])) {
      pendingMap = A.fromShare(title, [sp.get("text"), sp.get("url")].filter(Boolean).join("\n"));
      $("#w-name").value = pendingMap.name || (A.fromUrl(um[0]).name || "").slice(0, 40);
      pendingCap = "";   // 店名和地址各有欄位，不用再塞備註
    }
    note.textContent = pendingMap
      ? ($("#w-name").value ? "收到 Google 地圖的店，按「加入」就會自動分類。" : "收到 Google 地圖的連結，但裡面沒有店名。打上店名再按「加入」。")
      : pendingCap
      ? "收到分享的連結，文案會一起存進備註。名字對不對看一下，按「加入」。"
      : "收到分享的連結，取個名字按「加入」就存起來。";
    $("#w-name").focus();
    history.replaceState(null, "", location.pathname);   // 清掉網址參數，重新整理不會重複觸發
  }

  // ── 自訂清單（群組） ──
  // 共編中的清單就算被清到 0 筆也要留著籤，不然切不回去、停不了共編
  const groupsOf = () => [...new Set([...store.items.map(i => i.list), ...Object.keys(store.rooms || {})].filter(Boolean))];
  function renderGroupSelect() {
    const sel = $("#w-group");
    const cur = sel.value;
    sel.innerHTML = `<option value="">不分清單</option>` +
      groupsOf().map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join("") +
      `<option value="__new">＋新清單…</option>`;
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    if (pendingMap && !cur) {
      const from = store.items.find(x => x.g && x.list);
      if (from) sel.value = from.list;
    }
  }
  let prevGroup = "";   // 選「＋新清單…」之前的值，取消或留空時退回
  $("#w-group").addEventListener("focus", () => { if ($("#w-group").value !== "__new") prevGroup = $("#w-group").value; });
  $("#w-group").addEventListener("change", () => {
    if ($("#w-group").value !== "__new") { prevGroup = $("#w-group").value; return; }
    const name = (prompt("新清單名稱（例：台南二日、宜蘭）：") || "").trim().slice(0, 20);
    renderGroupSelect();
    const sel = $("#w-group");
    if (!name) { sel.value = [...sel.options].some(o => o.value === prevGroup) ? prevGroup : ""; return; }
    if (![...sel.options].some(o => o.value === name)) sel.insertAdjacentHTML("beforeend", `<option value="${esc(name)}">${esc(name)}</option>`);
    sel.value = name;
    prevGroup = name;
  });
  function renderGroupChips() {
    const gs = groupsOf();
    const box = $("#w-groups");
    box.hidden = !gs.length;
    if (!gs.includes(groupSel) && groupSel !== "all") groupSel = "all";
    box.innerHTML = `<label class="key"><input type="radio" name="wgroup" value="all"${groupSel === "all" ? " checked" : ""}><span>全部清單</span></label>` +
      gs.map(g => `<label class="key"><input type="radio" name="wgroup" value="${esc(g)}"${groupSel === g ? " checked" : ""}><span>${esc(g)}</span></label>`).join("");
    const pb = $("#w-plan");
    if (groupSel === "all") { planMode = false; pb.hidden = true; }
    else { pb.hidden = false; pb.textContent = planMode ? "回一般清單" : "排行程"; }
    const noPlan = !(groupSel !== "all" && planMode);
    $("#w-ics").hidden = noPlan;
    $("#w-opt").hidden = noPlan;
    $("#w-print").hidden = noPlan;
    $("#w-share").hidden = groupSel === "all";
    $("#w-pack").hidden = groupSel === "all";
    if (groupSel === "all") $("#w-share-box").hidden = true;
    else renderPack();
  }
  $("#w-groups").addEventListener("change", () => {
    groupSel = document.querySelector('input[name="wgroup"]:checked').value;
    limit = PAGE;
    render();
  });
  $("#w-plan").addEventListener("click", () => { planMode = !planMode; render(); });

  // ── 每日行程（仿 Wanderlog：天數分組＋地圖照順序連線） ──
  const planSibs = d => {
    const f = filterSel();
    return store.items
      .filter(x => x.list === groupSel && dayOf(x) === d && (f === "all" || x.status === f) && (d > 0 || F.match(x)))
      .sort((a, b) => (a.ord ?? a.created) - (b.ord ?? b.created));
  };
  // 兩站之間：直線距離＋估時（路線係數 1.3；步行 4.5 km/h、市區開車 30 km/h。只是估，不是導航）
  function legHtml(a, b) {
    if (a.lat == null || b.lat == null) return "";
    const km = distKm([a.lat, a.lon], [b.lat, b.lon]);
    const road = km * 1.3;
    const mins = v => Math.max(1, Math.round(v));
    return `<li class="plan-leg">↓ 直線 ${fmtKm(km)}｜步行約 ${mins(road / 4.5 * 60)} 分、開車約 ${mins(road / 30 * 60)} 分（估）</li>`;
  }
  const nt = v => "NT$" + Math.round(v).toLocaleString("zh-TW");
  function renderPlan(shown) {
    const days = [...new Set(shown.map(dayOf))].sort((a, b) => (a || 99) - (b || 99));
    if (!days.includes(0)) days.push(0);
    // 預算（仿 Wanderlog／Funliday 旅費）：每筆填預估花費，算每天小計、總計、每人分攤
    const total = store.items.filter(x => x.list === groupSel).reduce((s, x) => s + (Number(x.cost) || 0), 0);
    const pax = Math.max(1, Number(store.split[groupSel]) || 1);
    $("#w-list").innerHTML = days.map(d => {
      const arr = planSibs(d);
      const col = d ? DAY_COLOR[(d - 1) % DAY_COLOR.length] : "";
      const sub = arr.reduce((s, x) => s + (Number(x.cost) || 0), 0);
      return `<li class="plan-day">${d ? `<span class="plan-no" style="background:${col}">${d}</span>第 ${d} 天` : "還沒排天的" + (arr.length > PAGE ? "（" + arr.length + " 筆，先列 " + PAGE + " 筆，用篩選縮小）" : "")}${sub ? `<small class="tagchip">${nt(sub)}</small>` : ""}</li>` +
        (arr.length ? (d ? arr : arr.slice(0, PAGE)).map((it, i) => `${d && i ? legHtml(arr[i - 1], it) : ""}
        <li class="todo-item" data-id="${esc(it.id)}">
          <span class="plan-no"${d ? ` style="background:${col}"` : ""}>${d ? i + 1 : "–"}</span>
          <span class="plan-name">${esc(it.name)}${it.lat == null ? `<small class="tagchip">沒標位置</small>` : ""}</span>
          <span class="plan-ctl">
            ${it.lat == null ? `<button type="button" class="todo-edit" data-place aria-label="標位置">標位置</button>` : ""}
            <select data-f="day" aria-label="第幾天">
              <option value="">未排</option>
              ${[1, 2, 3, 4, 5, 6, 7].map(n => `<option value="${n}"${dayOf(it) === n ? " selected" : ""}>第${n}天</option>`).join("")}
            </select>
            <input type="number" data-f="cost" min="0" max="9999999" inputmode="numeric" placeholder="花費" aria-label="預估花費" value="${Number(it.cost) || ""}">
            <button type="button" class="todo-edit" data-move="up" aria-label="往前移">${CH("up")}</button>
            <button type="button" class="todo-edit" data-move="down" aria-label="往後移">${CH("down")}</button>
          </span>
        </li>`).join("") : `<li class="result-note" style="padding:0 0 var(--space-2xs)">${d ? "這天還沒有行程，用每筆的「第幾天」選單加進來。" : "都排好了。"}</li>`);
    }).join("") + (total ? `
      <li class="plan-total">預估花費 <strong>${nt(total)}</strong>｜
        <label>人數 <input type="number" data-f="pax" min="1" max="99" inputmode="numeric" value="${pax}" aria-label="分攤人數"></label>
        ${pax > 1 ? `→ 每人約 <strong>${nt(total / pax)}</strong>` : ""}
      </li>` : "");
  }

  // ── 距離（離我最近） ──
  function distKm(a, b) {
    const d2r = Math.PI / 180;
    const dLat = (b[0] - a[0]) * d2r, dLon = (b[1] - a[1]) * d2r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * d2r) * Math.cos(b[0] * d2r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }
  const fmtKm = k => k < 1 ? Math.round(k * 1000) + " m" : (k < 10 ? k.toFixed(1) : String(Math.round(k))) + " km";
  $("#w-near").addEventListener("change", () => {
    if ($("#w-near").checked && !mePos) $("#geo-me").click();   // 還沒定位就先定位，好了會重畫
    render();
  });

  // ── 新增 ──
  $("#w-form").addEventListener("submit", e => {
    e.preventDefault();
    const name = $("#w-name").value.trim();
    if (!name) return;
    let url = $("#w-url").value.trim();
    // 沒寫 http(s):// 但看起來像網域，自動補 https://
    if (url && !/^https?:\/\//i.test(url) && /^[^\s\/@]+\.[a-z]{2,}(?:[\/?#]\S*)?$/i.test(url)) url = "https://" + url;
    const g = $("#w-group").value;
    const maps = A.isMaps(url), here = A.fromUrl(url);
    if (!maps) pendingMap = null;   // 連結被換掉了，分享來的地址就不算數
    const dup = store.items.find(x => (url && x.url === url) || (here.g && x.g === here.g) || (maps && x.name === name));
    if (dup && !confirm("清單裡已經有「" + dup.name + "」，還要再加一筆？")) return;
    const it = {
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      name, url: /^https?:\/\//i.test(url) ? url : "",
      tag: $("#w-tag").value, note: pendingCap, status: "want",
      list: g === "__new" ? "" : g,
      lat: here.lat == null ? null : here.lat, lon: here.lon == null ? null : here.lon, created: Date.now(),
    };
    if (here.g) it.g = here.g;
    if (it.tag === "food") it.ty = A.types((pendingMap && pendingMap.full) || here.name || name);
    if (pendingMap && pendingMap.addr) { it.ad = pendingMap.addr; Object.assign(it, A.region(it.ad)); }
    store.items.unshift(it);
    pendingCap = ""; pendingMap = null;
    $("#w-name").value = ""; $("#w-url").value = "";
    $("#share-note").hidden = true;
    save(); render();
    if (maps) { tellAuto(it.id, true); fillFromOsm(it.id); }
    else {
      const sn = $("#share-note");
      sn.hidden = false;
      sn.textContent = "已加入「" + name + "」" + (lastShown.includes(it) ? "。" : "，目前的篩選看不到它。");
    }
  });
  // 自動填了什麼、還缺什麼，說清楚，旁邊就能改
  function tellAuto(id, busy, byName) {
    const it = store.items.find(x => x.id === id);
    if (!it) return;
    const got = [...(it.ty || []), F.place(it) || it.co].filter(Boolean), miss = [it.tag === "food" && !(it.ty || []).length && "類型", !it.ci && "地區"].filter(Boolean);
    const note = $("#share-note");
    note.hidden = false;
    note.innerHTML = `加入了「${esc(it.name)}」${got.length ? "，自動填：" + esc(got.join("、")) : ""}。` +
      (busy ? "正在查地區…" : (byName ? "地區是用店名查的，有分店的話確認一下。" : "") + (miss.length ? esc(miss.join("和") + "查不到，要自己選。") : "")) +
      (lastShown.includes(it) ? "" : "目前的篩選看不到它。") +
      (busy ? "" : ` <button type="button" class="linkchip" data-fix="${esc(id)}">${miss.length ? "去選" : "不對，改一下"}</button>`);
  }
  $("#share-note").addEventListener("click", e => {
    const b = e.target.closest("[data-fix]");
    if (!b) return;
    F.clear();
    document.querySelector('input[name="wfilter"][value="all"]').checked = true;
    $("#w-sort").value = "";
    groupSel = "all"; planMode = false; editId = b.dataset.fix; limit = Math.max(PAGE, store.items.findIndex(x => x.id === editId) + 1);
    render();
    const li = [...document.querySelectorAll("#w-list .todo-item")].find(x => x.dataset.id === editId);
    if (li) li.scrollIntoView({ block: "start" });
  });
  async function fillFromOsm(id) {
    const find = () => store.items.find(x => x.id === id);   // 等的時候清單可能被共編或同步換過，用代號重找
    let o = null;
    try { o = await A.lookup(find()); } catch (e) { /* 查不到就留給使用者自己選 */ }
    const it = find();
    if (!it) return;
    const byName = !!o && !it.ci && it.lat == null;
    if (o) {
      for (const k of ["co", "ci", "di", "hr"]) if (!it[k] && o[k]) it[k] = o[k];
      if (it.lat == null && o.lat != null) { it.lat = Math.round(o.lat * 1e6) / 1e6; it.lon = Math.round(o.lon * 1e6) / 1e6; }
      if (it.tag === "food" && !(it.ty || []).length && o.ty) it.ty = o.ty;
      save(); render();
    }
    tellAuto(id, false, byName);
  }

  // ── 清單畫面 ──
  function filterSel() { return document.querySelector('input[name="wfilter"]:checked').value; }
  // 只回 http(s) 網址；放進 href 前仍要跳脫
  function gmapsUrl(it) {
    if (typeof it.url === "string" && /^https?:\/\//i.test(it.url) && A.isMaps(it.url)) return it.url;
    if (it.g && /^\d+$/.test(it.g)) return "https://www.google.com/maps?cid=" + it.g;   // 直接開到那家店
    return it.lat != null && !it.ad
      ? "https://www.google.com/maps/search/?api=1&query=" + Number(it.lat) + "," + Number(it.lon)
      : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(it.name + (it.ad ? " " + it.ad : ""));
  }
  let editId = null;   // 展開備註編輯的那一筆
  const PAGE = 40;
  let limit = PAGE;    // 清單先列幾筆
  // 這家今天的營業時間；資料多半是查來的或自己填的，不保證最新
  function hoursHtml(it) {
    const t = F.today(it);
    if (!t) return "";
    if (t === "休") return "今天公休";
    const o = F.openNow(it);
    return `<span class="wf-hr${o ? " is-open" : ""}">${o ? "營業中" : o === false ? "現在沒開" : ""}</span> 今天 ${esc(t)}`;
  }
  function editorHtml(it) {
    const opt = (list, v, empty) => `<option value="">${empty}</option>` + [...new Set([...list, v].filter(Boolean))].map(x => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("");
    const ty = it.ty || [];
    const co = it.co || (it.ci ? "台灣" : "");
    const dis = [...new Set(store.items.filter(x => x.ci && x.ci === it.ci && x.di).map(x => x.di))];
    return `<div class="todo-editor">
      <div class="todo-editor__row">
        <label>類型<select data-f="ty0">${opt(F.TYPES, ty[0], "沒填")}</select></label>
        <label>第二個類型<select data-f="ty1">${opt(F.TYPES, ty[1], "沒有")}</select></label>
      </div>
      <div class="todo-editor__row">
        <label>國家<input type="text" data-f="co" maxlength="20" value="${esc(co)}" placeholder="例：台灣、日本"></label>
        <label>縣市${!co || co === "台灣" ? `<select data-f="ci">${opt(F.CITIES, it.ci, "沒填")}</select>` : `<input type="text" data-f="ci" maxlength="20" value="${esc(it.ci || "")}" placeholder="例：東京都">`}</label>
        <label>分區<input type="text" data-f="di" maxlength="20" value="${esc(it.di || "")}" list="w-dis" placeholder="例：中西區"></label>
        <datalist id="w-dis">${dis.map(x => `<option value="${esc(x)}">`).join("")}</datalist>
      </div>
      <label>營業時間<textarea data-f="hr" rows="3" maxlength="600" placeholder="例：11:00-14:00,17:00-21:00 週二公休">${esc((it.hr || "").replace(/;/g, "\n"))}</textarea></label>
      <p class="result-note" data-hr-note role="status">Google 地圖上的營業時間整段複製，貼上就會自己整理。</p>
      <label>備註<textarea data-f="note" rows="3" maxlength="200" placeholder="自己的筆記、分享來的文案">${esc(it.note || "")}</textarea></label>
      ${it.status === "been" ? `<label>評分<select data-f="stars"><option value="">無</option>${[1, 2, 3, 4, 5].map(n => `<option value="${n}"${it.stars === n ? " selected" : ""}>${"★".repeat(n)}</option>`).join("")}</select></label>` : ""}
      ${it.ad ? `<p class="result-note">${esc(it.ad)}</p>` : ""}
      <div class="calbar" style="margin:0">
        <button type="button" class="linkchip" data-place>${it.lat == null ? "標位置" : "改位置"}</button>
        <button type="button" class="linkchip" data-group>換清單</button>
      </div></div>`;
  }
  function itemHtml(it, near) {
    const tag = s => `<small class="tagchip">${esc(s)}</small>`;
    const types = it.ty && it.ty.length ? it.ty : [TAGS[it.tag] || "其他"];
    const hr = hoursHtml(it);
    return `
      <li class="todo-item${it.status === "been" ? " is-done" : ""}" data-id="${esc(it.id)}">
        <label><input type="checkbox" ${it.status === "been" ? "checked" : ""} aria-label="去過了：${esc(it.name)}">
          <span>${esc(it.name)}${types.map(tag).join("")}${F.place(it) ? tag(F.place(it)) : ""}${it.shut ? `<small class="tagchip tagchip--due">${esc(it.shut)}</small>` : ""}${it.list && groupSel === "all" ? tag(it.list) : ""}${it.url && !A.isMaps(it.url) ? tag(hostOf(it.url)) : ""}${it.status === "been" && starsOf(it) ? tag("★".repeat(starsOf(it))) : ""}${near && it.lat != null ? tag("距你 " + fmtKm(distKm(mePos, [it.lat, it.lon]))) : ""}</span></label>
        ${it.url && !A.isMaps(it.url) ? `<a class="linkchip" href="${safeUrl(it.url)}" style="font-size:var(--text-xs)">原文</a>` : ""}
        <a class="linkchip" href="${esc(gmapsUrl(it))}" style="font-size:var(--text-xs)">Google 地圖</a>
        <button type="button" class="todo-edit${editId === it.id ? " is-on" : ""}" data-note aria-label="編輯 ${esc(it.name)}" aria-expanded="${editId === it.id}">✎</button>
        ${it.lat == null ? `<button type="button" class="todo-edit" data-place aria-label="標位置">標位置</button>` : ""}
        <button type="button" class="todo-del" aria-label="刪除 ${esc(it.name)}">✕</button>
        ${hr && editId !== it.id ? `<p class="w-note">${hr}</p>` : ""}
        ${it.note && editId !== it.id ? `<p class="w-note">${esc(it.note)}</p>` : ""}
        ${editId === it.id ? editorHtml(it) : ""}
      </li>`;
  }
  function render() {
    renderGroupSelect(); renderGroupChips();
    const f = filterSel();
    const pool = store.items.filter(it =>
      (f === "all" || it.status === f) && (groupSel === "all" || it.list === groupSel));
    const planning = planMode && groupSel !== "all";
    let shown = pool.filter(it => F.match(it) || (planning && dayOf(it) > 0));
    F.draw(pool);
    const by = $("#w-sort").value;
    if (by) shown = F.sort(shown, by);
    const near = $("#w-near").checked && mePos;
    if (near) shown = [...shown].sort((a, b) =>
      (a.lat == null ? 1e9 : distKm(mePos, [a.lat, a.lon])) - (b.lat == null ? 1e9 : distKm(mePos, [b.lat, b.lon])));
    lastShown = shown;
    const want = store.items.filter(i => i.status === "want").length;
    $("#w-count").textContent = "想去 " + want + "，去過 " + (store.items.length - want);
    const gone = pool.filter(it => it.shut === "永久歇業" && !shown.includes(it)).length;
    $("#w-shown").textContent = pool.length ? "符合 " + shown.length + " 筆" + (gone && !F.count() ? "，另有 " + gone + " 家永久歇業沒列出" : "") : "";
    $("#w-more").hidden = planning || shown.length <= limit;
    $("#w-more").textContent = "再看 " + Math.min(PAGE, shown.length - limit) + " 筆（還有 " + (shown.length - limit) + " 筆）";
    if (planning) { renderPlan(shown); renderMarkers(); return; }
    let head = null;
    $("#w-list").innerHTML = shown.length ? shown.slice(0, limit).map(it => {
      const g = by && !near ? F.groupOf(it, by) : null;
      const h = g !== head ? `<li class="plan-day">${esc(g)}<small class="tagchip">${shown.filter(x => F.groupOf(x, by) === g).length}</small></li>` : "";
      head = g;
      return h + itemHtml(it, near);
    }).join("")
      : `<li class="result-note" style="padding:var(--space-2xs) 0">${F.count() ? "沒有符合的，拿掉一個條件試試。" : f === "been" ? "還沒有打勾去過的。" : "清單是空的，上面貼個連結或打個名字加一筆。"}</li>`;
    renderMarkers();
  }
  const fresh = () => { limit = PAGE; render(); };
  $("#w-filter").addEventListener("change", fresh);
  $("#w-sort").addEventListener("change", fresh);
  $("#w-more").addEventListener("click", () => { limit += PAGE; render(); });
  F.mount($("#w-facets"), changed => changed ? fresh() : render());
  $("#w-list").addEventListener("click", e => {
    const li = e.target.closest(".todo-item");
    if (!li) return;
    const it = store.items.find(x => String(x.id) === li.dataset.id);
    if (!it) return;
    if (e.target.closest("[data-note]")) {
      editId = editId === it.id ? null : it.id;
      render();
    } else if (e.target.closest("[data-group]")) {
      const g = prompt("「" + it.name + "」要放進哪個清單？（留空＝不分清單）", it.list || "");
      if (g === null) return;
      it.list = g.trim().slice(0, 20);
      save(); render();
    } else if (e.target.closest("[data-place]")) {
      placingId = it.id;
      $("#geo-bar").hidden = false;
      $("#map-hint").textContent = "正在標「" + it.name + "」：搜地點選結果，或直接點地圖。";
      $("#geo-q").value = it.name;
      ensureMap();
      $("#map").scrollIntoView({ block: "center" });
    } else if (e.target.closest("[data-move]")) {
      const dir = e.target.closest("[data-move]").dataset.move;
      const arr = planSibs(dayOf(it));
      arr.forEach((x, i) => { x.ord = i; });
      const i = arr.indexOf(it), j = dir === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= arr.length) return;
      arr[i].ord = j; arr[j].ord = i;
      save(); render();
    } else if (e.target.closest(".todo-del")) {
      const inRoom = it.list && store.rooms && store.rooms[it.list];
      if (!confirm("刪除「" + it.name + "」？無法復原" + (inRoom ? "；這筆在共編清單裡，旅伴那邊也會一起刪" : "") + "。")) return;
      store.items = store.items.filter(x => x !== it);
      save(); render();
    } else if (e.target.matches('input[type="checkbox"]')) {
      it.status = e.target.checked ? "been" : "want";
      save(); render();
    }
  });

  $("#w-list").addEventListener("change", e => {
    const f = e.target.dataset.f;
    if (!f) return;
    if (f === "pax") {   // 分攤人數跟著清單存
      store.split[groupSel] = Math.max(1, Math.min(99, Number(e.target.value) || 1));
      save(); render(); return;
    }
    const li = e.target.closest(".todo-item");
    const it = li && store.items.find(x => String(x.id) === li.dataset.id);
    if (!it) return;
    if (f === "note") it.note = e.target.value.trim();
    if (f === "ty0" || f === "ty1") it.ty = [...new Set([...li.querySelectorAll('[data-f^="ty"]')].map(x => x.value).filter(Boolean))];
    if (f === "co" || f === "ci" || f === "di") {
      it[f] = e.target.value.trim().replace(/臺/g, "台");
      if (f === "ci" && it.ci && !it.co) it.co = "台灣";
      if (f === "ci") it.di = "";   // 換縣市，原本的分區就不對了
    }
    if (f === "hr") {
      const t = e.target.value.trim(), n = F.normal(t);
      if (t && !n) { li.querySelector("[data-hr-note]").textContent = "看不懂這段時間，沒有存。寫成「11:00-21:00 週二公休」這樣就可以。"; return; }
      it.hr = n;
    }
    if (f === "stars") it.stars = Number(e.target.value) || 0;
    if (f === "cost") it.cost = Math.max(0, Number(e.target.value) || 0);
    if (f === "day") { it.day = Number(e.target.value) || 0; it.ord = 1e15; }   // 換天先排到那天最後
    save(); render();
  });

  // ── 備份與匯出 ──
  function dl(name, text, mime) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const today = () => {   // 本地日期（toISOString 是 UTC，凌晨會差一天）
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  $("#w-export").addEventListener("click", () => {
    dl("生活小幫手-待去清單-" + today() + ".json",
      JSON.stringify({ exported: new Date().toISOString(), items: store.items, pack: store.pack, split: store.split }, null, 1), "application/json");
  });
  // KML：給 Google 我的地圖等用，只含已標位置的
  $("#w-kml").addEventListener("click", () => {
    // 照清單→天數→站序排，排過行程的名稱帶「第X天-站序」
    const pts = [...store.items.filter(i => i.lat != null)]
      .sort((a, b) => (a.list || "").localeCompare(b.list || "") || ((a.day || 99) - (b.day || 99)) || ((a.ord ?? a.created) - (b.ord ?? b.created)));
    if (!pts.length) { alert("還沒有任何一筆標了位置，KML 會是空的。先在地圖標位置。"); return; }
    const xml = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    const seq = {};   // 清單+天 → 目前站序
    dl("生活小幫手-待去清單-" + today() + ".kml",
      `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>待去清單</name>` +
      pts.map(i => {
        const k = (i.list || "") + "#" + (i.day || 0);
        const n = i.day ? (seq[k] = (seq[k] || 0) + 1) : 0;
        return `<Placemark><name>${xml((i.day ? `第${i.day}天-${n} ` : "") + i.name)}</name><description>${xml([TAGS[i.tag] || "", i.list, i.status === "been" ? "去過" : "想去", i.note].filter(Boolean).join("｜"))}</description><Point><coordinates>${i.lon},${i.lat},0</coordinates></Point></Placemark>`;
      }).join("") +
      `</Document></kml>`, "application/vnd.google-earth.kml+xml");
  });
  // CSV：Excel 可開（帶 BOM）
  $("#w-csv").addEventListener("click", () => {
    const q = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    dl("生活小幫手-待去清單-" + today() + ".csv",
      "﻿名稱,分類,清單,狀態,評分,備註,連結,緯度,經度,類型,國家,縣市,分區,地址,營業時間,歇業\n" +
      store.items.map(i => [i.name, TAGS[i.tag] || "其他", i.list || "", i.status === "been" ? "去過" : "想去", i.stars || "", i.note || "", i.url || "", i.lat == null ? "" : i.lat, i.lon == null ? "" : i.lon,
        (i.ty || []).join("、"), i.co || "", i.ci || "", i.di || "", i.ad || "", i.hr || "", i.shut || ""].map(q).join(",")).join("\n"),
      "text/csv");
  });
  // 地點清單（從 Google 地圖整理來的）：加進來，不取代；已經有的只補空欄位，打勾、備註、行程都不動
  function importPlaces(d, items) {
    const list = String(d.list || "匯入的").slice(0, 20);
    const ok = cleanItems(items);
    const same = x => store.items.find(y => x.g && y.g ? y.g === x.g : y.list === list && y.name === x.name);
    const fresh = ok.filter(x => !same(x));
    if (!confirm("把 " + fresh.length + " 筆加進「" + list + "」？" + (ok.length > fresh.length ? "另外 " + (ok.length - fresh.length) + " 筆已經有了，只補上缺的資料。" : "") + "不會動到原有的。")) return;
    for (const x of ok) {
      const y = same(x);
      if (!y) { store.items.push({ ...x, list }); continue; }
      for (const k of ["ty", "co", "ci", "di", "ad", "hr", "g", "lat", "lon"]) if ((y[k] == null || y[k] === "" || (Array.isArray(y[k]) && !y[k].length)) && x[k] != null) y[k] = x[k];
      if (x.shut) y.shut = x.shut; else delete y.shut;
    }
    groupSel = list; limit = PAGE;
    save(); render();
    $("#w-facets").scrollIntoView({ block: "start" });
  }
  $("#w-import").addEventListener("change", e => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(reader.result);
        const items = Array.isArray(d) ? d : d.items;
        if (!Array.isArray(items)) throw new Error("格式不對");
        if (d.kind === "places") { importPlaces(d, items); e.target.value = ""; return; }
        const shared = store.rooms && Object.keys(store.rooms).length;
        if (!confirm("匯入 " + items.length + " 筆，會把現有 " + store.items.length + " 筆（含所有清單）整份換掉，無法復原。" + (shared ? "共編中的清單也會改到旅伴那邊。" : "") + "要繼續嗎？")) { e.target.value = ""; return; }
        store.items = cleanItems(items);
        if (d.pack && typeof d.pack === "object" && !Array.isArray(d.pack)) {
          store.pack = {};
          for (const [k, v] of Object.entries(d.pack)) { const p = cleanPack(v); if (p) store.pack[k] = p; }
        }
        if (d.split && typeof d.split === "object" && !Array.isArray(d.split)) store.split = d.split;
        save(); render();
      } catch (err) { alert("讀不懂這個備份檔：" + err.message); }
      e.target.value = "";
    };
    reader.readAsText(f);
  });

  // ── 地圖（Leaflet＋OSM；進到地圖區才初始化） ──
  let map = null, layer = null;
  function ensureMap() {
    if (map || !window.L) return;
    map = L.map("map").setView([23.7, 120.95], 7);   // 台灣全島
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "&copy; OpenStreetMap",
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.on("click", ev => {
      if (placingId == null) return;
      setPlace(placingId, ev.latlng.lat, ev.latlng.lng);
    });
    map.on("moveend", onBikeMove);
    renderMarkers();
  }
  function renderMarkers() {
    if (!map) return;
    layer.clearLayers();
    if (planMode && groupSel !== "all") {
      // 排行程：每天一色，照順序連線、標號
      const pts = [];
      const days = [...new Set(lastShown.map(dayOf))].filter(d => d > 0).sort((a, b) => a - b);
      for (const d of days) {
        const col = DAY_COLOR[(d - 1) % DAY_COLOR.length];
        const line = [];
        planSibs(d).forEach((it, i) => {
          if (it.lat == null) return;
          const ll = [it.lat, it.lon];
          line.push(ll); pts.push(ll);
          L.marker(ll, { icon: L.divIcon({ className: "mapnum", html: `<i style="background:${col}">${i + 1}</i>`, iconSize: [22, 22], iconAnchor: [11, 11] }) })
            .addTo(layer).bindPopup(`<strong>${esc(it.name)}</strong>（第 ${d} 天第 ${i + 1} 站）<br><a href="${esc(gmapsUrl(it))}">Google 地圖</a>`);
        });
        if (line.length > 1) L.polyline(line, { color: col, weight: 3, opacity: 0.85 }).addTo(layer);
      }
      for (const it of lastShown) {   // 還沒排天的畫灰點
        if (it.lat == null || dayOf(it) > 0) continue;
        pts.push([it.lat, it.lon]);
        L.circleMarker([it.lat, it.lon], { radius: 7, weight: 2, color: "#ffffff", fillColor: BEEN_COLOR, fillOpacity: 1 })
          .addTo(layer).bindPopup(`<strong>${esc(it.name)}</strong>（還沒排天）`);
      }
      if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
      return;
    }
    const pts = [];
    for (const it of lastShown) {   // 地圖跟著清單篩選走
      if (it.lat == null) continue;
      const m = L.circleMarker([it.lat, it.lon], {
        radius: 9, weight: 2, color: "#ffffff",
        fillColor: it.status === "been" ? BEEN_COLOR : (TAG_COLOR[it.tag] || TAG_COLOR.other),
        fillOpacity: 1,
      }).addTo(layer);
      m.bindPopup(`<strong>${esc(it.name)}</strong>（${TAGS[it.tag] || "其他"}${it.status === "been" ? "，去過" : ""}${it.list ? "，" + esc(it.list) : ""}）` +
        (it.note ? `<br>${esc(it.note.slice(0, 80))}${it.note.length > 80 ? "…" : ""}` : "") +
        `<br><a href="${esc(gmapsUrl(it))}">Google 地圖</a>` + (it.url ? `　<a href="${safeUrl(it.url)}">原文</a>` : ""));
      pts.push([it.lat, it.lon]);
    }
    if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
  }
  function setPlace(id, lat, lon) {
    const it = store.items.find(x => String(x.id) === String(id));
    if (!it) return;
    it.lat = Math.round(lat * 1e6) / 1e6;
    it.lon = Math.round(lon * 1e6) / 1e6;
    placingId = null;
    $("#geo-bar").hidden = true;
    $("#geo-results").innerHTML = "";
    $("#map-hint").textContent = "「" + it.name + "」標好了。按清單裡的「標位置」可以改。";
    save(); render();
  }

  // ── YouBike 站點圖層（台北、台中政府開放資料；勾選才抓，60 秒內不重抓） ──
  const BIKE_SRC = {
    taipei: {
      name: "台北",
      url: "https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json",
      norm: r => ({
        lat: Number(r.latitude), lon: Number(r.longitude),
        name: String(r.sna || "").replace(/^YouBike2\.0_/, ""),
        rent: Number(r.available_rent_bikes) || 0, ret: Number(r.available_return_bikes) || 0,
        t: String(r.infoTime || "").slice(11, 16),
        ok: Number(r.act) === 1,
      }),
    },
    taichung: {
      name: "台中",
      url: "https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid=bf0fee92-9980-418c-a095-2eacf2eb49f6",
      norm: r => {
        const m = String(r.mday || "");
        return {
          lat: Number(r.lat), lon: Number(r.lng),
          name: String(r.sna || "").replace(/^YouBike2\.0_/, ""),
          rent: Number(r.sbi) || 0, ret: Number(r.bemp) || 0,
          t: m.length >= 12 ? m.slice(8, 10) + ":" + m.slice(10, 12) : "",
          ok: String(r.act) === "1",
        };
      },
    },
  };
  // 站點顏色同 TAG_COLOR 慣例：Leaflet 的 SVG 吃不到 CSS 變數，用近似主題色的實色
  const bikeColor = n => n <= 0 ? "#c2493d" : (n <= 2 ? "#c28a3d" : "#2c8a5b");
  let bikeLayer = null;
  const bikeCache = {};   // 來源 key → { src: 時間戳, list }
  let bikeKey = null;     // 目前畫的是哪個來源
  function bikeSrcAt(lat) {
    if (lat >= 24.6) return "taipei";
    if (lat >= 23.8 && lat <= 24.5) return "taichung";
    return null;
  }
  function drawBikes() {
    if (!map || !bikeLayer) return;
    bikeLayer.clearLayers();
    const c = bikeCache[bikeKey];
    if (!c) return;
    if (map.getZoom() < 13) {   // 縮太遠一次會畫上千個點，手機會卡
      $("#w-bike-note").textContent = BIKE_SRC[bikeKey].name + " " + c.list.length + " 站——地圖拉近一點才會顯示圓點";
      return;
    }
    $("#w-bike-note").textContent = BIKE_SRC[bikeKey].name + " " + c.list.length + " 站";
    const b = map.getBounds().pad(0.2);
    for (const s of c.list) {
      if (!b.contains([s.lat, s.lon])) continue;
      L.circleMarker([s.lat, s.lon], { radius: 5, weight: 1, color: "#ffffff", fillColor: bikeColor(s.rent), fillOpacity: 0.9 })
        .addTo(bikeLayer)
        .bindPopup(`<strong>${esc(s.name)}</strong><br>可借 ${s.rent}｜可還 ${s.ret}` +
          (s.t ? `<br>資料時間 ${esc(s.t)}` : "") +
          `<br><a href="${esc(gmapsUrl(s))}" target="_blank" rel="noopener">Google 地圖</a>`);
    }
  }
  async function refreshBikes() {
    const note = $("#w-bike-note");
    if (!$("#w-bike").checked) return;
    ensureMap();
    if (!map) return;
    if (!bikeLayer) bikeLayer = L.layerGroup().addTo(map);
    const key = bikeSrcAt(map.getCenter().lat);
    if (!key) {
      bikeKey = null; bikeLayer.clearLayers();
      note.textContent = "這一帶還沒有已授權的站點資料（目前支援台北、台中）";
      return;
    }
    const src = BIKE_SRC[key];
    const c = bikeCache[key];
    if (!c || Date.now() - c.src > 60000) {
      note.textContent = "站點資料載入中…";
      try {
        const r = await fetch(src.url);
        if (!r.ok) throw new Error("HTTP " + r.status);
        const raw = await r.json();
        const arr = Array.isArray(raw) ? raw : (raw.retVal ? Object.values(raw.retVal) : []);
        const list = arr.map(src.norm).filter(s => s.ok && isFinite(s.lat) && isFinite(s.lon));
        bikeCache[key] = { src: Date.now(), list };
      } catch (e) {
        if (!$("#w-bike").checked) return;
        note.textContent = "站點資料抓不到（可能沒網路），待會再勾一次。";
        return;
      }
      // 抓的途中使用者可能已取消勾選或移到別區
      if (!$("#w-bike").checked) return;
      if (bikeSrcAt(map.getCenter().lat) !== key) { refreshBikes(); return; }
    }
    bikeKey = key;
    note.textContent = src.name + " " + bikeCache[key].list.length + " 站";
    drawBikes();
  }
  $("#w-bike").addEventListener("change", () => {
    if ($("#w-bike").checked) { refreshBikes(); return; }
    if (bikeLayer) bikeLayer.clearLayers();
    $("#w-bike-note").textContent = "";
  });
  function onBikeMove() {
    if (!$("#w-bike").checked) return;
    const key = bikeSrcAt(map.getCenter().lat);
    if (key && key === bikeKey && bikeCache[key]) drawBikes();   // 同縣市：只用快取重畫
    else refreshBikes();                                           // 換縣市：有新快取就用，超過 60 秒才重抓
  }

  // ── 地點搜尋（Nominatim，免費；一次一查） ──
  async function geoSearch() {
    const q = $("#geo-q").value.trim();
    if (!q) return;
    const box = $("#geo-results");
    box.innerHTML = '<li class="result-note">搜尋中…</li>';
    try {
      const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=tw&limit=5&q=" + encodeURIComponent(q),
        { headers: { "Accept-Language": "zh-TW" } });
      const list = await r.json();
      box.innerHTML = list.length ? list.map(p =>
        `<li class="todo-item"><button type="button" class="linkchip" data-lat="${esc(p.lat)}" data-lon="${esc(p.lon)}" style="text-align:left">${esc(String(p.display_name).slice(0, 80))}</button></li>`).join("")
        : '<li class="result-note">找不到，換個關鍵字，或直接點地圖標位置。</li>';
    } catch (e) {
      box.innerHTML = '<li class="result-note">搜尋服務連不上，直接點地圖標位置也可以。</li>';
    }
  }
  $("#geo-go").addEventListener("click", geoSearch);
  $("#geo-q").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); geoSearch(); } });
  $("#geo-results").addEventListener("click", e => {
    const b = e.target.closest("[data-lat]");
    if (!b || placingId == null) return;
    setPlace(placingId, Number(b.dataset.lat), Number(b.dataset.lon));
    if (map) map.setView([Number(b.dataset.lat), Number(b.dataset.lon)], 15);
  });
  $("#geo-cancel").addEventListener("click", () => {
    placingId = null;
    $("#geo-bar").hidden = true;
    $("#geo-results").innerHTML = "";
    $("#map-hint").textContent = "按清單裡的「標位置」，用搜尋或直接點地圖，把那一筆放上來。";
  });

  // ── 行程進手機行事曆（.ics；仿 TripIt 的行事曆同步） ──
  const icsEsc = s => String(s).replace(/\\/g, "\\\\").replace(/[,;]/g, m => "\\" + m).replace(/\n/g, "\\n");
  $("#w-ics").addEventListener("click", () => {
    const planned = store.items.filter(x => x.list === groupSel && (x.day || 0) > 0)
      .sort((a, b) => (a.day - b.day) || ((a.ord ?? a.created) - (b.ord ?? b.created)));
    if (!planned.length) { alert("這份清單還沒排任何一天，先在每筆的「第幾天」選單排好。"); return; }
    const t = prompt("第 1 天是哪一天？（格式 2026-12-25，留空＝今天）", today());
    if (t === null) return;
    let d0 = new Date();
    if (t.trim()) {
      const m = t.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const dd = m && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (!dd || dd.getFullYear() !== Number(m[1]) || dd.getMonth() !== Number(m[2]) - 1 || dd.getDate() !== Number(m[3])) {
        alert("日期不對，請用 YYYY-MM-DD");
        return;
      }
      d0 = dd;
    }
    const pad = n => String(n).padStart(2, "0");
    const ymd = dt => "" + dt.getFullYear() + pad(dt.getMonth() + 1) + pad(dt.getDate());
    const seq = {};
    const ev = planned.map(it => {
      const d1 = new Date(d0); d1.setDate(d0.getDate() + it.day - 1);
      const d2 = new Date(d1); d2.setDate(d1.getDate() + 1);
      const n = seq[it.day] = (seq[it.day] || 0) + 1;
      return "BEGIN:VEVENT\r\nUID:" + it.id + "@jdxs\r\nDTSTAMP:" + ymd(new Date()) + "T000000Z\r\nDTSTART;VALUE=DATE:" + ymd(d1) + "\r\nDTEND;VALUE=DATE:" + ymd(d2) +
        "\r\nSUMMARY:" + icsEsc(it.day + "-" + n + " " + it.name) +
        (it.lat != null ? "\r\nGEO:" + it.lat + ";" + it.lon + "\r\nLOCATION:" + icsEsc(it.name) : "") +
        "\r\nEND:VEVENT";
    }).join("\r\n");
    dl("生活小幫手-行程-" + groupSel + ".ics",
      "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//jdxs//wanted//TW\r\n" + ev + "\r\nEND:VCALENDAR\r\n", "text/calendar");
  });

  // ── 分享清單（連結＋QR；仿 Yaay 的 QR 分享。連結本身就是資料，不經任何伺服器） ──
  const b64e = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const b64d = s => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/")))));
  function shareUrl() {
    const items = store.items.filter(x => x.list === groupSel).map(x => ({
      n: x.name, t: x.tag, s: x.status, la: x.lat, lo: x.lon,
      d: x.day || 0, o: x.ord ?? 0, u: x.url || "", m: (x.note || "").slice(0, 80), c: Number(x.cost) || 0,
      ...(x.ty && x.ty.length ? { y: x.ty } : {}), ...(x.ci ? { p: [x.co || "", x.ci, x.di || ""] } : {}), ...(x.hr ? { h: x.hr } : {}), ...(x.g ? { g: x.g } : {}),
    }));
    return location.origin + location.pathname + "#share=" + b64e({ l: groupSel, i: items });
  }
  let qrLib = null;
  function loadQr() {
    if (window.QRCode) return Promise.resolve();
    if (!qrLib) qrLib = new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
      s.onload = ok; s.onerror = no;
      document.head.appendChild(s);
    });
    return qrLib;
  }
  $("#w-share").addEventListener("click", async () => {
    const box = $("#w-share-box");
    if (!box.hidden) { box.hidden = true; return; }
    const u = shareUrl();
    box.hidden = false;
    const qr = $("#w-qr");
    qr.textContent = "";
    if (u.length > 2300) {
      qr.innerHTML = '<p class="result-note">這份清單太大，QR 放不下；按「複製連結」用訊息傳就好。</p>';
    } else {
      try {
        await loadQr();
        new QRCode(qr, { text: u, width: 200, height: 200, correctLevel: QRCode.CorrectLevel.M });
      } catch (e) { qr.innerHTML = '<p class="result-note">QR 產生器載入失敗（可能沒網路），按「複製連結」。</p>'; }
    }
    box.scrollIntoView({ block: "center" });
  });
  $("#w-share-close").addEventListener("click", () => { $("#w-share-box").hidden = true; });
  $("#w-share-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(shareUrl());
      $("#w-share-copy").textContent = "已複製";
      setTimeout(() => { $("#w-share-copy").textContent = "複製連結"; }, 1500);
    } catch (e) { prompt("手動複製這個連結：", shareUrl()); }
  });
  // 開到分享連結：把那份清單加進來（不覆蓋原有的）
  const shareM = location.hash.match(/^#share=([A-Za-z0-9\-_]+)$/);
  if (shareM) {
    try {
      const d = b64d(shareM[1]);
      const list = String(d.l || "").slice(0, 20) || "分享來的";
      if (Array.isArray(d.i) && d.i.length &&
        confirm("把分享來的清單「" + list + "」（" + d.i.length + " 筆）加進你的待去清單？不會動到你原有的。")) {
        for (const x of d.i) {
          if (!x || !x.n) continue;
          const it = cleanItem({   // 先照分享格式截短，再過同一套逐欄檢查
            id: newId(),
            name: String(x.n).slice(0, 40), tag: x.t,
            status: x.s, list,
            lat: typeof x.la === "number" ? x.la : null, lon: typeof x.lo === "number" ? x.lo : null,
            day: Number(x.d) || 0, ord: Number(x.o) || 0, cost: Math.max(0, Number(x.c) || 0),
            url: typeof x.u === "string" && /^https?:\/\//i.test(x.u) ? x.u.slice(0, 300) : "",
            note: String(x.m || "").slice(0, 200), created: Date.now(),
            ty: Array.isArray(x.y) ? x.y.slice(0, 2).map(v => String(v).slice(0, 20)) : [],
            co: Array.isArray(x.p) ? String(x.p[0] || "").slice(0, 20) : "", ci: Array.isArray(x.p) ? String(x.p[1] || "").slice(0, 20) : "", di: Array.isArray(x.p) ? String(x.p[2] || "").slice(0, 20) : "",
            hr: F.normal(String(x.h || "").slice(0, 600)), g: typeof x.g === "string" && /^\d+$/.test(x.g) ? x.g : "",
          });
          if (it) store.items.push(it);
        }
        groupSel = list;
        save();
      }
    } catch (e) { alert("這個分享連結讀不懂，可能被訊息軟體截斷了。"); }
    history.replaceState(null, "", location.pathname);
  }

  // ── 拖曳調順序（排行程裡拖左邊的號碼圓點；仿 Wanderlog 拖放，手機也能拖） ──
  let drag = null;
  $("#w-list").addEventListener("pointerdown", e => {
    if (!planMode) return;
    const li = e.target.closest(".todo-item");
    if (!e.target.closest(".plan-no") || !li) return;
    const it = store.items.find(x => String(x.id) === li.dataset.id);
    if (!it || !(dayOf(it) > 0)) return;
    drag = { it };
    li.classList.add("is-drag");
    e.preventDefault();
  });
  document.addEventListener("pointermove", e => {
    if (!drag) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const over = el && el.closest ? el.closest("#w-list .todo-item") : null;
    if (!over) return;
    const other = store.items.find(x => String(x.id) === over.dataset.id);
    if (!other || other === drag.it || dayOf(other) !== dayOf(drag.it)) return;
    const arr = planSibs(dayOf(drag.it));
    const ai = arr.indexOf(drag.it), bi = arr.indexOf(other);
    if (ai < 0 || bi < 0) return;
    arr.splice(ai, 1); arr.splice(bi, 0, drag.it);
    arr.forEach((x, i) => { x.ord = i; });
    render();
    const nl = [...document.querySelectorAll("#w-list .todo-item")].find(x => x.dataset.id === String(drag.it.id));
    if (nl) nl.classList.add("is-drag");
  });
  const dragEnd = () => {
    if (!drag) return;
    drag = null;
    save(); render();
  };
  document.addEventListener("pointerup", dragEnd);
  document.addEventListener("pointercancel", dragEnd);

  // ── 路線最佳化（仿 Wanderlog route optimizer：每天從第一站出發，依直線距離就近往下排） ──
  const daySibsAll = d => store.items
    .filter(x => x.list === groupSel && dayOf(x) === d)
    .sort((a, b) => (a.ord ?? a.created) - (b.ord ?? b.created));
  $("#w-opt").addEventListener("click", () => {
    if (!confirm("會改掉手排的順序，無法復原。要最佳化嗎？")) return;
    let done = 0;
    for (let d = 1; d <= 7; d++) {
      const arr = daySibsAll(d);
      const pts = arr.filter(x => x.lat != null);
      if (pts.length < 3) continue;
      const rest = arr.filter(x => x.lat == null);
      const route = [pts.shift()];
      while (pts.length) {
        const last = route[route.length - 1];
        let bi = 0, bd = Infinity;
        pts.forEach((p, i) => {
          const k = distKm([last.lat, last.lon], [p.lat, p.lon]);
          if (k < bd) { bd = k; bi = i; }
        });
        route.push(pts.splice(bi, 1)[0]);
      }
      route.concat(rest).forEach((x, i) => { x.ord = i; });
      done++;
    }
    save(); render();
    alert(done ? "排好了：每天從第一站出發，照直線距離就近往下排；沒標位置的放那天最後。順序不滿意可以再拖。"
      : "沒有可以排的天：一天要有三站以上標了位置才排得動。");
  });

  // ── 列印行程（列印對話框可存成 PDF；代替 Funliday 的匯出 PDF） ──
  $("#w-print").addEventListener("click", () => window.print());

  // ── 行李打包清單（仿 Funliday：依類別給預設清單，可勾、可增刪，跟著清單存） ──
  const PACK_DEF = [
    ["證件錢包", ["身分證／護照", "錢包與現金", "悠遊卡", "訂房與車票畫面"]],
    ["衣物", ["換洗衣物", "外套", "襪子與內衣", "睡衣"]],
    ["電子", ["手機充電器", "行動電源", "耳機"]],
    ["盥洗", ["牙刷牙膏", "保養品", "隱形眼鏡／眼鏡"]],
    ["藥品雜項", ["常備藥", "雨具", "水壺", "購物袋"]],
  ];
  function packOf() {
    if (!Array.isArray(store.pack[groupSel])) {
      store.pack[groupSel] = PACK_DEF.flatMap(([g, ts]) => ts.map(t => ({ g, t, c: false })));
    }
    return store.pack[groupSel];
  }
  function renderPack() {
    if (groupSel === "all") return;
    const list = packOf();
    const cats = PACK_DEF.map(x => x[0]);
    $("#w-pack-body").innerHTML = cats.map(g => {
      const arr = list.map((x, i) => ({ x, i })).filter(e => e.x.g === g);
      if (!arr.length) return "";
      return `<p class="pack-cat">${esc(g)}</p><ul class="todo-list">` +
        arr.map(({ x, i }) => `<li class="todo-item${x.c ? " is-done" : ""}">
          <label><input type="checkbox" data-pack="${i}"${x.c ? " checked" : ""}><span>${esc(x.t)}</span></label>
          <button type="button" class="todo-del" data-packdel="${i}" aria-label="刪除">✕</button>
        </li>`).join("") + "</ul>";
    }).join("");
    const sel = $("#w-pack-cat");
    const cur = sel.value;
    sel.innerHTML = cats.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join("");
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    const n = list.filter(x => x.c).length;
    $("#w-pack > summary").textContent = `行李打包清單（打包好 ${n}／${list.length}）`;
  }
  $("#w-pack-body").addEventListener("change", e => {
    const list = packOf();
    const it = list[Number(e.target.dataset.pack)];
    if (!it) return;
    it.c = e.target.checked;
    save(); renderPack();
  });
  $("#w-pack-body").addEventListener("click", e => {
    const b = e.target.closest("[data-packdel]");
    if (!b) return;
    packOf().splice(Number(b.dataset.packdel), 1);
    save(); renderPack();
  });
  $("#w-pack-form").addEventListener("submit", e => {
    e.preventDefault();
    const t = $("#w-pack-name").value.trim().slice(0, 20);
    if (!t) return;
    packOf().push({ g: $("#w-pack-cat").value, t, c: false });
    $("#w-pack-name").value = "";
    save(); renderPack();
  });

  // ── 給旅伴共編（wanted-sync.js）用的介面 ──
  window.jdxsWanted = {
    current: () => groupSel,
    get: name => store.items.filter(x => x.list === name),
    pack: name => store.pack[name] || null,
    split: name => store.split[name] || 0,
    rooms: () => (store.rooms = store.rooms || {}),   // 清單名 → 房間代碼
    select(name) { groupSel = name; render(); },      // 加入房間後直接切到那份清單
    replace(name, items, pack, split) {               // 遠端 → 本機：整包替換該清單
      window.__jdxsRemoteWrite = true;
      store.items = store.items.filter(x => x.list !== name)
        .concat(cleanItems(items).map(x => ({ ...x, list: name })));
      if (Array.isArray(pack)) store.pack[name] = cleanPack(pack);
      if (split) store.split[name] = split;
      save(); render();
      window.__jdxsRemoteWrite = false;
    },
  };

  render();
  // 取得現在位置：定位只在你按的時候做，位置不會存檔也不會上傳
  let meMark = null;
  $("#geo-me").addEventListener("click", () => {
    const note = $("#geo-me-note");
    const near = $("#w-near"), nearNote = $("#w-near-note");
    nearNote.textContent = "";
    const nearFail = msg => {   // 「離我最近」開著卻定不到位：取消勾選並在旁邊說原因
      if (near.checked) { near.checked = false; nearNote.textContent = msg + " 已取消「離我最近」。"; render(); }
    };
    if (!navigator.geolocation) { note.textContent = "這個瀏覽器不支援定位。"; nearFail("這個瀏覽器不支援定位。"); return; }
    note.textContent = "定位中…（瀏覽器會先問你要不要允許）";
    navigator.geolocation.getCurrentPosition(pos => {
      ensureMap();
      const ll = [pos.coords.latitude, pos.coords.longitude];
      mePos = ll;
      if (map) {
        if (meMark) meMark.remove();
        meMark = L.circleMarker(ll, { radius: 9, color: "#fff", weight: 2, fillColor: "#1a73e8", fillOpacity: 1 })
          .addTo(map).bindPopup("你在這");
        map.setView(ll, 14);
      }
      note.textContent = "標好了：藍點是你現在的位置。";
      render();   // 「離我最近」有勾的話馬上重排
    }, err => {
      note.textContent = err.code === 1 ? "你沒有允許定位：手機設定裡開啟這個網站的定位權限再試。"
        : "定位失敗（" + err.message + "），移到收訊好的地方再試。";
      nearFail(err.code === 1 ? "沒有允許定位。" : "定位失敗。");
    }, { enableHighAccuracy: true, timeout: 10000 });
  });

  // 地圖區捲到才載入，省流量
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { ensureMap(); io.disconnect(); } });
    io.observe($("#map"));
  } else ensureMap();
})();

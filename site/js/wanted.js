/* 待去清單：連結＋名稱＋分類＋想去/去過；自訂清單、離我最近、Leaflet＋OSM 彩色標點；
   KML/CSV 匯出；Android 分享接收。全部存 localStorage，不上傳。
   2026-12：參考 Wanderlog／Funliday／Google 清單／Yaay 補功能（文件/細節/行程App功能研究-2026-12.md）。 */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const LS = "jdxs_wanted_v1";
  const TAGS = { food: "美食", spot: "景點", shop: "店家", other: "其他" };
  // 地圖標記顏色跟分類走（Leaflet 的 SVG 吃不到 CSS 變數，用近似主題色的實色）
  const TAG_COLOR = { food: "#e05a4e", spot: "#3673c5", shop: "#b98a4e", other: "#7a7f88" };
  const BEEN_COLOR = "#9aa0a6";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u) ? esc(u) : "";
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(LS));
      if (d && Array.isArray(d.items)) return d;
    } catch (e) { /* 壞檔當空 */ }
    return { items: [] };
  }
  function save() { try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) {} }
  let store = load();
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
    note.textContent = pendingCap
      ? "收到分享的連結，文案會一起存進備註。名字對不對看一下，按「加入」。"
      : "收到分享的連結，取個名字按「加入」就存起來。";
    $("#w-name").focus();
    history.replaceState(null, "", location.pathname);   // 清掉網址參數，重新整理不會重複觸發
  }

  // ── 自訂清單（群組） ──
  const groupsOf = () => [...new Set(store.items.map(i => i.list).filter(Boolean))];
  function renderGroupSelect() {
    const sel = $("#w-group");
    const cur = sel.value;
    sel.innerHTML = `<option value="">不分清單</option>` +
      groupsOf().map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join("") +
      `<option value="__new">＋新清單…</option>`;
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
  }
  $("#w-group").addEventListener("change", () => {
    if ($("#w-group").value !== "__new") return;
    const name = (prompt("新清單名稱（例：台南二日、宜蘭）：") || "").trim().slice(0, 20);
    renderGroupSelect();
    if (!name) return;
    const sel = $("#w-group");
    if (![...sel.options].some(o => o.value === name)) sel.insertAdjacentHTML("beforeend", `<option value="${esc(name)}">${esc(name)}</option>`);
    sel.value = name;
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
  }
  $("#w-groups").addEventListener("change", () => {
    groupSel = document.querySelector('input[name="wgroup"]:checked').value;
    render();
  });
  $("#w-plan").addEventListener("click", () => { planMode = !planMode; render(); });

  // ── 每日行程（仿 Wanderlog：天數分組＋地圖照順序連線） ──
  const planSibs = d => {
    const f = filterSel();
    return store.items
      .filter(x => x.list === groupSel && (x.day || 0) === d && (f === "all" || x.status === f))
      .sort((a, b) => (a.ord ?? a.created) - (b.ord ?? b.created));
  };
  function renderPlan(shown) {
    const days = [...new Set(shown.map(i => i.day || 0))].sort((a, b) => (a || 99) - (b || 99));
    if (!days.includes(0)) days.push(0);
    $("#w-list").innerHTML = days.map(d => {
      const arr = planSibs(d);
      const col = d ? DAY_COLOR[(d - 1) % DAY_COLOR.length] : "";
      return `<li class="plan-day">${d ? `<span class="plan-no" style="background:${col}">${d}</span>第 ${d} 天` : "還沒排天的"}</li>` +
        (arr.length ? arr.map((it, i) => `
        <li class="todo-item" data-id="${it.id}">
          <span class="plan-no"${d ? ` style="background:${col}"` : ""}>${d ? i + 1 : "–"}</span>
          <span class="plan-name">${esc(it.name)}${it.lat == null ? `<small class="tagchip">沒標位置</small>` : ""}</span>
          <span class="plan-ctl">
            ${it.lat == null ? `<button type="button" class="todo-edit" data-place aria-label="標位置">標位置</button>` : ""}
            <select data-f="day" aria-label="第幾天">
              <option value="">未排</option>
              ${[1, 2, 3, 4, 5, 6, 7].map(n => `<option value="${n}"${(it.day || 0) === n ? " selected" : ""}>第${n}天</option>`).join("")}
            </select>
            <button type="button" class="todo-edit" data-move="up" aria-label="往前移">${CH("up")}</button>
            <button type="button" class="todo-edit" data-move="down" aria-label="往後移">${CH("down")}</button>
          </span>
        </li>`).join("") : `<li class="result-note" style="padding:0 0 var(--space-2xs)">${d ? "這天還沒有行程，用每筆的「第幾天」選單加進來。" : "都排好了。"}</li>`);
    }).join("");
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
    const url = $("#w-url").value.trim();
    const g = $("#w-group").value;
    store.items.unshift({
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      name, url: /^https?:\/\//i.test(url) ? url : "",
      tag: $("#w-tag").value, note: pendingCap, status: "want",
      list: g === "__new" ? "" : g,
      lat: null, lon: null, created: Date.now(),
    });
    pendingCap = "";
    $("#w-name").value = ""; $("#w-url").value = "";
    $("#share-note").hidden = true;
    save(); render();
  });

  // ── 清單畫面 ──
  function filterSel() { return document.querySelector('input[name="wfilter"]:checked').value; }
  function gmapsUrl(it) {
    return it.lat != null
      ? "https://www.google.com/maps/search/?api=1&query=" + it.lat + "," + it.lon
      : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(it.name);
  }
  let editId = null;   // 展開備註編輯的那一筆
  function render() {
    renderGroupSelect(); renderGroupChips();
    const f = filterSel();
    let shown = store.items.filter(it =>
      (f === "all" || it.status === f) && (groupSel === "all" || it.list === groupSel));
    const near = $("#w-near").checked && mePos;
    if (near) shown = [...shown].sort((a, b) =>
      (a.lat == null ? 1e9 : distKm(mePos, [a.lat, a.lon])) - (b.lat == null ? 1e9 : distKm(mePos, [b.lat, b.lon])));
    lastShown = shown;
    const want = store.items.filter(i => i.status === "want").length;
    $("#w-count").textContent = "想去 " + want + "，去過 " + (store.items.length - want);
    if (planMode && groupSel !== "all") { renderPlan(shown); renderMarkers(); return; }
    $("#w-list").innerHTML = shown.length ? shown.map(it => `
      <li class="todo-item${it.status === "been" ? " is-done" : ""}" data-id="${it.id}">
        <label><input type="checkbox" ${it.status === "been" ? "checked" : ""} aria-label="去過了">
          <span>${esc(it.name)}<small class="tagchip">${TAGS[it.tag] || "其他"}</small>${it.list ? `<small class="tagchip">${esc(it.list)}</small>` : ""}${it.url ? `<small class="tagchip">${esc(hostOf(it.url))}</small>` : ""}${it.status === "been" && it.stars ? `<small class="tagchip">${"★".repeat(it.stars)}</small>` : ""}${near && it.lat != null ? `<small class="tagchip">距你 ${fmtKm(distKm(mePos, [it.lat, it.lon]))}</small>` : (it.lat != null ? `<small class="tagchip">已標位置</small>` : "")}</span></label>
        ${it.url ? `<a class="linkchip" href="${safeUrl(it.url)}" style="font-size:var(--text-xs)">原文</a>` : ""}
        <a class="linkchip" href="${gmapsUrl(it)}" style="font-size:var(--text-xs)">Google 地圖</a>
        <button type="button" class="todo-edit${editId === it.id ? " is-on" : ""}" data-note aria-label="備註" aria-expanded="${editId === it.id}">✎</button>
        <button type="button" class="todo-edit" data-place aria-label="標位置">標位置</button>
        <button type="button" class="todo-edit" data-group aria-label="歸入清單">清單</button>
        <button type="button" class="todo-del" aria-label="刪除">✕</button>
        ${it.note && editId !== it.id ? `<p class="w-note">${esc(it.note)}</p>` : ""}
        ${editId === it.id ? `<div class="todo-editor"><label>備註<textarea data-f="note" rows="3" maxlength="200" placeholder="自己的筆記、分享來的文案">${esc(it.note || "")}</textarea></label>${it.status === "been" ? `<label>評分<select data-f="stars"><option value="">無</option>${[1, 2, 3, 4, 5].map(n => `<option value="${n}"${it.stars === n ? " selected" : ""}>${"★".repeat(n)}</option>`).join("")}</select></label>` : ""}</div>` : ""}
      </li>`).join("")
      : `<li class="result-note" style="padding:var(--space-2xs) 0">${f === "been" ? "還沒有打勾去過的。" : "清單是空的，上面貼個連結或打個名字加一筆。"}</li>`;
    renderMarkers();
  }
  $("#w-filter").addEventListener("change", render);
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
      const arr = planSibs(it.day || 0);
      arr.forEach((x, i) => { x.ord = i; });
      const i = arr.indexOf(it), j = dir === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= arr.length) return;
      arr[i].ord = j; arr[j].ord = i;
      save(); render();
    } else if (e.target.closest(".todo-del")) {
      if (!confirm("刪除「" + it.name + "」？")) return;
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
    const li = e.target.closest(".todo-item");
    const it = li && store.items.find(x => String(x.id) === li.dataset.id);
    if (!it) return;
    if (f === "note") it.note = e.target.value.trim();
    if (f === "stars") it.stars = Number(e.target.value) || 0;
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
  const today = () => new Date().toISOString().slice(0, 10);
  $("#w-export").addEventListener("click", () => {
    dl("精打細算-待去清單-" + today() + ".json",
      JSON.stringify({ exported: new Date().toISOString(), items: store.items }, null, 1), "application/json");
  });
  // KML：給 Google 我的地圖等用，只含已標位置的
  $("#w-kml").addEventListener("click", () => {
    // 照清單→天數→站序排，排過行程的名稱帶「第X天-站序」
    const pts = [...store.items.filter(i => i.lat != null)]
      .sort((a, b) => (a.list || "").localeCompare(b.list || "") || ((a.day || 99) - (b.day || 99)) || ((a.ord ?? a.created) - (b.ord ?? b.created)));
    if (!pts.length) { alert("還沒有任何一筆標了位置，KML 會是空的。先在地圖標位置。"); return; }
    const xml = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    const seq = {};   // 清單+天 → 目前站序
    dl("精打細算-待去清單-" + today() + ".kml",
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
    dl("精打細算-待去清單-" + today() + ".csv",
      "﻿名稱,分類,清單,狀態,評分,備註,連結,緯度,經度\n" +
      store.items.map(i => [i.name, TAGS[i.tag] || "其他", i.list || "", i.status === "been" ? "去過" : "想去", i.stars || "", i.note || "", i.url || "", i.lat == null ? "" : i.lat, i.lon == null ? "" : i.lon].map(q).join(",")).join("\n"),
      "text/csv");
  });
  $("#w-import").addEventListener("change", e => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(reader.result);
        const items = Array.isArray(d) ? d : d.items;
        if (!Array.isArray(items)) throw new Error("格式不對");
        if (!confirm("匯入 " + items.length + " 筆，取代現有的 " + store.items.length + " 筆？")) return;
        store.items = items.filter(x => x && x.name);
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
    renderMarkers();
  }
  function renderMarkers() {
    if (!map) return;
    layer.clearLayers();
    if (planMode && groupSel !== "all") {
      // 排行程：每天一色，照順序連線、標號
      const pts = [];
      const days = [...new Set(lastShown.map(i => i.day || 0))].filter(d => d > 0).sort((a, b) => a - b);
      for (const d of days) {
        const col = DAY_COLOR[(d - 1) % DAY_COLOR.length];
        const line = [];
        planSibs(d).forEach((it, i) => {
          if (it.lat == null) return;
          const ll = [it.lat, it.lon];
          line.push(ll); pts.push(ll);
          L.marker(ll, { icon: L.divIcon({ className: "mapnum", html: `<i style="background:${col}">${i + 1}</i>`, iconSize: [22, 22], iconAnchor: [11, 11] }) })
            .addTo(layer).bindPopup(`<strong>${esc(it.name)}</strong>（第 ${d} 天第 ${i + 1} 站）<br><a href="${gmapsUrl(it)}">Google 地圖</a>`);
        });
        if (line.length > 1) L.polyline(line, { color: col, weight: 3, opacity: 0.85 }).addTo(layer);
      }
      for (const it of lastShown) {   // 還沒排天的畫灰點
        if (it.lat == null || (it.day || 0) > 0) continue;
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
        `<br><a href="${gmapsUrl(it)}">Google 地圖</a>` + (it.url ? `　<a href="${safeUrl(it.url)}">原文</a>` : ""));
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
        `<li class="todo-item"><button type="button" class="linkchip" data-lat="${p.lat}" data-lon="${p.lon}" style="text-align:left">${esc(p.display_name).slice(0, 80)}</button></li>`).join("")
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

  render();
  // 取得現在位置：定位只在你按的時候做，位置不會存檔也不會上傳
  let meMark = null;
  $("#geo-me").addEventListener("click", () => {
    const note = $("#geo-me-note");
    if (!navigator.geolocation) { note.textContent = "這個瀏覽器不支援定位。"; return; }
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
    }, { enableHighAccuracy: true, timeout: 10000 });
  });

  // 地圖區捲到才載入，省流量
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { ensureMap(); io.disconnect(); } });
    io.observe($("#map"));
  } else ensureMap();
})();

/* 待去清單：連結＋名稱＋分類＋想去/去過；Leaflet＋OSM 地圖標點；Android 分享接收。
   全部存 localStorage，不上傳。 */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const LS = "jdxs_wanted_v1";
  const TAGS = { food: "美食", spot: "景點", shop: "店家", other: "其他" };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u) ? esc(u) : "";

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

  // ── 新增 ──
  $("#w-form").addEventListener("submit", e => {
    e.preventDefault();
    const name = $("#w-name").value.trim();
    if (!name) return;
    const url = $("#w-url").value.trim();
    store.items.unshift({
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      name, url: /^https?:\/\//i.test(url) ? url : "",
      tag: $("#w-tag").value, note: pendingCap, status: "want",
      lat: null, lon: null, created: Date.now(),
    });
    pendingCap = "";
    $("#w-name").value = ""; $("#w-url").value = "";
    $("#share-note").hidden = true;
    save(); render();
  });

  // ── 清單 ──
  function filterSel() { return document.querySelector('input[name="wfilter"]:checked').value; }
  function gmapsUrl(it) {
    return it.lat != null
      ? "https://www.google.com/maps/search/?api=1&query=" + it.lat + "," + it.lon
      : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(it.name);
  }
  let editId = null;   // 展開備註編輯的那一筆
  function render() {
    const f = filterSel();
    const shown = store.items.filter(it => f === "all" || it.status === f);
    const want = store.items.filter(i => i.status === "want").length;
    $("#w-count").textContent = "想去 " + want + "，去過 " + (store.items.length - want);
    $("#w-list").innerHTML = shown.length ? shown.map(it => `
      <li class="todo-item${it.status === "been" ? " is-done" : ""}" data-id="${it.id}">
        <label><input type="checkbox" ${it.status === "been" ? "checked" : ""} aria-label="去過了">
          <span>${esc(it.name)}<small class="tagchip">${TAGS[it.tag] || "其他"}</small>${it.lat != null ? `<small class="tagchip">已標位置</small>` : ""}</span></label>
        ${it.url ? `<a class="linkchip" href="${safeUrl(it.url)}" style="font-size:var(--text-xs)">原文</a>` : ""}
        <a class="linkchip" href="${gmapsUrl(it)}" style="font-size:var(--text-xs)">Google 地圖</a>
        <button type="button" class="todo-edit${editId === it.id ? " is-on" : ""}" data-note aria-label="備註" aria-expanded="${editId === it.id}">✎</button>
        <button type="button" class="todo-edit" data-place aria-label="標位置">標位置</button>
        <button type="button" class="todo-del" aria-label="刪除">✕</button>
        ${it.note && editId !== it.id ? `<p class="w-note">${esc(it.note)}</p>` : ""}
        ${editId === it.id ? `<div class="todo-editor"><label>備註<textarea data-f="note" rows="3" maxlength="200" placeholder="自己的筆記、分享來的文案">${esc(it.note || "")}</textarea></label></div>` : ""}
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
    } else if (e.target.closest("[data-place]")) {
      placingId = it.id;
      $("#geo-bar").hidden = false;
      $("#map-hint").textContent = "正在標「" + it.name + "」：搜地點選結果，或直接點地圖。";
      $("#geo-q").value = it.name;
      ensureMap();
      $("#map").scrollIntoView({ block: "center" });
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
    if (e.target.dataset.f !== "note") return;
    const li = e.target.closest(".todo-item");
    const it = li && store.items.find(x => String(x.id) === li.dataset.id);
    if (!it) return;
    it.note = e.target.value.trim();
    save(); render();
  });

  // ── 備份 ──
  $("#w-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), items: store.items }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "精打細算-待去清單-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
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
    const pts = [];
    for (const it of store.items) {
      if (it.lat == null) continue;
      const m = L.marker([it.lat, it.lon], { opacity: it.status === "been" ? 0.45 : 1 }).addTo(layer);
      m.bindPopup(`<strong>${esc(it.name)}</strong>（${TAGS[it.tag] || "其他"}${it.status === "been" ? "，去過" : ""}）` +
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
  // 地圖區捲到才載入，省流量
  // 取得現在位置：定位只在你按的時候做，位置不會存檔也不會上傳
  let meMark = null;
  $("#geo-me").addEventListener("click", () => {
    const note = $("#geo-me-note");
    if (!navigator.geolocation) { note.textContent = "這個瀏覽器不支援定位。"; return; }
    note.textContent = "定位中…（瀏覽器會先問你要不要允許）";
    navigator.geolocation.getCurrentPosition(pos => {
      ensureMap();
      if (!map) { note.textContent = "地圖還沒載入，往下捲到地圖再按一次。"; return; }
      const ll = [pos.coords.latitude, pos.coords.longitude];
      if (meMark) meMark.remove();
      meMark = L.circleMarker(ll, { radius: 9, color: "#fff", weight: 2, fillColor: "#1a73e8", fillOpacity: 1 })
        .addTo(map).bindPopup("你在這");
      map.setView(ll, 15);
      note.textContent = "標好了：藍點是你現在的位置。";
      $("#map").scrollIntoView({ block: "center" });
    }, err => {
      note.textContent = err.code === 1 ? "你沒有允許定位：手機設定裡開啟這個網站的定位權限再試。"
        : "定位失敗（" + err.message + "），移到收訊好的地方再試。";
    }, { enableHighAccuracy: true, timeout: 10000 });
  });

  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { ensureMap(); io.disconnect(); } });
    io.observe($("#map"));
  } else ensureMap();
})();

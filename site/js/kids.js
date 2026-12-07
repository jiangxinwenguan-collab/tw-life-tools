/* 親子出遊：親子活動（events.js 篩親子）＋地點（outing.js：公園遊戲場、親子館、景點、住宿、圖書館、親子廁所）
   清單／地圖（Leaflet 用到才載）、縣市、附近排序、帶我探（隨機挑一個）、收藏寫進待去清單 jdxs_wanted_v1 */
(function () {
  "use strict";
  const E = window.DATA_EVENTS || { events: [] };
  const O = window.DATA_OUTING || { places: [], srcs: {} };
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u || "") ? esc(u) : "";
  const LS = "jdxs_kids_v1", WANT = "jdxs_wanted_v1", PAGE = 30;

  const TYPES = [
    ["ev", "活動"], ["park", "公園遊戲場"], ["center", "親子館"], ["spot", "景點"],
    ["hotel", "住宿"], ["library", "圖書館"], ["toilet", "親子廁所"],
  ];
  const TYPE_NAME = Object.fromEntries(TYPES);
  const CITY_ORDER = ["基隆市", "台北市", "新北市", "桃園市", "新竹市", "新竹縣", "苗栗縣", "台中市", "彰化縣", "南投縣", "雲林縣", "嘉義市", "嘉義縣", "台南市", "高雄市", "屏東縣", "宜蘭縣", "花蓮縣", "台東縣", "澎湖縣", "金門縣", "連江縣"];

  // ── 資料整併成同一種格式 ──
  const KID_RE = /親子|兒童|孩子|小朋友|寶寶|幼兒|繪本|童話|童趣|家庭日|闔家/;
  const pad = n => String(n).padStart(2, "0");
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const today = t0.getFullYear() + "-" + pad(t0.getMonth() + 1) + "-" + pad(t0.getDate());
  const t3 = new Date(t0); t3.setDate(t0.getDate() + 3);
  const soon = t3.getFullYear() + "-" + pad(t3.getMonth() + 1) + "-" + pad(t3.getDate());
  const fmtD = s => s ? Number(s.slice(5, 7)) + "/" + Number(s.slice(8, 10)) : "";

  const items = [];
  for (const e of (E.events || [])) {
    if (!(e.cats || []).includes("親子") && !KID_RE.test(e.title)) continue;
    if (!e.long && e.end && e.end < today) continue;   // 已結束的不列
    items.push({
      k: "ev", name: e.title, city: (e.cities || [])[0] || "", cities: e.cities || [],
      sub: e.place || "", note: e.long ? "長期展" : (e.start === e.end ? fmtD(e.start) : fmtD(e.start) + "–" + fmtD(e.end)),
      lat: e.lat == null ? null : e.lat, lng: e.lng == null ? null : e.lng,
      url: e.url, src: e.src || "", start: e.start, end: e.end, wk: !!e.wk, free: !!e.free, long: !!e.long,
    });
  }
  for (const p of (O.places || [])) {
    if (!TYPE_NAME[p.t]) continue;
    items.push({
      k: p.t, name: p.name, city: p.city || "", cities: p.city ? [p.city] : [], sub: p.addr || "", note: p.note || "",
      lat: typeof p.lat === "number" ? p.lat : null, lng: typeof p.lng === "number" ? p.lng : null,
      url: p.url || "", src: (O.srcs && O.srcs[p.src]) || "",
    });
  }

  const ups = [E.updated, O.updated].filter(Boolean).sort();
  $("#kd-updated").textContent = ups.length ? "上次更新 " + ups[ups.length - 1] + "。" : "";

  // ── 狀態 ──
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS)) || {}; } catch (err) {}
  const st = {
    type: TYPE_NAME[saved.type] ? saved.type : "ev",
    city: CITY_ORDER.includes(saved.city) ? saved.city : "",
    view: "list", near: null, shown: PAGE,
  };
  const keep = () => { try { localStorage.setItem(LS, JSON.stringify({ type: st.type, city: st.city })); } catch (err) {} };
  const timeVal = () => (document.querySelector('input[name="kd-time"]:checked') || {}).value || "two";

  // ── 距離 ──
  const dist = (a, b, c, d) => {
    const R = 6371, r = x => x * Math.PI / 180;
    const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const km = it => (st.near && it.lat != null) ? dist(st.near[0], st.near[1], it.lat, it.lng) : null;
  const fmtKm = d => d == null ? "" : d < 1 ? Math.round(d * 1000) + " 公尺" : (d < 10 ? d.toFixed(1) : Math.round(d)) + " 公里";

  function filtered(type) {
    const tv = timeVal();
    let list = items.filter(it => it.k === type && (!st.city || it.cities.includes(st.city)));
    if (type === "ev") {
      if (tv === "wk") list = list.filter(it => it.wk);
      if (tv === "end") list = list.filter(it => !it.long && it.end >= today && it.end <= soon);
    }
    if (st.near) {
      list = list.map(it => [km(it), it]).sort((a, b) => (a[0] == null) - (b[0] == null) || a[0] - b[0]).map(x => x[1]);
    } else if (type === "ev") {
      list = list.slice().sort((a, b) => (a.long - b.long) || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    }
    return list;
  }

  // ── 分類按鈕（帶筆數）、縣市選單 ──
  const typesEl = $("#kd-types");
  function drawTypes() {
    typesEl.innerHTML = TYPES.map(([k, n]) => {
      const c = items.filter(it => it.k === k && (!st.city || it.cities.includes(st.city))).length;
      return `<label class="key"><input type="radio" name="kd-type" value="${k}"${k === st.type ? " checked" : ""}><span>${n}<small class="num">${c}</small></span></label>`;
    }).join("");
  }
  typesEl.addEventListener("change", e => { st.type = e.target.value; st.shown = PAGE; keep(); render(); });

  const citySel = $("#kd-city");
  const have = new Set(items.flatMap(it => it.cities));
  citySel.innerHTML = `<option value="">全部縣市</option>` + CITY_ORDER.filter(c => have.has(c)).map(c => `<option${c === st.city ? " selected" : ""}>${c}</option>`).join("");
  citySel.addEventListener("change", () => { st.city = citySel.value; st.shown = PAGE; keep(); drawTypes(); render(); });
  $("#kd-time").addEventListener("change", () => { st.shown = PAGE; render(); });

  // ── 附近 ──
  const nearBtn = $("#kd-near");
  nearBtn.addEventListener("click", () => {
    if (st.near) { st.near = null; nearBtn.setAttribute("aria-pressed", "false"); nearBtn.textContent = "附近"; render(); return; }
    if (!navigator.geolocation) { $("#kd-count").textContent = "這個瀏覽器不支援定位。"; return; }
    nearBtn.textContent = "定位中…";
    navigator.geolocation.getCurrentPosition(pos => {
      st.near = [pos.coords.latitude, pos.coords.longitude];
      nearBtn.setAttribute("aria-pressed", "true"); nearBtn.textContent = "附近 ✓";
      st.shown = PAGE; render();
    }, () => {
      nearBtn.textContent = "附近";
      $("#kd-count").textContent = "拿不到位置：請允許這個網站使用定位，或改用縣市選單。";
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });

  // ── 卡片 ──
  function navUrl(it) {
    const q = it.lat != null ? it.lat + "," + it.lng : (it.name + " " + (it.sub || it.city));
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
  }
  function wantSet() {
    try { const s = JSON.parse(localStorage.getItem(WANT)); return new Set(((s && s.items) || []).map(x => x.name)); } catch (err) { return new Set(); }
  }
  function acts(it, i, saved) {
    const has = saved.has(it.name.slice(0, 40));
    return `<a class="linkchip" href="${esc(navUrl(it))}" target="_blank" rel="noopener">導航</a>` +
      (safeUrl(it.url) ? `<a class="linkchip" href="${safeUrl(it.url)}" target="_blank" rel="noopener">詳情</a>` : "") +
      `<button type="button" class="linkchip" data-save="${i}"${has ? " disabled" : ""}>${has ? "已收藏" : "收藏"}</button>`;
  }
  function card(it, i, saved) {
    const d = km(it);
    const head = it.k === "ev"
      ? `<span class="num">${esc(it.note)}</span>${it.free ? `<small class="tagchip tagchip--free">免費</small>` : ""}`
      : `<small class="tagchip">${esc(TYPE_NAME[it.k])}</small>${it.note ? `<span>${esc(it.note)}</span>` : ""}`;
    return `<li class="ev">
      <p class="ev__head">${head}${d != null ? `<span class="kd-km num">${fmtKm(d)}</span>` : ""}</p>
      <p class="ev__title">${esc(it.name)}</p>
      <p class="ev__place">${esc(it.cities.join("、"))}${it.sub ? "　" + esc(it.sub) : ""}${it.src ? `<small class="ev__src">　來源：${esc(it.src)}</small>` : ""}</p>
      <p class="ev__act">${acts(it, i, saved)}</p>
    </li>`;
  }

  // ── 繪製 ──
  let cur = [];
  const listEl = $("#kd-list"), moreBtn = $("#kd-more");
  function render() {
    $("#kd-time").hidden = st.type !== "ev";
    cur = filtered(st.type);
    const where = st.city || "全台";
    const noGeo = cur.filter(it => it.lat == null).length;
    let msg = `${where}${TYPE_NAME[st.type]}共 ${cur.length} 筆`;
    if (st.near) msg += "，由近到遠";
    if (st.view === "map" && noGeo) msg += `；其中 ${noGeo} 筆資料沒有座標，地圖上不會出現`;
    if (st.near && noGeo && st.view === "list") msg += `（沒有座標的 ${noGeo} 筆排在最後）`;
    $("#kd-count").textContent = msg + "。";
    if (st.view === "map") { listEl.innerHTML = ""; moreBtn.hidden = true; drawMap(); return; }
    const saved = wantSet();
    listEl.innerHTML = cur.length
      ? cur.slice(0, st.shown).map((it, i) => card(it, i, saved)).join("")
      : `<li class="ev-empty"><p>${esc(where)}目前沒有這類資料。${st.city ? "換個縣市或選「全部縣市」看看。" : ""}</p></li>`;
    moreBtn.hidden = cur.length <= st.shown;
  }
  moreBtn.addEventListener("click", () => { st.shown += PAGE; render(); });

  // ── 地圖（Leaflet 用到才載，跟待去清單同版本） ──
  let map = null, layer = null, loading = null;
  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((ok, bad) => {
      const css = document.createElement("link");
      css.rel = "stylesheet"; css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
      document.head.appendChild(css);
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
      s.onload = ok; s.onerror = bad;
      document.head.appendChild(s);
    });
    return loading;
  }
  const COLOR = { ev: "#e2574c", park: "#2f9e5b", center: "#d9822b", spot: "#3d7cc9", hotel: "#8a5cc2", library: "#6b7a3a", toilet: "#4a8f9c" };
  function drawMap() {
    const box = $("#kd-map");
    loadLeaflet().then(() => {
      const L = window.L;
      if (!map) {
        map = L.map(box).setView([23.7, 120.95], 7);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
      }
      map.invalidateSize();
      if (layer) layer.remove();
      layer = L.layerGroup().addTo(map);
      const pts = [];
      cur.forEach((it, i) => {
        if (it.lat == null) return;
        pts.push([it.lat, it.lng]);
        L.circleMarker([it.lat, it.lng], { radius: 7, weight: 2, color: "#ffffff", fillColor: COLOR[it.k] || "#333", fillOpacity: 1 })
          .bindPopup(`<strong>${esc(it.name)}</strong><br>${esc(it.k === "ev" ? it.note : (it.note || TYPE_NAME[it.k]))}<br><span class="kd-pop">${acts(it, i, wantSet())}</span>`)
          .addTo(layer);
      });
      if (st.near) { L.circleMarker(st.near, { radius: 9, color: "#fff", weight: 2, fillColor: "#1a73e8", fillOpacity: 1 }).addTo(layer); }
      if (st.near) map.setView(st.near, 13);
      else if (pts.length) map.fitBounds(pts, { padding: [24, 24], maxZoom: 14 });
    }).catch(() => { $("#kd-count").textContent = "地圖載入失敗，請檢查網路後再切一次。"; });
  }
  function setView(v) {
    st.view = v;
    $("#kd-v-list").setAttribute("aria-pressed", String(v === "list"));
    $("#kd-v-map").setAttribute("aria-pressed", String(v === "map"));
    $("#kd-map").hidden = v !== "map";
    render();
  }
  $("#kd-v-list").addEventListener("click", () => setView("list"));
  $("#kd-v-map").addEventListener("click", () => setView("map"));

  // ── 收藏（清單、地圖泡泡、帶我探共用） ──
  let pickPool = null;
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-save]");
    if (!b) return;
    const src = b.closest("#kd-dlg") ? pickPool : cur;
    const it = src && src[Number(b.dataset.save)];
    if (!it) return;
    let s;
    try { s = JSON.parse(localStorage.getItem(WANT)) || { items: [] }; } catch (err) { s = { items: [] }; }
    if (!Array.isArray(s.items)) s.items = [];
    const name = it.name.slice(0, 40);
    if (!s.items.some(x => x.name === name)) {
      s.items.unshift({
        id: Date.now() + "" + Math.floor(Math.random() * 1000),
        name, url: /^https?:\/\//i.test(it.url || "") ? it.url : "", tag: "spot",
        note: it.k === "ev" ? ("親子活動 " + it.note + (it.sub ? "，" + it.sub : "")).slice(0, 80) : (TYPE_NAME[it.k] + (it.sub ? "，" + it.sub : "")).slice(0, 80),
        status: "want", lat: it.lat, lon: it.lng, created: Date.now(), end: it.k === "ev" && !it.long ? it.end : undefined,
      });
      try { localStorage.setItem(WANT, JSON.stringify(s)); } catch (err) {}
    }
    b.textContent = "已收藏"; b.disabled = true;
    drawAlert();
  });

  // ── 收藏的活動快結束提醒（看待去清單裡跟活動同名、3 天內結束的） ──
  function drawAlert() {
    const el = $("#kd-alert");
    let s;
    try { s = JSON.parse(localStorage.getItem(WANT)) || {}; } catch (err) { s = {}; }
    const names = new Set(((s.items) || []).filter(x => x.status !== "been").map(x => x.name));
    const hit = items.filter(it => it.k === "ev" && !it.long && names.has(it.name.slice(0, 40)) && it.end >= today && it.end <= soon);
    if (!hit.length) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<strong>收藏的活動快結束了</strong><ul>${hit.slice(0, 5).map(it => `<li>${esc(it.name)}<span class="num">（${fmtD(it.end)} 結束）</span></li>`).join("")}</ul>`;
  }

  // ── 帶我探：從目前篩選結果隨機挑；沒有就從全台這週末的親子活動挑 ──
  const dlg = $("#kd-dlg");
  let lastPick = -1;
  function pickOne() {
    if (!pickPool.length) { $("#kd-dlg-card").innerHTML = "<p>沒有可以挑的，換個分類或縣市再試。</p>"; $("#kd-dlg-acts").innerHTML = ""; return; }
    let i = Math.floor(Math.random() * pickPool.length);
    if (pickPool.length > 1 && i === lastPick) i = (i + 1) % pickPool.length;
    lastPick = i;
    const it = pickPool[i], d = km(it);
    $("#kd-dlg-card").innerHTML = `<p class="kd-dlg__type">${esc(TYPE_NAME[it.k])}${it.k === "ev" ? "　" + esc(it.note) : ""}${d != null ? "　" + fmtKm(d) : ""}</p>
      <p class="kd-dlg__name">${esc(it.name)}</p>
      <p class="ev__place">${esc(it.cities.join("、"))}${it.sub ? "　" + esc(it.sub) : ""}</p>
      ${it.k !== "ev" && it.note ? `<p class="ev__place">${esc(it.note)}</p>` : ""}`;
    $("#kd-dlg-acts").innerHTML = acts(it, i, wantSet());
  }
  document.querySelectorAll("[data-pick]").forEach(b => b.addEventListener("click", () => {
    pickPool = filtered(st.type);
    let hint = `從目前的「${st.city || "全台"}${TYPE_NAME[st.type]}」${pickPool.length} 筆裡隨機挑一個。`;
    if (!pickPool.length) {
      pickPool = items.filter(it => it.k === "ev" && it.wk);
      hint = `目前篩選沒有資料，改從全台這週末的親子活動 ${pickPool.length} 筆裡挑。`;
    }
    $("#kd-dlg-hint").textContent = hint;
    lastPick = -1;
    pickOne();
    dlg.showModal();
  }));
  $("#kd-dlg-again").addEventListener("click", pickOne);
  $("#kd-dlg-x").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });

  drawTypes();
  drawAlert();
  render();
})();

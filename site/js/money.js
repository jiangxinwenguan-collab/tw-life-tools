/* 極簡記帳：localStorage（jdxs_money_v1）；登入後由 account.js 逐筆同步到自己的帳號。 */
(function () {
  "use strict";
  const KEY = "jdxs_money_v1";
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = n => Number(n).toLocaleString("zh-Hant-TW");

  // 每個分類一個固定顏色＋一個圖示（抄記帳 App 的通例：顏色跟著分類走，一眼認得）
  const I = (d, extra) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${d}${extra || ""}</svg>`;
  const ICON = {
    food: I('<path d="M4 11a8 8 0 0 0 16 0z"/><path d="M4 11h16"/>'),
    transport: I('<rect x="5" y="4" width="14" height="13" rx="2"/><path d="M5 10h14"/>', '<circle cx="8.5" cy="19" r="1.4"/><circle cx="15.5" cy="19" r="1.4"/>'),
    shop: I('<path d="M6 8h12l-1.2 12H7.2z"/><path d="M9 8a3 3 0 0 1 6 0"/>'),
    fun: I('<rect x="3.5" y="7" width="17" height="10" rx="2"/><path d="M15 7v10" stroke-dasharray="2.4 2.2"/>'),
    daily: I('<path d="M3.5 11 12 4l8.5 7V20h-17z"/>'),
    med: I('<path d="M12 5v14M5 12h14" stroke-width="2.6"/>'),
    other: I('<circle cx="6" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="18" cy="12" r="1.5" fill="currentColor"/>'),
    inc: I('<circle cx="12" cy="12" r="8"/><path d="M12 16V8M9 11l3-3 3 3"/>'),
  };
  const CATS = [
    ["food", "餐飲", "var(--color-accent-3)"], ["transport", "交通", "var(--color-sugar)"],
    ["shop", "購物", "var(--color-sand)"], ["fun", "娛樂", "var(--color-accent)"],
    ["daily", "日常", "var(--color-hill-2)"], ["med", "醫療", "var(--color-hill-1)"],
    ["other", "其他", "var(--color-paper-3)"], ["inc", "收入", "var(--color-mint)"],
  ];
  const CAT_NAME = Object.fromEntries(CATS.map(c => [c[0], c[1]]));
  const CAT_TINT = Object.fromEntries(CATS.map(c => [c[0], c[2]]));

  // 每筆逐欄檢查（載入、匯入共用）：格式不合格回 null；照原本的欄位順序重建，正常資料洗完內容不變
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const ENTRY_KEYS = ["id", "date", "amount", "cat", "note", "type"];
  function cleanEntry(x) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return null;
    const date = x.date, amount = Number(x.amount);
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const dt = new Date(date + "T00:00:00");
    if (isNaN(dt) || dt.getFullYear() !== Number(date.slice(0, 4)) || dt.getMonth() + 1 !== Number(date.slice(5, 7)) || dt.getDate() !== Number(date.slice(8, 10))) return null;
    if (!Number.isFinite(amount) || amount <= 0) return null;
    if (x.type !== "exp" && x.type !== "inc") return null;
    const v = {
      id: typeof x.id === "string" || Number.isFinite(x.id) ? x.id : undefined,   // 載入時不改編號（同步靠編號對應）
      date, amount,
      cat: own(CAT_NAME, x.cat) ? x.cat : "other",
      note: (x.note == null ? "" : String(x.note)).slice(0, 50),
      type: x.type,
    };
    const out = {};
    for (const k of [...Object.keys(x), ...ENTRY_KEYS]) if (own(v, k) && v[k] !== undefined && !own(out, k)) out[k] = v[k];
    return out;
  }

  let store, seen;   // seen＝手上這份是從哪個內容讀來的
  function readStore() {
    seen = localStorage.getItem(KEY);
    try { store = JSON.parse(seen) || {}; } catch (e) { store = {}; }
    if (!store || typeof store !== "object" || Array.isArray(store)) store = {};
    if (!Array.isArray(store.entries)) store.entries = [];
    else store.entries = store.entries.map(cleanEntry).filter(Boolean);
    if (typeof store.budget !== "number") store.budget = null;
  }
  readStore();
  const save = () => { try { const s = JSON.stringify(store); localStorage.setItem(KEY, s); seen = s; } catch (e) {} };
  // 同步下來、別的分頁改過、從背景或上一頁回來：先換成最新的，之後存檔才不會蓋掉新資料
  const refreshStore = () => { if (localStorage.getItem(KEY) !== seen) { readStore(); render(); } };
  ["jdxs:ledger", "storage", "pageshow"].forEach(ev => window.addEventListener(ev, refreshStore));
  ["visibilitychange", "prerenderingchange"].forEach(ev => document.addEventListener(ev, refreshStore));
  window.JDXS_LEDGER_LIVE = true;

  const pad = n => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  let ym = today().slice(0, 7);   // 目前檢視的月份 YYYY-MM

  /* 分類格：圖示＋名稱，一格一色 */
  $("#m-cats").innerHTML = CATS.map(([k, n, tint], i) =>
    `<label class="m-cat" style="--c:${tint}"><input type="radio" name="mcat" value="${k}" ${i === 0 ? "checked" : ""}><span><i>${ICON[k]}</i>${n}</span></label>`).join("");
  $("#m-date").value = today();
  $("#m-cats").addEventListener("change", () => {
    $("#m-add").textContent = document.querySelector('input[name="mcat"]:checked').value === "inc" ? "記收入" : "記支出";
  });

  /* 大數字鍵盤：點出金額，不叫出系統鍵盤 */
  let amtStr = "";
  const showAmt = () => { $("#m-amt-show").textContent = fmt(Number(amtStr || 0)); $("#m-hint").textContent = ""; };
  $("#m-pad").innerHTML =
    ["7", "8", "9", "4", "5", "6", "1", "2", "3", "00", "0", "退格"]
      .map(k => `<button type="button" data-k="${k}">${k}</button>`).join("") +
    `<button type="submit" class="m-ok" id="m-add">記支出</button>`;
  $("#m-pad").addEventListener("click", e => {
    const b = e.target.closest("[data-k]");
    if (!b) return;
    const k = b.dataset.k;
    if (k === "退格") amtStr = amtStr.slice(0, -1);
    else if (amtStr.length < 9) {
      if (k === "00") { if (amtStr) amtStr = (amtStr + "00").slice(0, 9); }
      else if (!(k === "0" && !amtStr)) amtStr += k;
    }
    showAmt();
  });

  /* 手機：清單優先，「記一筆」浮鈕打開輸入面板 */
  const sheet = $("#m-sheet"), fab = $("#m-fab");
  const openSheet = o => {
    sheet.classList.toggle("is-open", o);
    fab.setAttribute("aria-expanded", String(o));
  };
  fab.addEventListener("click", () => openSheet(!sheet.classList.contains("is-open")));
  $("#m-close").addEventListener("click", () => openSheet(false));
  document.addEventListener("keydown", e => { if (e.key === "Escape") openSheet(false); });

  /* 新增 */
  $("#m-form").addEventListener("submit", e => {
    e.preventDefault();
    const amt = Math.round(Number(amtStr));
    if (!amt || amt <= 0) { $("#m-hint").textContent = "先輸入金額"; return; }
    const cat = document.querySelector('input[name="mcat"]:checked').value;
    store.entries.unshift({
      id: Date.now() + "" + Math.floor(Math.random() * 1000),
      date: $("#m-date").value || today(),
      amount: amt,
      cat,
      note: $("#m-note").value.trim(),
      type: cat === "inc" ? "inc" : "exp",
    });
    save();
    amtStr = ""; showAmt();
    $("#m-note").value = "";
    ym = ($("#m-date").value || today()).slice(0, 7);
    render();
    openSheet(false);
  });

  /* 月份切換 */
  document.addEventListener("click", e => {
    const mv = e.target.closest("[data-mmv]");
    if (mv) {
      const d = new Date(ym + "-15");
      d.setMonth(d.getMonth() + Number(mv.dataset.mmv));
      ym = d.getFullYear() + "-" + pad(d.getMonth() + 1);
      render();
      return;
    }
    const del = e.target.closest("[data-mdel]");
    if (del) {
      const x = store.entries.find(y => y.id === del.dataset.mdel);
      if (x && !confirm("刪除「" + (x.note || CAT_NAME[x.cat] || "其他") + " " + fmt(x.amount) + "」這筆？無法復原")) return;
      store.entries = store.entries.filter(x => x.id !== del.dataset.mdel);
      save(); render();
    }
  });

  /* 預算 */
  $("#m-budget-set").addEventListener("click", () => {
    const v = prompt("每月支出預算（元，留空＝取消預算）：", store.budget || "");
    if (v === null) return;
    const s = v.trim();
    if (s === "") store.budget = null;                       // 留空＝取消預算
    else {
      const n = Math.round(Number(s.replace(/[,，\s]/g, "").replace(/元$/, "")));
      if (!Number.isFinite(n) || n <= 0) { alert("請輸入數字"); return; }   // 無效值保留原預算
      store.budget = n;
    }
    save(); render();
  });

  /* 畫面 */
  function render() {
    const [y, m] = ym.split("-");
    $("#m-title").textContent = y + " 年 " + Number(m) + " 月";
    const list = store.entries.filter(x => (x.date || "").slice(0, 7) === ym);
    const exp = list.filter(x => x.type === "exp").reduce((s, x) => s + x.amount, 0);
    const inc = list.filter(x => x.type === "inc").reduce((s, x) => s + x.amount, 0);
    $("#m-exp").textContent = fmt(exp);
    $("#m-inc").textContent = fmt(inc);
    $("#m-bal").textContent = (inc - exp >= 0 ? "" : "−") + fmt(Math.abs(inc - exp));

    // 預算
    const isThisMonth = ym === today().slice(0, 7);
    if (store.budget) {
      const pct = Math.min(100, Math.round(exp / store.budget * 100));
      $("#m-budget-note").textContent = `預算 ${fmt(store.budget)} 元，已用 ${fmt(exp)}（${Math.round(exp / store.budget * 100)}%）` + (exp > store.budget ? "，超支了" : "");
      $("#m-budget-track").hidden = false;
      const fill = $("#m-budget-fill");
      fill.style.width = pct + "%";
      fill.style.background = exp > store.budget ? "var(--color-accent-3)" : exp > store.budget * 0.8 ? "var(--color-sugar)" : "var(--color-mint)";
      $("#m-budget-set").textContent = "改預算";
    } else {
      $("#m-budget-note").textContent = isThisMonth ? "還沒設預算。" : "";
      $("#m-budget-track").hidden = true;
      $("#m-budget-set").textContent = "設定每月預算";
    }

    // 分類占比（只算支出）
    const byCat = {};
    for (const x of list) if (x.type === "exp") byCat[x.cat] = (byCat[x.cat] || 0) + x.amount;
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    $("#m-catbars").innerHTML = cats.map(([k, v]) => `
      <div style="display:flex;align-items:center;gap:var(--space-xs);margin-bottom:var(--space-2xs)">
        <span style="flex:0 0 3.5em">${own(CAT_NAME, k) ? CAT_NAME[k] : "其他"}</span>
        <span style="flex:1;height:12px;border-radius:var(--radius-input);background:var(--color-paper-3);overflow:hidden"><span style="display:block;height:100%;width:${exp ? Math.max(2, Math.round(v / exp * 100)) : 0}%;background:${own(CAT_TINT, k) ? CAT_TINT[k] : "var(--color-sand)"}"></span></span>
        <span class="num" style="flex:0 0 5.5em;text-align:right">${fmt(v)}</span>
      </div>`).join("") || (list.length ? "" : "");

    // 明細（日期新到舊）
    const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)));
    let lastDate = "";
    $("#m-list").innerHTML = sorted.length ? sorted.map(x => {
      const head = x.date !== lastDate ? `<li class="result-note num" style="padding:var(--space-2xs) 0 0">${esc(x.date.slice(5).replace("-", "/"))}</li>` : "";
      lastDate = x.date;
      return head + `<li class="todo-item">
        <small class="tagchip" style="margin-left:0;background:color-mix(in oklab, ${own(CAT_TINT, x.cat) ? CAT_TINT[x.cat] : "var(--color-paper-3)"} 55%, transparent)">${own(CAT_NAME, x.cat) ? CAT_NAME[x.cat] : "其他"}</small>
        <span style="flex:1;overflow-wrap:anywhere">${esc(x.note || "")}</span>
        <span class="num" style="font-weight:600;${x.type === "inc" ? "color:var(--color-ink)" : ""}">${x.type === "inc" ? "+" : "−"}${fmt(x.amount)}</span>
        <button type="button" class="todo-del" data-mdel="${esc(x.id)}" aria-label="刪除">✕</button>
      </li>`;
    }).join("") : '<li class="result-note" style="padding:var(--space-2xs) 0">這個月還沒有記帳。</li>';
    $("#m-count").textContent = `共 ${store.entries.length} 筆`;
  }

  /* 備份 */
  $("#m-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(store, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "記帳備份-" + today() + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $("#m-import").addEventListener("change", async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j || !Array.isArray(j.entries)) throw new Error("格式不對");
      if (!confirm(`備份檔有 ${j.entries.length} 筆，會取代現有的 ${store.entries.length} 筆，帳號裡的也會一起換掉（無法復原）。確定匯入？`)) return;
      // 逐筆重建，只留格式合格的
      const ids = new Set(), entries = [];
      j.entries.forEach((x, i) => {
        const c = cleanEntry(x);
        if (!c) return;
        let id = c.id == null ? "" : String(c.id);
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || ids.has(id)) id = Date.now() + "" + i + Math.floor(Math.random() * 1000);
        ids.add(id);
        entries.push({ id, date: c.date, amount: c.amount, cat: c.cat, note: c.note, type: c.type });
      });
      const skipped = j.entries.length - entries.length;
      const b = Number(j.budget);
      store = { entries, budget: typeof j.budget === "number" && Number.isFinite(b) && b > 0 ? b : null };
      save(); render();
      if (skipped) alert("匯入完成，略過 " + skipped + " 筆格式不對的。");
    } catch (err) { alert("讀不懂這個備份檔：" + err.message); }
    finally { e.target.value = ""; }
  });

  render();
})();

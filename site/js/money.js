/* 極簡記帳：localStorage（jdxs_money_v1），不離開裝置。 */
(function () {
  "use strict";
  const KEY = "jdxs_money_v1";
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = n => Number(n).toLocaleString("zh-Hant-TW");

  // 每個分類一個固定顏色（抄記帳 App 的通例：顏色跟著分類走，一眼認得）
  const CATS = [
    ["food", "餐飲", "var(--color-accent-3)"], ["transport", "交通", "var(--color-sugar)"],
    ["shop", "購物", "var(--color-sand)"], ["fun", "娛樂", "var(--color-accent)"],
    ["daily", "日常", "var(--color-hill-2)"], ["med", "醫療", "var(--color-hill-1)"],
    ["other", "其他", "var(--color-paper-3)"], ["inc", "收入", "var(--color-mint)"],
  ];
  const CAT_NAME = Object.fromEntries(CATS.map(c => [c[0], c[1]]));
  const CAT_TINT = Object.fromEntries(CATS.map(c => [c[0], c[2]]));

  let store;
  try { store = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { store = {}; }
  if (!Array.isArray(store.entries)) store.entries = [];
  if (typeof store.budget !== "number") store.budget = null;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} };

  const pad = n => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  let ym = today().slice(0, 7);   // 目前檢視的月份 YYYY-MM

  /* 分類鍵 */
  $("#m-cats").innerHTML = CATS.map(([k, n, tint], i) =>
    `<label class="key"><input type="radio" name="mcat" value="${k}" ${i === 0 ? "checked" : ""}><span><span aria-hidden="true" style="display:inline-block;width:.65em;height:.65em;border-radius:3px;background:${tint};margin-right:var(--space-3xs);vertical-align:baseline"></span>${n}</span></label>`).join("");
  $("#m-date").value = today();
  $("#m-cats").addEventListener("change", () => {
    $("#m-add").textContent = document.querySelector('input[name="mcat"]:checked').value === "inc" ? "記收入" : "記支出";
  });

  /* 新增 */
  $("#m-form").addEventListener("submit", e => {
    e.preventDefault();
    const amt = Math.round(Number($("#m-amt").value));
    if (!amt || amt <= 0) return;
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
    $("#m-amt").value = ""; $("#m-note").value = "";
    ym = ($("#m-date").value || today()).slice(0, 7);
    render();
    $("#m-amt").focus();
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
      store.entries = store.entries.filter(x => x.id !== del.dataset.mdel);
      save(); render();
    }
  });

  /* 預算 */
  $("#m-budget-set").addEventListener("click", () => {
    const v = prompt("每月支出預算（元，留空＝取消預算）：", store.budget || "");
    if (v === null) return;
    const n = Math.round(Number(v));
    store.budget = (v.trim() === "" || !n || n <= 0) ? null : n;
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
        <span style="flex:0 0 3.5em">${CAT_NAME[k] || k}</span>
        <span style="flex:1;height:12px;border-radius:var(--radius-input);background:var(--color-paper-3);overflow:hidden"><span style="display:block;height:100%;width:${exp ? Math.max(2, Math.round(v / exp * 100)) : 0}%;background:${CAT_TINT[k] || "var(--color-sand)"}"></span></span>
        <span class="num" style="flex:0 0 5.5em;text-align:right">${fmt(v)}</span>
      </div>`).join("") || (list.length ? "" : "");

    // 明細（日期新到舊）
    const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    let lastDate = "";
    $("#m-list").innerHTML = sorted.length ? sorted.map(x => {
      const head = x.date !== lastDate ? `<li class="result-note num" style="padding:var(--space-2xs) 0 0">${esc(x.date.slice(5).replace("-", "/"))}</li>` : "";
      lastDate = x.date;
      return head + `<li class="todo-item">
        <small class="tagchip" style="margin-left:0;background:color-mix(in oklab, ${CAT_TINT[x.cat] || "var(--color-paper-3)"} 55%, transparent)">${CAT_NAME[x.cat] || "其他"}</small>
        <span style="flex:1;overflow-wrap:anywhere">${esc(x.note || "")}</span>
        <span class="num" style="font-weight:600;${x.type === "inc" ? "color:var(--color-ink)" : ""}">${x.type === "inc" ? "+" : "−"}${fmt(x.amount)}</span>
        <button type="button" class="todo-del" data-mdel="${x.id}" aria-label="刪除">✕</button>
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
      if (!Array.isArray(j.entries)) throw new Error("格式不對");
      if (!confirm(`備份檔有 ${j.entries.length} 筆，會取代現有的 ${store.entries.length} 筆（無法復原）。確定匯入？`)) return;
      store = { entries: j.entries, budget: typeof j.budget === "number" ? j.budget : null };
      save(); render();
    } catch (err) { alert("讀不懂這個備份檔：" + err.message); }
    e.target.value = "";
  });

  render();
})();

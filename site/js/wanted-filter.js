/* 待去清單的分類與篩選：類型、國家、縣市→分區、營業時間。wanted.js 之前載入。
   每筆可有的欄位（都可不填）：ty 類型陣列、co 國家、ci 縣市、di 分區、ad 地址、hr 營業時間文字、shut 歇業狀態、g Google 地圖代號。
   hr 寫法：「週一至週五 11:00-14:00,17:00-21:00;週六 11:00-21:00;週日 休」。只存文字，Firestore 不收巢狀陣列。 */
(function () {
  "use strict";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TYPES = ["火鍋", "吃到飽", "燒肉燒烤", "牛肉麵", "麵食", "拉麵", "水餃餅類", "飯類便當", "牛羊肉湯", "台式小吃", "炸雞鹽酥雞", "海鮮", "中式熱炒",
    "日式料理", "居酒屋", "咖哩", "港式", "韓式", "泰越南洋", "印度中東", "義式披薩", "美式漢堡", "牛排西餐", "餐酒館", "早餐早午餐", "咖啡甜點", "素食"];
  // 北到南，離島最後
  const CITIES = ["基隆市", "台北市", "新北市", "桃園市", "新竹市", "新竹縣", "苗栗縣", "台中市", "彰化縣", "南投縣", "雲林縣", "嘉義市", "嘉義縣",
    "台南市", "高雄市", "屏東縣", "宜蘭縣", "花蓮縣", "台東縣", "澎湖縣", "金門縣", "連江縣"];
  const DAY = "日一二三四五六";          // 跟 Date.getDay() 同順序
  const WEEK = [1, 2, 3, 4, 5, 6, 0];    // 顯示從週一開始
  const PARTS = [["早上", 300, 660], ["中午", 660, 840], ["下午", 840, 1020], ["晚上", 1020, 1260], ["宵夜", 1260, 1620]];

  // ── 營業時間 ──
  const DAYS_RE = "(?:星期|禮拜|週|周)\\s*[一二三四五六日天](?:\\s*(?:[-~–—～至到、,，及和]\\s*)(?:星期|禮拜|週|周)?\\s*[一二三四五六日天](?![\\d:]))*";
  const AP = "(?:(上午|早上|凌晨|中午|下午|晚上)\\s*)?";
  const TIME_RE = AP + "(\\d{1,2})[:：](\\d{2})\\s*(?:-|–|—|~|～|至|到)\\s*" + AP + "(\\d{1,2})[:：](\\d{2})";
  const CLOSED_RE = "公休|店休|休息|休業|未營業|休";
  const dayNo = c => c === "天" ? 0 : DAY.indexOf(c);
  function daysIn(s) {
    const out = [];
    const t = s.replace(/星期|禮拜|週|周|\s/g, "");
    for (let i = 0; i < t.length; i++) {
      const d = dayNo(t[i]);
      if (d < 0) continue;
      const prev = out[out.length - 1];
      if (i > 1 && /[-~–—～至到]/.test(t[i - 1]) && prev != null) {
        for (let k = (prev + 1) % 7; k !== d; k = (k + 1) % 7) out.push(k);
      }
      out.push(d);
    }
    return out;
  }
  const mins = (ap, h, m) => {
    h = Number(h); m = Number(m);
    if (h > 29 || m > 59) return null;
    if (/下午|晚上/.test(ap || "") && h < 12) h += 12;
    else if (ap === "中午" && h < 11) h += 12;
    else if (/晚上|凌晨|上午|早上/.test(ap || "") && h === 12) h = 0;
    return h * 60 + m;
  };
  const cache = new Map();
  /** 文字 → 7 天（週日在前）的時段 [[開, 關], …]，關店時間過午夜就大於 1440；看不懂回 null，沒提到的那天是 null。 */
  function parse(text) {
    text = String(text || "");
    if (cache.has(text)) return cache.get(text);
    const week = Array(7).fill(null);
    const named = new Set();
    let cur = [0, 1, 2, 3, 4, 5, 6], any = false, fresh = true;
    const re = new RegExp("(" + DAYS_RE + ")|(每天|每日)|(24\\s*小時)|(" + TIME_RE + ")|(" + CLOSED_RE + ")", "g");
    let m;
    while ((m = re.exec(text))) {
      if (m[1] || m[2]) {
        cur = m[1] ? daysIn(m[1]) : [0, 1, 2, 3, 4, 5, 6];
        if (m[1]) cur.forEach(d => named.add(d));
        fresh = true;
        continue;
      }
      any = true;
      if (m[11]) {
        cur.forEach(d => { week[d] = []; });
        cur = [0, 1, 2, 3, 4, 5, 6].filter(d => !named.has(d));   // 「週二公休，11:00-20:00」：後面的時間算其他天
        fresh = true;
        continue;
      }
      let a = 0, b = 1440;
      if (m[4]) {
        a = mins(m[5], m[6], m[7]);
        b = mins(m[8], m[9], m[10]);
        if (a == null || b == null) continue;
        if (b <= a && m[5] && !m[8] && b + 720 > a && b < 720) b += 720;   // 「下午 5:00 到 9:00」
        if (b <= a) b += 1440;
      }
      cur.forEach(d => { if (fresh || !week[d]) week[d] = []; week[d].push([a, b]); });
      fresh = false;
    }
    const r = any ? week.map(x => x && x.sort((p, q) => p[0] - q[0])) : null;
    if (cache.size > 2000) cache.clear();
    cache.set(text, r);
    return r;
  }
  const hm = n => String(Math.floor(n / 60) % 24).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
  const slots = a => !a ? "" : !a.length ? "休" : a.map(x => x[1] - x[0] === 1440 ? "24 小時" : hm(x[0]) + "-" + hm(x[1])).join(",");
  /** 存檔用的整齊寫法：相同的連續幾天併成一段。 */
  function format(week) {
    const out = [];
    WEEK.forEach(d => {
      const s = slots(week[d]);
      const last = out[out.length - 1];
      if (last && last.s === s) last.b = d; else out.push({ a: d, b: d, s });
    });
    return out.filter(x => x.s).map(x => (x.a === x.b ? "週" + DAY[x.a] : "週" + DAY[x.a] + "至週" + DAY[x.b]) + " " + x.s).join(";");
  }
  const normal = text => { const w = parse(text); return w ? format(w) : ""; };
  /** 現在：true 有開、false 沒開、null 不知道。 */
  function openNow(it, now) {
    const w = parse(it.hr);
    if (!w) return null;
    now = now || new Date();
    const d = now.getDay(), t = now.getHours() * 60 + now.getMinutes();
    if ((w[(d + 6) % 7] || []).some(x => t + 1440 < x[1])) return true;   // 昨天開到今天凌晨
    if (!w[d]) return null;
    return w[d].some(x => x[0] <= t && t < x[1]);
  }
  const today = it => { const w = parse(it.hr); return w ? slots(w[new Date().getDay()]).replace(/,/g, "、") : ""; };

  // ── 篩選狀態 ──
  const sel = { ty: new Set(), co: new Set(), ci: new Set(), di: new Set(), day: new Set(), part: new Set() };
  let now = false, gone = false, multi = true;
  const NONE = "沒填";
  const val = (it, k) => k === "ty" ? (it.ty && it.ty.length ? it.ty : [NONE]) : [it[k] || NONE];
  const hit = (it, k) => !sel[k].size || val(it, k).some(v => sel[k].has(v));
  const dkey = it => (it.ci || NONE) + "/" + (it.di || NONE);
  // 選了縣市就是整個縣市；再點分區，那個縣市才縮小到那幾區
  function hitPlace(it) {
    if (!sel.ci.size) return true;
    const c = it.ci || NONE;
    if (!sel.ci.has(c)) return false;
    const narrowed = [...sel.di].some(d => d.startsWith(c + "/"));
    return !narrowed || sel.di.has(dkey(it));
  }
  function hitTime(it, skip) {
    if (now && skip !== "now" && openNow(it) !== true) return false;
    const days = skip === "day" ? new Set() : sel.day, parts = skip === "part" ? new Set() : sel.part;
    if (!days.size && !parts.size) return true;
    const w = parse(it.hr);
    if (days.has(NONE) && !w) return true;
    if (!w) return false;
    const ds = [...days].filter(d => d !== NONE);
    if (days.size && !ds.length) return false;
    return (ds.length ? ds : [0, 1, 2, 3, 4, 5, 6]).some(d => (w[d] || []).some(x =>
      !parts.size || PARTS.some(p => parts.has(p[0]) &&
        (Math.min(x[1], p[2]) - Math.max(x[0], p[1]) >= 30 || Math.min(x[1], p[2] - 1440) - Math.max(x[0], p[1] - 1440) >= 30))));
  }
  const TEST = { ty: it => hit(it, "ty"), co: it => hit(it, "co"), ci: hitPlace, time: hitTime, gone: it => gone || it.shut !== "永久歇業" };
  function match(it, skip) { return Object.keys(TEST).every(k => k === skip || TEST[k](it)); }
  const count = () => sel.ty.size + sel.co.size + sel.ci.size + sel.di.size + sel.day.size + sel.part.size + (now ? 1 : 0);
  function clear() { Object.values(sel).forEach(s => s.clear()); now = false; }

  // ── 畫面 ──
  let box, sum, body, picked, onChange = () => {};
  function tally(items, key, skip) {
    const m = new Map();
    items.filter(it => match(it, skip)).forEach(it => [].concat(key(it)).forEach(v => m.set(v, (m.get(v) || 0) + 1)));
    return m;
  }
  const order = (m, ref, keep) => [...new Set([...m.keys(), ...keep])].sort((a, b) =>
    (a === NONE) - (b === NONE) || (ref ? (ref.indexOf(a) + 1 || 99) - (ref.indexOf(b) + 1 || 99) : 0) || (m.get(b) || 0) - (m.get(a) || 0) || a.localeCompare(b, "zh-TW"));
  const chip = (k, v, label, n, on) =>
    `<label class="key wf-key"><input type="checkbox" data-k="${k}" value="${esc(v)}"${on ? " checked" : ""}><span>${esc(label)}${n == null ? "" : `<small>${n}</small>`}</span></label>`;
  const group = (title, chips, note) =>
    `<fieldset class="wf-group"><legend>${esc(title)}</legend><div class="keys">${chips}</div>${note ? `<p class="result-note">${esc(note)}</p>` : ""}</fieldset>`;
  function draw(items) {
    if (!body) return;
    const n = count();
    box.hidden = !items.length;
    sum.textContent = n ? "篩選（已選 " + n + " 個）" : "篩選";
    // 已選的放在外面，收起來也看得到、點一下就拿掉
    const tags = [];
    ["ty", "co", "ci"].forEach(k => sel[k].forEach(v => tags.push([k, v, v])));
    sel.di.forEach(v => tags.push(["di", v, v.replace("/", "")]));
    if (now) tags.push(["now", "1", "現在有開"]);
    sel.day.forEach(v => tags.push(["day", v, v === NONE ? "沒填時間" : "週" + DAY[v]]));
    sel.part.forEach(v => tags.push(["part", v, v]));
    picked.hidden = !tags.length;
    picked.innerHTML = tags.map(t => `<button type="button" class="linkchip" data-k="${t[0]}" data-v="${esc(t[1])}" aria-label="拿掉「${esc(t[2])}」">${esc(t[2])} ✕</button>`).join("") +
      (tags.length ? `<button type="button" class="linkchip" data-clear>全部清除</button>` : "");
    if (!box.open) return;
    const f = document.activeElement && body.contains(document.activeElement) ? document.activeElement : null;
    const keep = f && [f.dataset.k || f.name, f.value];
    const ty = tally(items, it => val(it, "ty"), "ty"), co = tally(items, it => val(it, "co"), "co"), ci = tally(items, it => val(it, "ci"), "ci");
    const di = new Map();
    items.filter(it => match(it, "ci") && sel.ci.has(it.ci || NONE)).forEach(it => di.set(dkey(it), (di.get(dkey(it)) || 0) + 1));
    const base = items.filter(it => match(it, "time"));
    const known = base.filter(it => parse(it.hr)).length;
    const closed = items.filter(it => it.shut === "永久歇業").length;
    body.innerHTML =
      `<div class="keys wf-mode" role="radiogroup" aria-label="選法">` +
      [["1", "可多選", multi], ["", "一次選一個", !multi]].map(x => `<label class="key wf-key"><input type="radio" name="wf-multi" value="${x[0]}"${x[2] ? " checked" : ""}><span>${x[1]}</span></label>`).join("") + `</div>` +
      group("類型", order(ty, TYPES, sel.ty).map(v => chip("ty", v, v, ty.get(v) || 0, sel.ty.has(v))).join("")) +
      group("國家", order(co, null, sel.co).map(v => chip("co", v, v, co.get(v) || 0, sel.co.has(v))).join("")) +
      group("縣市", order(ci, CITIES, sel.ci).map(v => chip("ci", v, v, ci.get(v) || 0, sel.ci.has(v))).join(""), sel.ci.size ? "" : "點縣市會再出現分區。") +
      order(new Map([...sel.ci].map(c => [c, 1])), CITIES, []).map(c => {
        const all = [...new Set([...di.keys(), ...sel.di])].filter(d => d.startsWith(c + "/"));
        const keys = all.filter(d => d !== c + "/" + NONE || all.length > 1)
          .sort((a, b) => (di.get(b) || 0) - (di.get(a) || 0) || a.localeCompare(b, "zh-TW"));
        return c === NONE || !keys.length ? "" : group(c + "的分區", keys.map(d => chip("di", d, d.slice(c.length + 1), di.get(d) || 0, sel.di.has(d))).join(""));
      }).join("") +
      group("營業時間",
        chip("now", "1", "現在有開", base.filter(it => openNow(it) === true).length, now) +
        PARTS.map(p => chip("part", p[0], p[0], null, sel.part.has(p[0]))).join("") +
        WEEK.map(d => chip("day", String(d), "週" + DAY[d], null, sel.day.has(String(d)))).join("") +
        chip("day", NONE, "沒填時間", base.length - known, sel.day.has(NONE)),
        known < base.length ? "有填時間的 " + known + " 家，其餘選了時間就不會出現。按 ✎ 可以補。" : "") +
      (closed ? `<div class="keys">${chip("gone", "1", "連永久歇業的也列出", closed, gone)}</div>` : "") +
      `<button type="button" class="linkchip wf-done">看 ${items.filter(it => match(it)).length} 筆結果</button>`;
    if (keep) {
      const el = [...body.querySelectorAll("input")].find(x => (x.dataset.k || x.name) === keep[0] && x.value === keep[1]);
      if (el) el.focus({ preventScroll: true });
    }
  }
  function set(k, v, on) {
    if (k === "now") now = on;
    else if (k === "gone") gone = on;
    else {
      if (on && !multi) {   // 單選：同一組只留這一個（分區只清同縣市的）
        if (k === "di") [...sel.di].filter(d => d.split("/")[0] === v.split("/")[0]).forEach(d => sel.di.delete(d));
        else sel[k].clear();
      }
      if (on) sel[k].add(v); else sel[k].delete(v);
      if (k === "ci") [...sel.di].filter(d => !sel.ci.has(d.split("/")[0])).forEach(d => sel.di.delete(d));   // 縣市拿掉，分區跟著拿掉
    }
  }
  function mount(root, cb) {
    box = root.querySelector("details"); sum = root.querySelector("summary"); body = root.querySelector(".wf-body"); picked = root.querySelector(".wf-picked");
    onChange = cb;
    box.addEventListener("toggle", () => onChange(false));
    body.addEventListener("change", e => {
      if (e.target.name === "wf-multi") {
        multi = !!e.target.value;
        if (!multi) ["ty", "co", "ci", "day", "part"].forEach(k => [...sel[k]].slice(1).forEach(v => set(k, v, false)));
        if (!multi) { const seen = new Set(); [...sel.di].forEach(d => { const c = d.split("/")[0]; if (seen.has(c)) sel.di.delete(d); seen.add(c); }); }
      } else set(e.target.dataset.k, e.target.value, e.target.checked);
      onChange(true);
    });
    body.addEventListener("click", e => {
      if (!e.target.closest(".wf-done")) return;
      box.open = false;
      root.scrollIntoView({ block: "start" });
    });
    picked.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b) return;
      if ("clear" in b.dataset) clear(); else set(b.dataset.k, b.dataset.v, false);
      onChange(true);
    });
  }
  const place = it => (it.ci || "") + (it.di || "");
  const rank = (ref, v) => ref.indexOf(v) + 1 || 99;
  /** 分組標題與排序：by = "place"（縣市分區）或 "type"（第一個類型）。 */
  const groupOf = (it, by) => by === "type" ? (it.ty && it.ty[0]) || "還沒分類" : place(it) || "沒填地區";
  function sort(items, by) {
    return [...items].sort((a, b) => by === "type"
      ? rank(TYPES, (a.ty || [])[0]) - rank(TYPES, (b.ty || [])[0])
      : rank(CITIES, a.ci) - rank(CITIES, b.ci) || (a.di || "").localeCompare(b.di || "", "zh-TW"));
  }
  window.jdxsFilter = { TYPES, CITIES, parse, format, normal, openNow, today, match, count, clear, mount, draw, sort, groupOf, place };
})();

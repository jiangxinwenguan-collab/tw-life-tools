// 記帳、行事曆逐筆合併的測試：node tools/test_ledger_merge.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const m = { exports: {} };
new Function("module", "window", readFileSync(new URL("../site/js/ledger-merge.js", import.meta.url), "utf-8"))(m, undefined);
const { MONEY, TODOS, flat, unflat, merge, same } = m.exports;

const E = (id, amount, note = "") => ({ id, date: "2026-12-17", amount, cat: "food", note, type: "exp" });
const money = (entries, budget = null) => JSON.stringify({ entries, budget });
const T = (id, o = {}) => ({ id, date: "20261217", text: "事" + id, repeat: "none", done: false, subs: [], ...o });
const todos = (list, checks = {}, filters = []) => JSON.stringify({ todos: list, filters, checks });
const M = (b, l, r) => merge(b && flat(MONEY, b), l && flat(MONEY, l), r && flat(MONEY, r));
const ids = o => Object.keys(o).filter(k => k.startsWith("e:")).map(k => k.slice(2)).sort().join();

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok " + name); };

t("第一次登入：手機和雲端的都留", () => assert.equal(ids(M(null, money([E("1", 10)]), money([E("2", 20)]))), "1,2"));
t("兩台各記一筆都留", () => assert.equal(ids(M(money([E("1", 1)]), money([E("2", 2), E("1", 1)]), money([E("3", 3), E("1", 1)]))), "1,2,3"));
t("這台刪掉，雲端跟著刪", () => assert.equal(ids(M(money([E("1", 1), E("2", 2)]), money([E("1", 1)]), money([E("1", 1), E("2", 2)]))), "1"));
t("別台刪掉，這台跟著刪", () => assert.equal(ids(M(money([E("1", 1), E("2", 2)]), money([E("1", 1), E("2", 2)]), money([E("2", 2)]))), "2"));
t("這台全部刪光", () => assert.equal(ids(M(money([E("1", 1)]), money([]), money([E("1", 1)]))), ""));
t("瀏覽資料被清掉：整包救回，不當成刪光", () => assert.equal(ids(M(money([E("1", 1)]), null, money([E("1", 1)]))), "1"));
t("資料壞掉也當成不見", () => assert.equal(flat(MONEY, "{壞"), null));
t("一台刪、一台改：留改過的", () => assert.equal(M(money([E("1", 1)]), money([]), money([E("1", 9)]))["e:1"].amount, 9));
t("新裝置沒設預算，用雲端的", () => assert.equal(M(null, money([]), money([], 8000)).budget, 8000));
t("取消預算會同步", () => assert.equal(M(money([], 8000), money([], null), money([], 8000)).budget, undefined));
t("編號相同內容不同的不互蓋", () => assert.equal(flat(MONEY, money([E("1", 1), E("1", 2)]))["e:1#2"].amount, 2));
t("來回轉換不變", () => { const s = money([E("2", 2), E("1", 1)], 500); assert.equal(unflat(MONEY, flat(MONEY, s), null), s); });

const MT = (b, l, r) => merge(b && flat(TODOS, b), l && flat(TODOS, l), r && flat(TODOS, r));
t("同一件待辦，一台打勾、一台寫備註，都留", () => {
  const x = MT(todos([T("1")]), todos([T("1", { done: true })]), todos([T("1", { note: "帶傘" })]))["t:1"];
  assert.equal(x.done, true); assert.equal(x.note, "帶傘");
});
t("刪掉欄位不會復活、同欄都改用這台", () => {
  const x = MT(todos([T("1", { color: "a" })]), todos([T("1", { color: "b" })]), todos([T("1", { color: "c", note: "n" })]))["t:1"];
  assert.equal(x.color, "b"); assert.equal(x.note, "n");
});
t("重複待辦的打勾逐日合併、取消打勾同步", () => {
  const r = [T("1", { repeat: "daily" })];
  const x = MT(todos(r, { "1:20261215": 1 }), todos(r, { "1:20261216": 1 }), todos(r, { "1:20261215": 1, "1:20261217": 1 }));
  assert.deepEqual(Object.keys(x).filter(k => k[0] === "c").sort(), ["c:1:20261216", "c:1:20261217"]);
});
t("待辦刪了，打勾紀錄一起清", () => {
  const r = [T("1", { repeat: "daily" })];
  assert.ok(same(MT(todos(r), todos([]), todos(r)), {}));
  assert.ok(same(MT(todos(r), todos([]), todos(r, { "1:20261217": 1 })), {}));
});
t("只屬於這台的欄位留著、不上傳", () => {
  const raw = JSON.stringify({ todos: [T("1")], filters: ["a"], checks: {}, notify: true, lastBackup: 5 });
  assert.equal(JSON.parse(unflat(TODOS, flat(TODOS, raw), raw)).notify, true);
  assert.equal("notify" in JSON.parse(unflat(TODOS, flat(TODOS, raw), null)), false);
});

t("亂數模擬：三台隨機增刪改，最後都一樣而且沒掉帳", () => {
  let seed = 7; const rnd = k => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
  for (let round = 0; round < 200; round++) {
    let cloud = null, id = 0; const gone = new Set(), all = new Set();
    const dev = [0, 1, 2].map(() => ({ local: money([]), base: null }));
    const sync = d => {
      const L = flat(MONEY, d.local), out = merge(d.base, L, flat(MONEY, cloud));
      cloud = unflat(MONEY, out, null); d.local = unflat(MONEY, out, d.local); d.base = out;
    };
    for (let i = 0; i < 40; i++) {
      const d = dev[rnd(3)], s = JSON.parse(d.local), op = rnd(4);
      if (op <= 1) { const k = String(++id); s.entries.unshift(E(k, rnd(900) + 1)); all.add(k); }
      else if (op === 2 && s.entries.length) gone.add(s.entries.splice(rnd(s.entries.length), 1)[0].id);
      d.local = JSON.stringify(s);
      if (rnd(3) === 0) sync(d);
    }
    dev.forEach(sync); dev.forEach(sync);
    const want = [...all].filter(k => !gone.has(k)).sort().join();
    dev.forEach(d => assert.equal(ids(flat(MONEY, d.local)), want));
  }
});
console.log(n + " 項全過");

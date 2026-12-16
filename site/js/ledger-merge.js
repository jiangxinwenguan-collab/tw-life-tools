/* 記帳、行事曆的逐筆合併（account.js 用；純函式，測試在 tools/test_ledger_merge.mjs）。
   三方合併：base＝上次同步完的樣子、local＝這台、remote＝雲端。
   - 只有一邊改 → 用改過的那邊（刪掉也算改）。
   - 一邊刪、一邊改 → 留下改過的，寧可多一筆也不掉資料。
   - 兩邊都改同一筆 → 逐欄合併；同一欄都改用這台的。 */
(function (root) {
  "use strict";
  var MONEY = "jdxs_money_v1", TODOS = "jdxs_todos_v1";
  var isObj = function (x) { return !!x && typeof x === "object" && !Array.isArray(x); };

  function parse(raw) { try { var d = JSON.parse(raw); return isObj(d) ? d : null; } catch (e) { return null; } }

  // 資料包 → { 鍵: 值 }；讀不懂回 null（跟「空的」不同：null 代表資料不見了，不是被刪光）
  function flat(key, raw) {
    var d = raw == null ? null : parse(raw);
    if (!d) return null;
    var out = {};
    var add = function (prefix, list) {
      (Array.isArray(list) ? list : []).forEach(function (x) {
        if (!isObj(x)) return;
        // 沒編號的舊資料用內容當編號；編號撞到就加尾碼，不互蓋
        var k = prefix + (x.id != null ? x.id : "?" + JSON.stringify(x)), n = 2, kk = k;
        while (kk in out) kk = k + "#" + n++;
        out[kk] = x;
      });
    };
    if (key === MONEY) {
      if (!Array.isArray(d.entries)) return null;
      add("e:", d.entries);
      if (typeof d.budget === "number") out["budget"] = d.budget;
    } else if (key === TODOS) {
      if (!Array.isArray(d.todos)) return null;
      add("t:", d.todos);
      (Array.isArray(d.filters) ? d.filters : []).forEach(function (f) { if (typeof f === "string") out["f:" + f] = 1; });
      if (isObj(d.checks)) Object.keys(d.checks).forEach(function (c) { out["c:" + c] = 1; });
    }
    return out;
  }

  // { 鍵: 值 } → 資料包；keep＝這台原本的資料包，只屬於這台的欄位（通知開關、上次匯出時間）留著
  function unflat(key, m, keep) {
    var d = {}, old = parse(keep) || {};
    Object.keys(old).forEach(function (k) { d[k] = old[k]; });
    var pick = function (p) { return Object.keys(m).filter(function (k) { return k.indexOf(p) === 0; }); };
    if (key === MONEY) {
      d.entries = pick("e:").map(function (k) { return m[k]; });
      d.budget = typeof m.budget === "number" ? m.budget : null;
    } else {
      d.todos = pick("t:").map(function (k) { return m[k]; });
      d.filters = pick("f:").map(function (k) { return k.slice(2); });
      d.checks = {};
      pick("c:").forEach(function (k) { d.checks[k.slice(2)] = 1; });
    }
    return JSON.stringify(d);
  }

  // 比內容，不管欄位順序
  function canon(x) {
    if (Array.isArray(x)) return "[" + x.map(canon).join(",") + "]";
    if (isObj(x)) return "{" + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(x[k]); }).join(",") + "}";
    return JSON.stringify(x) || "null";
  }
  function eq(a, b) { return a === b || (a !== undefined && b !== undefined && canon(a) === canon(b)); }

  function merge(base, local, remote) {
    var b = base || {}, l = local || {}, r = remote || {}, out = {};
    if (!local) b = {};   // 這台的資料整包不見（清過瀏覽資料）：當成新裝置，不是刪光
    var seen = {};
    Object.keys(l).concat(Object.keys(r)).forEach(function (k) {
      if (seen[k]) return;
      seen[k] = 1;
      var v = one(b[k], l[k], r[k]);
      if (v !== undefined) out[k] = v;
    });
    // 待辦刪了，它的打勾紀錄一起清
    Object.keys(out).forEach(function (k) {
      if (k.indexOf("c:") !== 0) return;
      if (!(("t:" + k.slice(2, k.lastIndexOf(":"))) in out)) delete out[k];
    });
    return out;
  }
  function one(b, l, r) {
    if (eq(l, r)) return l;
    if (eq(l, b)) return r;
    if (eq(r, b)) return l;
    if (l === undefined) return r;
    if (r === undefined) return l;
    if (!isObj(l) || !isObj(r)) return l;
    var bb = isObj(b) ? b : {}, out = {};
    Object.keys(l).concat(Object.keys(r)).forEach(function (k) {
      if (k in out) return;
      var v = eq(l[k], bb[k]) && k in bb ? r[k] : l[k] === undefined && !(k in bb) ? r[k] : l[k];
      if (v !== undefined) out[k] = v;
    });
    return out;
  }
  function same(a, b) { return canon(a || {}) === canon(b || {}); }

  var api = { MONEY: MONEY, TODOS: TODOS, flat: flat, unflat: unflat, merge: merge, same: same };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JDXS_MERGE = api;
})(typeof window !== "undefined" ? window : globalThis);

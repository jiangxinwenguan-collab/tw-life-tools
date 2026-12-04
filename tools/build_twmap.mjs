// 活動頁「選地區」用的 Q 版台灣地圖：把官方縣市界線投影、簡化成小檔 SVG path → site/data/twmap.js
//
// 資料來源：內政部國土測繪中心「直轄市、縣市界線(TWD97經緯度)」
//   資料集頁 https://data.gov.tw/dataset/7442（政府資料開放授權條款第1版）
//   SHP 下載（data.gov.tw 資料集頁列的官方連結，TGOS 內政部地理資訊圖資雲服務平台）：
//   https://www.tgos.tw/tgos/VirtualDir/Product/1cd4f4c9-6b01-4cf9-bf6c-23a73aa17d24/直轄市、縣(市)界線1140318.zip
//   原始大檔不進版本控制：下載解壓到任意暫存資料夾，把 .shp 路徑當參數傳進來。
//
// 用法：node tools/build_twmap.mjs <COUNTY_MOI_xxxxxxx.shp 的路徑>
//   （同資料夾要有同名 .dbf；不需安裝任何套件）
//
// 做法（2026-12-04）：
//   1. 讀 SHP 多邊形與 DBF 縣市名（臺→台）。
//   2. 等距圓柱投影（經度乘 cos 23.7°），台灣本島約 236×440 單位。
//   3. 丟掉太小的島（本島縣市面積 < 3 單位²，約 2 平方公里）與遠離本島的離島
//     （高雄市的東沙、太平島，基隆市彭佳嶼，宜蘭縣釣魚台等，依經緯度框過濾）。
//   4. 拓撲一致的 Douglas-Peucker 簡化：先找出縣市共用邊界的交點，把每圈拆成「弧」，
//     同一段共用邊界只簡化一次、兩邊縣市共用結果，簡化後不會出現縫隙或重疊。
//   5. 澎湖、金門、連江放到地圖左側的泡泡框（各自放大，不是實際位置）。
//   6. 每縣市標籤點：最大一塊內部離邊界最遠的點；太小的縣市（台北、新竹市、嘉義市、基隆）
//     標籤拉到海上並畫引線，標籤本身也可點。
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const shpPath = process.argv[2];
if (!shpPath) throw new Error("用法：node tools/build_twmap.mjs <.shp 路徑>");
const dbfPath = shpPath.replace(/\.shp$/i, ".dbf");

// ── 讀 DBF ──
function readDbf(buf) {
  const n = buf.readUInt32LE(4), hlen = buf.readUInt16LE(8), rlen = buf.readUInt16LE(10);
  const fields = [];
  for (let o = 32; buf[o] !== 0x0d; o += 32) {
    fields.push({ name: buf.toString("latin1", o, o + 11).replace(/\0.*$/, ""), len: buf[o + 16] });
  }
  const rows = [];
  for (let i = 0; i < n; i++) {
    let o = hlen + i * rlen + 1;
    const row = {};
    for (const f of fields) { row[f.name] = buf.toString("utf8", o, o + f.len).trim(); o += f.len; }
    rows.push(row);
  }
  return rows;
}
// ── 讀 SHP（只處理 Polygon，type 5）──
function readShp(buf) {
  const out = [];
  let o = 100;
  while (o < buf.length) {
    const clen = buf.readInt32BE(o + 4) * 2;
    const c = o + 8;
    const type = buf.readInt32LE(c);
    if (type === 5) {
      const np = buf.readInt32LE(c + 36), nPts = buf.readInt32LE(c + 40);
      const parts = [];
      for (let i = 0; i < np; i++) parts.push(buf.readInt32LE(c + 44 + i * 4));
      const p0 = c + 44 + np * 4;
      const rings = [];
      for (let i = 0; i < np; i++) {
        const a = parts[i], b = i + 1 < np ? parts[i + 1] : nPts;
        const ring = [];
        for (let j = a; j < b; j++) ring.push([buf.readDoubleLE(p0 + j * 16), buf.readDoubleLE(p0 + j * 16 + 8)]);
        rings.push(ring);
      }
      out.push(rings);
    } else out.push([]);
    o = c + clen;
  }
  return out;
}

const rows = readDbf(readFileSync(dbfPath));
const shapes = readShp(readFileSync(shpPath));
if (rows.length !== shapes.length || rows.length < 22) throw new Error("SHP/DBF 筆數不對：" + rows.length + "/" + shapes.length);

// ── 投影 ──
const K = 128, LAT0 = 23.7, COS = Math.cos(LAT0 * Math.PI / 180);
const LON_MIN = 119.95, LAT_MAX = 25.32 + 26 / 128;   // 上方留 26 單位給北部標籤
const proj = ([lon, lat]) => [(lon - LON_MIN) * COS * K, (LAT_MAX - lat) * K];
const area = r => { let s = 0; for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const OUTLYING = ["澎湖縣", "金門縣", "連江縣"];

// ── 收集每縣市要用的圈（含洞）──
const counties = [];
rows.forEach((row, i) => {
  const name = row.COUNTYNAME.replace(/臺/g, "台");
  const out = OUTLYING.includes(name);
  const rings = [];
  for (const raw of shapes[i]) {
    // 去掉首尾重複點
    const r = raw.slice(0, raw.length - 1);
    if (r.length < 3) continue;
    const lon = r.reduce((s, p) => s + p[0], 0) / r.length, lat = r.reduce((s, p) => s + p[1], 0) / r.length;
    if (!out && (lon < 119.9 || lon > 122.1 || lat < 21.8 || lat > 25.4)) continue;   // 東沙、太平島、彭佳嶼、釣魚台等
    if (name === "金門縣" && lon > 118.7) continue;   // 烏坵離金門本島太遠，放進泡泡會把金門縮到看不見
    const pr = r.map(proj);
    const a = area(pr);
    const minA = out ? 0.06 : 3;   // 離島之後會放大，門檻用投影前尺度另算
    if (Math.abs(a) < minA) continue;
    rings.push({ raw: r, pts: pr, keys: r.map(p => p[0].toFixed(6) + "," + p[1].toFixed(6)), hole: a < 0 /* SHP 外圈順時針；y 軸翻轉後外圈面積為正 */ });
  }
  counties.push({ name, out, rings });
});

// ── 拓撲：每個點被哪些圈共用 ──
const owners = new Map();
let rid = 0;
for (const c of counties) for (const r of c.rings) {
  r.id = rid++;
  for (const k of r.keys) { let s = owners.get(k); if (!s) owners.set(k, s = new Set()); s.add(r.id); }
}
const sig = k => [...owners.get(k)].sort((a, b) => a - b).join("|");

// ── Douglas-Peucker（端點固定）──
function dp(pts, tol) {
  const n = pts.length;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const d = L === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// 弧快取：同一段（不論方向）只簡化一次
const arcCache = new Map();
function simplifyArc(keys, pts, tol) {
  const fwd = keys[0] + ">" + keys[keys.length - 1] + ">" + keys[1];
  const rev = keys[keys.length - 1] + ">" + keys[0] + ">" + keys[keys.length - 2];
  if (arcCache.has(fwd)) return arcCache.get(fwd);
  if (arcCache.has(rev)) return arcCache.get(rev).slice().reverse();
  const res = dp(pts, tol);
  arcCache.set(fwd, res);
  return res;
}

function simplifyRing(r, tol) {
  const n = r.keys.length;
  const sigs = r.keys.map(sig);
  const junction = [];
  for (let i = 0; i < n; i++) {
    const p = sigs[(i - 1 + n) % n], s = sigs[i], q = sigs[(i + 1) % n];
    if (s !== p || s !== q) junction.push(i);
  }
  if (!junction.length) {
    // 整圈沒有交點（島，或被另一縣市完整包住）：從字典序最小的點開始、方向統一，再從最遠點切兩段
    let st = 0;
    for (let i = 1; i < n; i++) if (r.keys[i] < r.keys[st]) st = i;
    let order = Array.from({ length: n }, (_, j) => (st + j) % n);
    const flip = r.keys[(st + 1) % n] > r.keys[(st - 1 + n) % n];
    if (flip) order = [st, ...Array.from({ length: n - 1 }, (_, j) => (st - 1 - j + n) % n)];
    const pts = order.map(i => r.pts[i]), keys = order.map(i => r.keys[i]);
    let far = 1, fd = -1;
    for (let i = 1; i < n; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
    const a = simplifyArc(keys.slice(0, far + 1), pts.slice(0, far + 1), tol);
    const b = simplifyArc([...keys.slice(far), keys[0]], [...pts.slice(far), pts[0]], tol);
    let res = [...a, ...b.slice(1, -1)];
    if (flip) res = [res[0], ...res.slice(1).reverse()];
    return res;
  }
  const res = [];
  for (let j = 0; j < junction.length; j++) {
    const a = junction[j], b = junction[(j + 1) % junction.length];
    const idx = [];
    for (let i = a; ; i = (i + 1) % n) { idx.push(i); if (i === b && idx.length > 1) break; if (idx.length > n + 1) break; }
    const arc = simplifyArc(idx.map(i => r.keys[i]), idx.map(i => r.pts[i]), tol);
    res.push(...arc.slice(0, -1));
  }
  return res;
}

// ── 版面 ──
const TOL = 0.75;          // 本島簡化容差（單位，約 0.75 × 0.87 公里）
const MAP_X = 100;          // 本島往右挪，左邊留給離島泡泡
const W = 376, H = 470;
// 離島泡泡框：x, y, w, h（單位），放大倍率自動算
const BUBBLES = {
  連江縣: { x: 4, y: 20, w: 116, h: 90 },
  金門縣: { x: 4, y: 122, w: 116, h: 66 },
  澎湖縣: { x: 4, y: 198, w: 88, h: 110 },
};

const r1 = v => Math.round(v * 10) / 10;
function pathOf(rings) {
  let d = "";
  for (const ring of rings) {
    let px = r1(ring[0][0]), py = r1(ring[0][1]);
    d += "M" + px + " " + py;
    let seg = "";
    for (let i = 1; i < ring.length; i++) {
      const x = r1(ring[i][0]), y = r1(ring[i][1]);
      const dx = r1(x - px), dy = r1(y - py);
      if (dx === 0 && dy === 0) continue;
      seg += (dx < 0 ? "" : seg ? " " : "") + dx + (dy < 0 ? "" : " ") + dy;
      px = x; py = y;
    }
    d += "l" + seg + "z";
  }
  return d;
}
function pointInRing(x, y, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToRing(x, y, r) {
  let m = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, ay] = r[j], [bx, by] = r[i];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
    m = Math.min(m, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return m;
}
// 最大一塊裡、離所有邊界最遠的點（粗格點搜尋即可）
function labelPoint(outer, holes) {
  const xs = outer.map(p => p[0]), ys = outer.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best = [(x0 + x1) / 2, (y0 + y1) / 2], bd = -1;
  const step = Math.max(0.5, Math.min(x1 - x0, y1 - y0) / 40);
  for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) {
    if (!pointInRing(x, y, outer) || holes.some(h => pointInRing(x, y, h))) continue;
    const d = Math.min(distToRing(x, y, outer), ...holes.map(h => distToRing(x, y, h)));
    if (d > bd) { bd = d; best = [x, y]; }
  }
  return best;
}

// 標籤太擠的縣市：標籤拉到海上（相對位置，單位），畫引線
const CALLOUT = {
  基隆市: [24, -25],
  台北市: [-39, -34],
  新竹市: [-34, -6],
  嘉義市: [-46, -2],
};
// 地圖標籤用簡稱；同名的市／縣保留全名才分得出來
const FULL = { 新竹市: 1, 新竹縣: 1, 嘉義市: 1, 嘉義縣: 1 };
const SHORT = n => n === "連江縣" ? "連江（馬祖）" : FULL[n] ? n : n.replace(/[市縣]$/, "");

const out = [];
for (const c of counties) {
  let rings = c.rings.map(r => ({ r, s: simplifyRing(r, c.out ? 0.06 : TOL) }));
  rings = rings.filter(x => x.s.length >= 3);
  if (!rings.length) throw new Error(c.name + " 簡化後沒有形狀");
  let tf;
  if (c.out) {
    const b = BUBBLES[c.name];
    // 只留面積 ≥ 最大島 2% 的島（金門的東碇、大膽這類小點不留），框的大小也照留下來的算
    const maxA = Math.max(...rings.map(x => Math.abs(area(x.s))));
    rings = rings.filter(x => Math.abs(area(x.s)) >= maxA * 0.02);
    const all = rings.flatMap(x => x.s);
    const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const pad = 12, top = 18;   // 上方留給縣市名
    const s = Math.min((b.w - pad * 2) / (x1 - x0), (b.h - pad - top) / (y1 - y0));
    const ox = b.x + (b.w - (x1 - x0) * s) / 2, oy = b.y + top + (b.h - top - pad - (y1 - y0) * s) / 2;
    tf = p => [ox + (p[0] - x0) * s, oy + (p[1] - y0) * s];
    // 放大後再簡化一次，去掉放大後仍小於 1 單位的細節與小於 1.5 單位² 的小島
    rings = rings.map(x => ({ ...x, s: dp(x.s.map(tf).concat([x.s.map(tf)[0]]), 0.5).slice(0, -1) }))
      .filter(x => x.s.length >= 3 && Math.abs(area(x.s)) >= 1.5);
  } else {
    tf = p => [p[0] + MAP_X, p[1]];
    rings = rings.map(x => ({ ...x, s: x.s.map(tf) }));
  }
  const outers = rings.filter(x => !x.r.hole), holes = rings.filter(x => x.r.hole);
  const big = outers.reduce((m, x) => Math.abs(area(x.s)) > Math.abs(area(m.s)) ? x : m, outers[0]);
  const myHoles = holes.map(h => h.s).filter(h => pointInRing(h[0][0], h[0][1], big.s));
  let [lx, ly] = labelPoint(big.s, myHoles);
  const rec = { name: c.name, d: pathOf(rings.map(x => x.s)) };
  if (c.out) {
    const b = BUBBLES[c.name];
    rec.bubble = [b.x, b.y, b.w, b.h];
    rec.label = [b.x + 10, b.y + 14];   // 泡泡左上角寫名稱
    rec.anchor = "start";
  } else if (CALLOUT[c.name]) {
    const [dx, dy] = CALLOUT[c.name];
    rec.dot = [r1(lx), r1(ly)];
    rec.label = [r1(lx + dx), r1(ly + dy)];
  } else rec.label = [r1(lx), r1(ly)];
  rec.short = SHORT(c.name);
  out.push(rec);
}

// 由北到南排（鍵盤 Tab 順序比較直覺）；離島放最後
out.sort((a, b) => (!!a.bubble - !!b.bubble) || (a.label[1] - b.label[1]));
const json = JSON.stringify({ viewBox: `0 0 ${W} ${H}`, counties: out });
const header = "/* 自動產生：node tools/build_twmap.mjs（內政部國土測繪中心「直轄市、縣市界線(TWD97經緯度)」，政府資料開放授權條款第1版；投影並大幅簡化） */\n";
const file = header + "window.DATA_TWMAP = " + json + ";\n";
writeFileSync(join(ROOT, "site", "data", "twmap.js"), file);
const pts = out.reduce((s, c) => s + (c.d.match(/[Ml]/g) || []).length, 0);
console.log(`縣市 ${out.length}，大小 ${Buffer.byteLength(file)} bytes`);
console.log(out.map(c => c.name).join(" "));

// 親子出遊地點：整合政府開放資料（公園遊戲場、親子館、親子景點與旅宿、圖書館、親子友善廁所）→ site/data/outing.js、data/outing.json
// 來源與授權見 data/來源.md 第 12 節；每個來源失敗只略過，總筆數太少就不覆蓋舊檔
// 用法：node tools/build_outing.mjs
import { writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const MAX_BYTES = 800 * 1024;   // GitHub Pages 會 gzip，實際傳輸約 1/4

// ---------- 共用工具 ----------
async function getBuf(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return Buffer.from(await r.arrayBuffer());
}
// UTF-8 優先，不合法就當 Big5
function decode(buf) {
  let s;
  try { s = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
  catch { s = new TextDecoder("big5").decode(buf); }
  return s.replace(/^﻿+/, "");
}
const getText = async url => decode(await getBuf(url));
const getJson = async url => JSON.parse(await getText(url));

// 簡單 CSV 解析（引號、雙引號跳脫、欄內換行）→ 物件陣列
function parseCsv(text) {
  const rows = [];
  let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(f); f = "";
      if (row.some(x => x !== "")) rows.push(row);
      row = [];
    } else f += c;
  }
  if (f !== "" || row.length) { row.push(f); if (row.some(x => x !== "")) rows.push(row); }
  const head = rows.shift().map(h => h.trim());
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

function unzipEntry(buf, name) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("不是 zip");
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    if (buf.toString("utf8", p + 46, p + 46 + nl) === name) {
      const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
      const data = buf.subarray(start, start + csize);
      return method === 8 ? inflateRawSync(data) : data;
    }
    p += 46 + nl + el + cl;
  }
  throw new Error("zip 內找不到 " + name);
}

const clean = s => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const cut = (s, n) => { s = clean(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const CITY_RE = /(台北市|臺北市|新北市|桃園市|台中市|臺中市|台南市|臺南市|高雄市|基隆市|新竹市|新竹縣|苗栗縣|彰化縣|南投縣|雲林縣|嘉義市|嘉義縣|屏東縣|宜蘭縣|花蓮縣|台東縣|臺東縣|澎湖縣|金門縣|連江縣)/;
const normCity = s => (s || "").replace(/臺/g, "台");
const cityOf = s => { const m = (s || "").match(CITY_RE); return m ? normCity(m[1]) : ""; };
const okHttp = u => (/^https?:\/\/\S+$/.test((u || "").trim()) ? u.trim() : "");
// 台灣範圍內的 WGS84 座標才收，否則 null（不自己地理編碼）
function coord(lat, lng) {
  const la = parseFloat(lat), lo = parseFloat(lng);
  if (la >= 21.5 && la <= 26.5 && lo >= 118 && lo <= 123) return [+la.toFixed(5), +lo.toFixed(5)];
  return [null, null];
}
// TWD97 TM2（中央經線 121°）→ WGS84
function twd97ToWgs84(x, y) {
  const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, k0 = 0.9999, FE = 250000, lon0 = 121 * Math.PI / 180;
  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const ep2 = e2 / (1 - e2), s = Math.sin(phi1), c = Math.cos(phi1), t = Math.tan(phi1);
  const C1 = ep2 * c * c, T1 = t * t, N1 = a / Math.sqrt(1 - e2 * s * s), R1 = a * (1 - e2) / (1 - e2 * s * s) ** 1.5;
  const D = (x - FE) / (N1 * k0);
  const lat = phi1 - (N1 * t / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720);
  const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / c;
  return [lat * 180 / Math.PI, lon * 180 / Math.PI];
}
// X/Y 欄：已是經緯度就直接用，是 TWD97 就換算，其他 null
function xyCoord(x, y) {
  const a = parseFloat(x), b = parseFloat(y);
  if (!(a > 0) || !(b > 0)) return [null, null];
  if (a < 200 && b < 90) return coord(b, a);
  if (a > 100000 && a < 400000 && b > 2400000 && b < 2800000) { const [la, lo] = twd97ToWgs84(a, b); return coord(la, lo); }
  return [null, null];
}
const place = (t, name, o) => ({
  t, name: clean(name), city: normCity(o.city || ""), addr: clean(o.addr), lat: o.lat ?? null, lng: o.lng ?? null,
  note: o.note ? cut(o.note, 40) : "", url: okHttp(o.url), src: o.src,
});

// ---------- 來源 ----------
const SRCS = {
  att: "交通部觀光署 觀光資訊資料庫—景點",
  htl: "交通部觀光署 觀光資訊資料庫—旅宿",
  tpk: "臺北市政府工務局公園路燈工程管理處 臺北市公園基本資料",
  tin: "臺北市政府工務局公園路燈工程管理處 臺北市共融式遊戲場資訊",
  trv: "臺北市政府工務局水利工程處 臺北市河濱公園遊戲區",
  tnp: "臺南市政府 臺南市公園設施資料",
  lib: "國立公共資訊圖書館 公共圖書館基本資料",
  tpc: "臺北市政府社會局 臺北市嬰幼兒照顧服務_親子館",
  npc: "新北市政府社會局 新北市公共親子中心",
  tyc: "桃園市政府社會局 桃園市親子館名冊",
  tcc: "臺中市政府社會局 臺中市公私協力托育資源中心",
  ptc: "屏東縣政府 托育資源中心",
  chc: "彰化縣政府 育兒親子館",
  ttl: "臺北市政府環境保護局 臺北市親子友善廁所點位資訊",
};

// 強關鍵字：名稱或描述有就收；弱關鍵字（博物館、農場等）只看名稱，避免「描述提到附近有博物館」的景點混進來
const KID_RE = /親子|兒童|小朋友|孩子|遊戲場|溜滑梯|共融|動物園|水族館/;
const KID_NAME_RE = /DIY|農場|牧場|觀光工廠|博物館|科學|探索館|故事館|教育館/;
async function attractions() {
  const zip = await getBuf("https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Attraction-json.zip");
  const list = JSON.parse(decode(unzipEntry(zip, "AttractionList.json"))).Attractions;
  if (!Array.isArray(list)) throw new Error("格式不符");
  const out = [];
  for (const x of list) {
    if (!x.AttractionName || x.ServiceStatus === 0) continue;
    if (!KID_RE.test(x.AttractionName + (x.Description || "")) && !KID_NAME_RE.test(x.AttractionName)) continue;
    const a = x.PostalAddress || {}, [lat, lng] = coord(x.PositionLat, x.PositionLon);
    out.push(place("spot", x.AttractionName, {
      city: a.City, addr: (a.City || "") + (a.Town || "") + (a.StreetAddress || ""), lat, lng,
      note: x.ServiceTimeInfo || x.Description, url: x.WebsiteURL, src: "att",
    }));
  }
  return out;
}
async function hotels() {
  const zip = await getBuf("https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Hotel-json.zip");
  const list = JSON.parse(decode(unzipEntry(zip, "HotelList.json"))).Hotels;
  if (!Array.isArray(list)) throw new Error("格式不符");
  const out = [];
  for (const x of list) {
    if (!x.HotelName || x.ServiceStatus === 0) continue;
    if (!/親子/.test(x.HotelName + (x.Description || ""))) continue;
    const a = x.PostalAddress || {}, [lat, lng] = coord(x.PositionLat, x.PositionLon);
    out.push(place("hotel", x.HotelName, {
      city: a.City, addr: (a.City || "") + (a.Town || "") + (a.StreetAddress || ""), lat, lng,
      note: (x.HotelStars > 0 ? x.HotelStars + "星級 " : "") + (x.Description || ""), url: x.WebsiteURL, src: "htl",
    }));
  }
  return out;
}
async function tpePark() {
  const list = await getJson("https://parks.gov.taipei/parks/api/");
  if (!Array.isArray(list)) throw new Error("格式不符");
  const out = [];
  for (const x of list) {
    const pt = (x.pm_playtype || "").trim(), pa = (x.pm_playarea || "").trim();
    if (!(pt || (pa && pa !== "0"))) continue;
    const [lat, lng] = coord(x.pm_Latitude, x.pm_Longitude);
    const eq = (x.pm_playeq || "").trim();
    out.push(place("park", x.pm_name, {
      city: "台北市", addr: "台北市" + (x.pm_regions || "") + (x.pm_location || ""), lat, lng,
      note: ["遊戲場" + (pt ? "（" + pt + "）" : ""), eq].filter(Boolean).join("：") || "有遊戲場", src: "tpk",
    }));
  }
  return out;
}
async function tpeInclusive() {
  const rows = parseCsv(await getText("https://data.taipei/api/dataset/2704f07d-4d1d-4cef-b53a-c44aef326d96/resource/c7784a9f-e11e-4145-8b72-95b44fdc7b83/download"));
  return rows.filter(r => r.location).map(r => {
    const m = r.location.match(/^(.*?)[（(]([^）)]*)[）)]$/);
    const name = m && /維修|暫停|暫不|關閉|施工/.test(m[2]) ? m[1] : r.location;
    const [lat, lng] = coord(r.latitude, r.longitude);
    return place("park", name, {
      city: "台北市", addr: r.address, lat, lng,
      note: "共融式遊戲場" + (m && name !== r.location ? "（" + m[2] + "）" : ""),
      url: (r.link.match(/href="([^"]+)"/) || [])[1], src: "tin",
    });
  });
}
async function tpeRiver() {
  const rows = parseCsv(await getText("https://data.taipei/api/dataset/8f532959-6499-464e-9632-c01cd987c78a/resource/72f51d13-3aab-4e7f-b6ab-c647ad533883/download"));
  return rows.filter(r => r["地點"]).map(r => {
    const [lat, lng] = coord(r["緯度_WGS84"], r["經度_WGS84"]);
    return place("park", r["地點"], { city: "台北市", addr: "", lat, lng, note: "河濱遊戲區：" + r["設施"], src: "trv" });
  });
}
async function tnPark() {
  const rows = (await getJson("https://soa.tainan.gov.tw/Api/Service/Get/a7e21d6b-7942-4c26-9b31-9e7cd8c41971")).data;
  if (!Array.isArray(rows)) throw new Error("格式不符");
  const keys = Object.keys(rows[0] || {});
  const from = keys.indexOf("搖搖椅數量"), to = keys.indexOf("其他遊樂設施數量");
  if (from < 0 || to < from) throw new Error("欄位不符");
  const playKeys = keys.slice(from, to + 1);   // 使用告示牌1 與 2 之間的欄位＝兒童遊具
  const out = [];
  for (const r of rows) {
    if (!r["公園名稱"]) continue;
    const items = playKeys.map(k => [k.replace(/數量$/, ""), parseInt(r[k], 10) || 0]).filter(([, n]) => n > 0);
    if (!items.length) continue;
    items.sort((a, b) => b[1] - a[1]);
    const [lat, lng] = coord(r["緯度"], r["經度"]);
    out.push(place("park", r["公園名稱"], {
      city: normCity(r["縣市"]) || "台南市", addr: normCity(r["縣市"] || "臺南市") + (r["所在轄區"] || "") + (r["座落位置"] || ""), lat, lng,
      note: "遊具：" + items.slice(0, 4).map(([k, n]) => k + n).join("、"), src: "tnp",
    }));
  }
  return out;
}
async function libraries() {
  const list = await getJson("https://plisnet.nlpi.edu.tw/api/API/LibraryInfoData");
  if (!Array.isArray(list)) throw new Error("格式不符");
  const out = [];
  for (const c of list) for (const l of c["圖書館資訊"] || []) {
    if (!l.Name) continue;
    const [lat, lng] = coord(l.Latitude, l.Longitude);
    out.push(place("library", l.Name, { city: c["縣市"] || cityOf(l.Address), addr: l.Address, lat, lng, url: l.URL, src: "lib" }));
  }
  return out;
}
const center = (name, o) => place("center", name, { src: o.src, ...o });
async function tpeCenter() {
  const rows = parseCsv(await getText("https://data.taipei/api/dataset/fd4779d0-827d-4ab3-8f65-2a356abad6d9/resource/5c09f39f-79cc-45b8-be8e-9b3ea8b220e3/download"));
  return rows.filter(r => /親子/.test(r["機構類型"] + r["機構名稱"])).map(r => center(r["機構名稱"], { city: "台北市", addr: r["地址"], src: "tpc" }));
}
async function ntpcCenter() {
  const rows = parseCsv(await getText("https://data.ntpc.gov.tw/api/datasets/4182946c-9f01-4676-9992-d40047b232cf/csv/file"));
  return rows.filter(r => r.title).map(r => center(r.title, {
    city: "新北市", addr: "新北市" + r.town + r.address, note: r.can_use_time ? "開放：" + r.can_use_time : r.class_character, src: "npc",
  }));
}
async function tycgCenter() {
  const rows = parseCsv(await getText("https://opendata.tycg.gov.tw/api/dataset/1de9adba-f41b-43f0-901f-c7f2f65700a7/resource/d471d968-0855-40ed-996c-5f04b4ffcaaa/download"));
  return rows.filter(r => r["館名"]).map(r => center(r["館名"], { city: "桃園市", addr: r["地址"], note: r["服務時間"], src: "tyc" }));
}
async function tcCenter() {
  const rows = await getJson("https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid=7f11077e-24ed-4fca-b4c8-9dd746e9de50");
  if (!Array.isArray(rows)) throw new Error("格式不符");
  return rows.filter(r => r["辦理單位"]).map(r => {
    const [lat, lng] = xyCoord(r["X坐標"], r["Y坐標"]);
    return center(r["辦理單位"], { city: "台中市", addr: r["地址"], lat, lng, note: r["服務時間"], url: r["相關網址"], src: "tcc" });
  });
}
async function ptCenter() {
  const rows = await getJson("https://www-ws.pthg.gov.tw/Upload/2015pthg/0/relfile/0/0/ba034f07-efbc-4c7c-bb85-bbf2c55e7928.json");
  if (!Array.isArray(rows)) throw new Error("格式不符");
  return rows.filter(r => r.name).map(r => center(r.name, {
    city: "屏東縣", addr: /^屏東縣/.test(r.address) ? r.address : "屏東縣" + r.address, note: r.time, src: "ptc",
  }));
}
async function chCenter() {
  const rows = parseCsv(await getText("https://email.chcg.gov.tw/df/dwx26m79upozuerxfixs99p2jr8dp7"));
  return rows.filter(r => r["單位"]).map(r => center(r["單位"], { city: "彰化縣", addr: r["地址"], src: "chc" }));
}
async function tpeToilet() {
  const rows = parseCsv(await getText("https://data.taipei/api/dataset/9d7488f5-0f19-45c3-adf9-badf686dda18/resource/f1beebb2-b172-4e9f-8f6f-181b5f1625d5/download"));
  return rows.filter(r => r["公廁名稱"]).map(r => {
    const [lat, lng] = coord(r["緯度"], r["經度"]);
    const diaper = parseInt(r["尿布臺設置數量"], 10) > 0;
    return place("toilet", r["公廁名稱"], {
      city: "台北市", addr: r["公廁地址"], lat, lng,
      note: [r["公廁位置"], diaper ? "有尿布臺" : ""].filter(Boolean).join("，"), src: "ttl",
    });
  });
}

// ---------- 執行 ----------
const jobs = [
  ["att", attractions], ["htl", hotels],
  ["tpk", tpePark], ["tin", tpeInclusive], ["trv", tpeRiver], ["tnp", tnPark],
  ["lib", libraries],
  ["tpc", tpeCenter], ["npc", ntpcCenter], ["tyc", tycgCenter], ["tcc", tcCenter], ["ptc", ptCenter], ["chc", chCenter],
  ["ttl", tpeToilet],
];
const raw = [], srcStat = {};
for (const [key, fn] of jobs) {
  try {
    const got = await fn();
    raw.push(...got);
    srcStat[key] = { raw: got.length };
    console.log(`[ok] ${key} ${got.length} 筆`);
  } catch (err) {
    srcStat[key] = { raw: 0, fail: err.message };
    console.log(`[fail] ${key}: ${err.message}`);
  }
}

// 去重：同類型、同名、同城市；後來者只補空欄位
const byKey = new Map();
for (const p of raw) {
  if (!p.name) continue;
  const k = [p.t, p.name.normalize("NFKC").replace(/\s+/g, "").toLowerCase(), p.city].join("|");
  const hit = byKey.get(k);
  if (!hit) { byKey.set(k, p); continue; }
  for (const f of ["addr", "note", "url"]) if (!hit[f] && p[f]) hit[f] = p[f];
  if (hit.lat == null && p.lat != null) { hit.lat = p.lat; hit.lng = p.lng; }
}
const places = [...byKey.values()];
if (places.length < 300) throw new Error("整理後只有 " + places.length + " 筆，來源可能出問題，不覆蓋舊檔");

const TYPE_ORDER = ["park", "center", "spot", "hotel", "library", "toilet"];
places.sort((a, b) => TYPE_ORDER.indexOf(a.t) - TYPE_ORDER.indexOf(b.t) || a.city.localeCompare(b.city, "zh-Hant") || a.name.localeCompare(b.name, "zh-Hant"));

function build() {
  const used = new Set(places.map(p => p.src));
  const srcs = Object.fromEntries(Object.entries(SRCS).filter(([k]) => used.has(k)));
  const out = { updated: new Date().toLocaleDateString("sv-SE"), places, srcs };
  return "window.DATA_OUTING = " + JSON.stringify(out) + ";";
}
let js = build();
let shrunk = "";
// 太大就逐段縮：note 縮短、addr 去掉縣市前綴、最後才丟掉過長的深層連結（> 90 字）
const stages = [
  () => { for (const p of places) p.note = cut(p.note, 24); },
  () => { for (const p of places) p.addr = p.addr.replace(/^(?:台北市|臺北市|新北市|桃園市|台中市|臺中市|台南市|臺南市|高雄市|基隆市|新竹市|新竹縣|苗栗縣|彰化縣|南投縣|雲林縣|嘉義市|嘉義縣|屏東縣|宜蘭縣|花蓮縣|台東縣|臺東縣|澎湖縣|金門縣|連江縣)/, ""); },
  () => { for (const p of places) p.note = cut(p.note, 16); },
  () => { for (const p of places) if (p.url.length > 90) p.url = ""; },
  () => { for (const p of places) if (p.url.length > 60) p.url = ""; },
  () => { for (const p of places) p.note = cut(p.note, 12); },
  () => { for (const p of places) p.note = cut(p.note, 8); },
];
for (const [i, st] of stages.entries()) {
  if (Buffer.byteLength(js) <= MAX_BYTES) break;
  st(); js = build(); shrunk = `（超過 800 KB，已套用縮減第 ${i + 1} 段）`;
}
if (Buffer.byteLength(js) > MAX_BYTES) throw new Error("縮減後仍超過 800 KB，不覆蓋舊檔");
const outObj = JSON.parse(js.replace(/^window\.DATA_OUTING = /, "").replace(/;$/, ""));
writeFileSync(join(ROOT, "site", "data", "outing.js"), js, "utf-8");
writeFileSync(join(ROOT, "data", "outing.json"), JSON.stringify(outObj, null, 1), "utf-8");

const cnt = f => places.reduce((o, p) => (o[f(p)] = (o[f(p)] || 0) + 1, o), {});
const withGeo = places.filter(p => p.lat != null).length;
console.log("各類型：" + JSON.stringify(cnt(p => p.t)));
console.log("各來源（去重後；有座標）：" + JSON.stringify(Object.fromEntries(Object.keys(srcStat).map(k => {
  const ps = places.filter(p => p.src === k);
  return [k, `${ps.length}（座標 ${ps.filter(p => p.lat != null).length}）`];
}))));
console.log(`總計 ${places.length} 筆，有座標 ${withGeo} 筆；去重前 ${raw.length} 筆`);
console.log(`outing.js ${(Buffer.byteLength(js) / 1024).toFixed(0)} KB ${shrunk}`);

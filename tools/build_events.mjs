// 活動資料：文化部「藝文活動資訊」開放 API（cloud.culture.tw，政府資料開放授權）
// 抓全部類別合併 → 今天起 14 天有場次的活動單一清單（cats 類別陣列、cities 縣市）→ site/data/events.js
// 用法：node tools/build_events.mjs
import { writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
// 類別代碼（文化部 OpenAPI 說明 doFindTypeJOpenApi，查證 2026-12-04）：
// 1音樂 2戲劇 3舞蹈 4親子 5獨立音樂 6展覽 7講座 8電影 11綜藝 13競賽 14徵選 15其他 17演唱會 19研習課程 200閱讀；16 官方沒給名稱 → 歸「其他」
const CATS = ["1", "2", "3", "4", "5", "6", "7", "8", "11", "13", "14", "15", "16", "17", "19", "200"];
const CAT_NAME = { 1: "音樂", 2: "戲劇", 3: "舞蹈", 4: "親子", 5: "獨立音樂", 6: "展覽", 7: "講座", 8: "電影", 11: "綜藝", 13: "競賽", 14: "徵選", 15: "其他", 17: "演唱會", 19: "研習課程", 200: "閱讀" };

const CAT_NAME_SET = new Set(Object.values(CAT_NAME));
const byUid = {};
for (const c of CATS) {
  const url = "https://cloud.culture.tw/frontsite/trans/SearchShowAction.do?method=doFindTypeJ&category=" + c;
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    for (const e of await r.json()) byUid[e.UID] = e;
    console.log(`[ok] category=${c}`);
  } catch (err) {
    console.log(`[fail] category=${c}: ${err.message}`);
  }
}
const all = Object.values(byUid);
if (all.length < 50) throw new Error("抓到的活動太少（" + all.length + "），來源可能出問題，不覆蓋舊檔");

const pad = n => String(n).padStart(2, "0");
const dkey = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const today = new Date(); today.setHours(0, 0, 0, 0);
const horizon = new Date(today); horizon.setDate(today.getDate() + 14);

const CITY_RE = /(台北市|臺北市|新北市|桃園市|台中市|臺中市|台南市|臺南市|高雄市|基隆市|新竹市|新竹縣|苗栗縣|彰化縣|南投縣|雲林縣|嘉義市|嘉義縣|屏東縣|宜蘭縣|花蓮縣|台東縣|臺東縣|澎湖縣|金門縣|連江縣)/;

// 座標：台灣範圍內才收，5 位小數；沒有就回傳 null（呼叫端省略欄位）
function geo(lat, lng) {
  const la = parseFloat(lat), lo = parseFloat(lng);
  return la >= 21.5 && la <= 26.5 && lo >= 118 && lo <= 123 ? { lat: +la.toFixed(5), lng: +lo.toFixed(5) } : null;
}
const cityOf = t => { const m = t.match(CITY_RE); return m ? m[1].replace(/^臺/, "台") : ""; };
const ymd = t => (t || "").slice(0, 10).replace(/\//g, "-");

function norm(e, lo, hi) {   // 只算在 [lo,hi] 內有場次的縣市
  const infos = e.showInfo || [];
  const si = infos[0] || {};
  const start = (e.startDate || "").replace(/\//g, "-");
  const end = (e.endDate || e.startDate || "").replace(/\//g, "-");
  const cities = [];
  let place = "", g = null;
  for (const s of infos) {
    const a = ymd(s.time), b = ymd(s.endTime) || a;
    // 場次沒填時間就用整體期間（不猜）
    const hit = a ? (a <= hi && b >= lo) : (start <= hi && end >= lo);
    if (hit && !g) g = geo(s.latitude, s.longitude);   // 第一個命中範圍且有座標的場次
    const c = cityOf((s.location || "") + (s.locationName || ""));
    if (!c) continue;
    if (hit) { if (!cities.includes(c)) cities.push(c); if (!place) place = s.locationName || ""; }
  }
  return {
    title: (e.title || "").replace(/\s+/g, " ").trim().slice(0, 60),
    cats: [],
    cities,
    place: (place || si.locationName || "").slice(0, 30),
    start, end,
    free: infos.every(s => s.onSales === "N" || s.price === "" || s.price === "0"),
    url: "https://cloud.culture.tw/frontsite/inquiry/eventInquiryAction.do?method=showEventDetail&uid=" + encodeURIComponent(e.UID),
    src: "文化部",
    ...(g || {}),
  };
}
const spanDays = ev => (new Date(ev.end) - new Date(ev.start)) / 864e5;
// 排序：常設展（檔期 >60 天）墊後；其次短檔期（≤7 天）在前；再按開始日
function eventSort(a, b) {
  const sa = spanDays(a) <= 7 ? 0 : 1, sb = spanDays(b) <= 7 ? 0 : 1;
  return (a.long ? 1 : 0) - (b.long ? 1 : 0) || sa - sb || a.start.localeCompare(b.start);
}

const KIDS_RE = /親子|兒童|小朋友|孩子|繪本|故事(屋|時間|劇)|童話|寶寶|幼兒/;
const BIG_RE = /市集|園遊會|嘉年華|音樂節|藝術節|文化節|觀光.{0,2}節|燈會|博覽會|展演|演唱會|祭(?!祀)/;
// 這個週末（今天若是週六日就是今天所在的週末）
const sat = new Date(today); sat.setDate(today.getDate() + ((6 - today.getDay() + 7) % 7));
if (today.getDay() === 0) sat.setDate(today.getDate() - 1);
const sun = new Date(sat); sun.setDate(sat.getDate() + 1);
const wkLo = dkey(today) > dkey(sat) ? dkey(today) : dkey(sat), wkHi = dkey(sun);

const evs = [];
// 補上共同欄位：親子／節慶市集標籤、long、wk
function finish(ev, name) {
  ev.cats = [name];
  if (name !== "親子" && KIDS_RE.test(ev.title)) ev.cats.push("親子");
  if (name !== "節慶市集" && BIG_RE.test(ev.title)) ev.cats.push("節慶市集");
  if (spanDays(ev) > 60) ev.long = true;
  if (ev.start <= wkHi && ev.end >= wkLo) ev.wk = true;
  return ev;
}
for (const e of all) {
  const ev = norm(e, dkey(today), dkey(horizon));
  if (!ev.start || !ev.end || ev.start > dkey(horizon) || ev.end < dkey(today)) continue;
  evs.push(finish(ev, CAT_NAME[e.category] || "其他"));
}
const cultureN = evs.length;

// 補充來源：任一個失敗只略過該來源，不影響整體
const inWindow = ev => ev.start && ev.end && ev.start <= dkey(horizon) && ev.end >= dkey(today);
const mid = t => (t || "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();

// (a) 臺南市政府文化局每月藝文活動（data.tainan.gov.tw，政府資料開放授權條款第一版）
async function tainanCulture() {
  const r = await fetch("https://soa.tainan.gov.tw/Api/Service/Get/d6fc3d1b-4b5b-4205-9014-5118e37f0971", { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const rows = (await r.json()).data;
  if (!Array.isArray(rows)) throw new Error("格式不符");
  const out = [];
  for (const x of rows) {
    const ds = (x.act_date || "").match(/\d{4}\/\d{2}\/\d{2}/g);
    if (!ds || !x.title) continue;
    const ev = {
      title: x.title.replace(/\s+/g, " ").trim().slice(0, 60),
      cats: [], cities: ["台南市"],
      place: (x.place_name || x.place || "").slice(0, 30),
      start: ds[0].replace(/\//g, "-"), end: ds[ds.length - 1].replace(/\//g, "-"),
      free: false,
      url: /^https?:\/\//.test(x.link || "") ? x.link : "https://culture.tainan.gov.tw/act_month/",
      src: "臺南市政府",
      ...(geo(x.lat, x.lng) || {}),
    };
    if (!inWindow(ev)) continue;
    out.push(finish(ev, CAT_NAME_SET.has(x.category) ? x.category : "其他"));
  }
  return out;
}

// (b) 交通部觀光署「觀光資訊資料庫—活動」（data.gov.tw/dataset/7778，政府資料開放授權條款第1版；zip 內 EventList.json）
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
// 觀光署時間有兩種寫法：本地 00:00／23:59:59，或把台北時間誤標成 +08:00 的 UTC（起 16:00、迄 15:59 = 台北隔天 00:00、當天 23:59）
function tdate(s, isEnd) {
  const m = (s || "").match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/);
  if (!m) return "";
  let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if ((!isEnd && m[4] === "16" && m[5] === "00") || (isEnd && m[4] === "15" && m[5] === "59")) t += 8 * 36e5;
  return new Date(t).toISOString().slice(0, 10);
}
const FEST_RE = /節|祭|季|市集|嘉年華|燈|博覽|園遊|辦桌|遊行|煙火|跨年|花海|煙花|廟會|慶典|市集|購物/;
async function tourismEvents() {
  const r = await fetch("https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Event-json.zip", { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const list = JSON.parse(unzipEntry(Buffer.from(await r.arrayBuffer()), "EventList.json").toString("utf8").replace(/^\uFEFF/, "")).Events;
  if (!Array.isArray(list)) throw new Error("格式不符");
  const out = [];
  for (const x of list) {
    if (!x.EventName || x.EventStatus === "EventCancelled") continue;
    const a = x.PostalAddress || {};
    const c = cityOf((a.City || "") + (a.StreetAddress || ""));
    const ev = {
      title: x.EventName.replace(/\s+/g, " ").trim().slice(0, 60),
      cats: [], cities: c ? [c] : [],
      place: ((a.StreetAddress || a.Town || "")).slice(0, 30),
      start: tdate(x.StartDateTime, false), end: tdate(x.EndDateTime, true),
      free: x.IsAccessibleForFree === 1 || x.IsAccessibleForFree === true,
      url: /^https?:\/\//.test(x.WebsiteURL || "") ? x.WebsiteURL : "https://media.taiwan.net.tw/zh-tw/portal/travel/details/" + String(x.EventID).toLowerCase(),
      src: "觀光署",
      ...(geo(x.PositionLat, x.PositionLon) || {}),
    };
    if (!inWindow(ev)) continue;
    out.push(finish(ev, FEST_RE.test(ev.title) ? "節慶市集" : "其他"));
  }
  return out;
}

const srcCount = { 文化部: cultureN };
const extras = [];
for (const [name, fn] of [["臺南市政府", tainanCulture], ["觀光署", tourismEvents]]) {
  try {
    const got = await fn();
    extras.push(...got);
    srcCount[name] = got.length;
    console.log(`[ok] ${name} ${got.length} 筆（範圍內）`);
  } catch (err) {
    srcCount[name] = "失敗";
    console.log(`[fail] ${name}: ${err.message}`);
  }
}
// 去重：標題（NFKC＋去空白）相同且日期區間重疊視為同一筆；保留先到者（文化部優先），合併縣市
const seen = {};
for (const ev of evs) (seen[mid(ev.title)] ||= []).push(ev);
let dup = 0;
for (const ev of extras) {
  const k = mid(ev.title), hit = (seen[k] || []).find(o => o.start <= ev.end && ev.start <= o.end);
  if (hit) {
    dup++;
    for (const c of ev.cities) if (!hit.cities.includes(c)) hit.cities.push(c);
    continue;
  }
  (seen[k] ||= []).push(ev);
  evs.push(ev);
}
console.log(`補充來源去重：與既有重複 ${dup} 筆併入`);
evs.sort(eventSort);
// 每縣市上限 200 筆（多縣市的活動，只要有一個縣市還沒滿就收）
const PER_CITY = 200, quota = {}, events = [];
for (const ev of evs) {
  const keys = ev.cities.length ? ev.cities : [""];
  if (!keys.some(k => (quota[k] || 0) < PER_CITY)) continue;
  for (const k of keys) quota[k] = (quota[k] || 0) + 1;
  events.push(ev);
}

// 3) 市集補充：商業市集多半只發社群沒有開放資料，改從新聞 RSS 撈「報導提到的市集/節慶」
const MARKET_RE = /市集|園遊會|嘉年華|觀光節|燈會|博覽會|文化祭|啤酒節|美食節|購物節/;
async function rssTitles(url, sourceName) {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const xml = await r.text();
    const items = [];
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const t = (m[1].match(/<title>(?:<!\[CDATA\[)?([^<\]]+)/) || [])[1];
      const l = (m[1].match(/<link>(?:<!\[CDATA\[)?([^<\]\s]+)/) || [])[1];
      if (t && l) items.push({ title: t.replace(/\s+/g, " ").trim().slice(0, 60), url: l, source: sourceName });
    }
    return items;
  } catch (e) {
    console.log(`[fail] RSS ${sourceName}: ${e.message}`);
    return [];
  }
}
const newsPool = [
  ...await rssTitles("https://news.ltn.com.tw/rss/life.xml", "自由時報"),
  ...await rssTitles("https://news.ltn.com.tw/rss/all.xml", "自由時報"),
  ...await rssTitles("https://udn.com/rssfeed/news/2/6638", "聯合報"),
];
const marketNews = [];
for (const n of newsPool) {
  if (!MARKET_RE.test(n.title)) continue;
  if (marketNews.some(x => x.title === n.title)) continue;
  marketNews.push(n);
}

// 4) 民生快訊：同一批新聞 RSS，用民生關鍵字過濾（停水停電、油電價、停班停課、保費工資、商品召回）
const LIFE_RE = /停水|停電|限水|復電|復水|油價|電價|水價|瓦斯|天然氣|電費|水費|漲價|調漲|凍漲|降價|停班|停課|補班|補假|颱風|健保|勞保|勞退|基本工資|最低工資|召回/;
const lifeNews = [];
for (const n of newsPool) {
  if (!LIFE_RE.test(n.title)) continue;
  if (lifeNews.some(x => x.title === n.title)) continue;
  lifeNews.push(n);
}

const out = {
  updated: new Date().toISOString().slice(0, 16).replace("T", " "),
  source: "文化部藝文活動資訊、交通部觀光署觀光資訊資料庫、臺南市政府文化局每月藝文活動（均為政府資料開放授權條款），內容以主辦單位公告為準",
  from: dkey(today),
  to: dkey(horizon),
  events,
  marketNews: marketNews.slice(0, 20),
  lifeNews: lifeNews.slice(0, 15),
};
const js = "window.DATA_EVENTS=" + JSON.stringify(out) + ";";
writeFileSync(join(ROOT, "site", "data", "events.js"), js, "utf-8");
writeFileSync(join(ROOT, "data", "events.json"), JSON.stringify(out, null, 1), "utf-8");
const cnt = c => events.filter(e => e.cities.includes(c)).length;
console.log(`events ${events.length} 筆（台南 ${cnt("台南市")}、高雄 ${cnt("高雄市")}）、events.js ${(Buffer.byteLength(js) / 1024).toFixed(0)} KB`);
console.log("各來源（去重前、範圍內）：" + JSON.stringify(srcCount) + "；最終依來源：" + JSON.stringify(events.reduce((o, e) => (o[e.src] = (o[e.src] || 0) + 1, o), {})));
const withGeo = events.filter(e => e.lat != null).length;
console.log(`有座標 ${withGeo}/${events.length}；依來源：` + JSON.stringify(Object.fromEntries([...new Set(events.map(e => e.src))].map(k => [k, events.filter(e => e.src === k && e.lat != null).length + "/" + events.filter(e => e.src === k).length]))));
console.log(`市集報導 ${marketNews.length} 筆、民生快訊 ${lifeNews.length} 筆（API 全部 ${all.length}）`);

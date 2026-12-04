// 活動資料：文化部「藝文活動資訊」開放 API（cloud.culture.tw，政府資料開放授權）
// 抓多個類別合併 → 挑出 1) 親子活動（今天起 14 天） 2) 週末大型活動/市集 → site/data/events.js
// 用法：node tools/build_events.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
// 類別代碼（文化部 API）：1音樂 2戲劇 3舞蹈 4親子 6展覽 7講座 8電影 11綜藝 15研習 17演唱會 19其他
const CATS = ["1", "2", "3", "4", "6", "7", "8", "11", "15", "17", "19"];
const CAT_NAME = { 1: "音樂", 2: "戲劇", 3: "舞蹈", 4: "親子", 6: "展覽", 7: "講座", 8: "電影", 11: "綜藝", 15: "研習", 17: "演唱會", 19: "其他" };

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

const cityOf = t => { const m = t.match(CITY_RE); return m ? m[1].replace(/^臺/, "台") : ""; };
const ymd = t => (t || "").slice(0, 10).replace(/\//g, "-");

function norm(e, lo, hi) {   // lo/hi：給了就只算在 [lo,hi] 內有場次的縣市
  const infos = e.showInfo || [];
  const si = infos[0] || {};
  const start = (e.startDate || "").replace(/\//g, "-");
  const end = (e.endDate || e.startDate || "").replace(/\//g, "-");
  const allC = [], inC = [];
  let inPlace = "";
  for (const s of infos) {
    const c = cityOf((s.location || "") + (s.locationName || ""));
    if (!c) continue;
    if (!allC.includes(c)) allC.push(c);
    const a = ymd(s.time), b = ymd(s.endTime) || a;
    // 場次沒填時間就用整體期間（不猜）
    const hit = !lo || (a ? (a <= hi && b >= lo) : (start <= hi && end >= lo));
    if (hit) { if (!inC.includes(c)) inC.push(c); if (!inPlace) inPlace = s.locationName || ""; }
  }
  const cities = lo ? inC : allC;
  const free = infos.every(s => s.onSales === "N" || s.price === "" || s.price === "0");
  return {
    uid: e.UID,
    title: (e.title || "").replace(/\s+/g, " ").trim().slice(0, 60),
    cat: CAT_NAME[e.category] || "其他",
    city: cityOf((si.location || "") + (si.locationName || "")),
    cities,
    place: (inPlace || si.locationName || "").slice(0, 30),
    start, end,
    free,
    url: "https://cloud.culture.tw/frontsite/inquiry/eventInquiryAction.do?method=showEventDetail&uid=" + encodeURIComponent(e.UID),
  };
}
function overlaps(ev, a, b) {   // 活動期間與 [a,b] 有交集
  return ev.start && ev.end && ev.start <= dkey(b) && ev.end >= dkey(a);
}

// 排序：短檔期（≤7 天，通常是一次性活動）排前面、再按開始日；整年常設展墊後
function spanDays(ev) {
  return (new Date(ev.end) - new Date(ev.start)) / 864e5;
}
function eventSort(a, b) {
  const sa = spanDays(a) <= 7 ? 0 : 1, sb = spanDays(b) <= 7 ? 0 : 1;
  return sa - sb || a.start.localeCompare(b.start);
}

// 1) 親子：官方類別=4，或標題帶親子關鍵字；未來 14 天內有場次
const KIDS_RE = /親子|兒童|小朋友|孩子|繪本|故事(屋|時間|劇)|童話|寶寶|幼兒/;
const kids = all.map(e => norm(e, dkey(today), dkey(horizon))).filter(ev =>
  overlaps(ev, today, horizon) &&
  (byUid[ev.uid].category === "4" || KIDS_RE.test(ev.title))
).sort(eventSort);

// 2) 週末大型活動/市集：標題帶市集/節慶類關鍵字，且這個或下個週末有場次
const BIG_RE = /市集|園遊會|嘉年華|音樂節|藝術節|文化節|觀光.{0,2}節|燈會|博覽會|展演|演唱會|祭(?!祀)/;
const sat = new Date(today); sat.setDate(today.getDate() + ((6 - today.getDay() + 7) % 7));
const nextSun = new Date(sat); nextSun.setDate(sat.getDate() + 8);   // 這週六到下週日
const weekend = all.map(e => norm(e, dkey(sat), dkey(nextSun))).filter(ev =>
  overlaps(ev, sat, nextSun) &&
  (BIG_RE.test(ev.title) || byUid[ev.uid].category === "11" || byUid[ev.uid].category === "17")
).sort(eventSort);

// 2b) 這週藝文：所有類別，今天到下週日有場次；縣市看所有場次；常設展（檔期 >60 天）墊後
const weekEvs = all.map(e => norm(e, dkey(today), dkey(nextSun))).filter(ev => overlaps(ev, today, nextSun));
for (const ev of weekEvs) if (spanDays(ev) > 60) ev.long = true;
weekEvs.sort((a, b) => (a.long ? 1 : 0) - (b.long ? 1 : 0) || eventSort(a, b));
const PER_CITY = 150, quota = {}, week = [];
for (const ev of weekEvs) {
  const keys = ev.cities.length ? ev.cities : [""];
  if (!keys.some(k => (quota[k] || 0) < PER_CITY)) continue;
  for (const k of keys) quota[k] = (quota[k] || 0) + 1;
  week.push(ev);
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
  source: "文化部藝文活動資訊開放資料（cloud.culture.tw），內容以主辦單位公告為準",
  weekendRange: dkey(sat) + "～" + dkey(nextSun),
  kids: kids.slice(0, 80),
  weekend: weekend.slice(0, 80),
  weekFrom: dkey(today),
  weekTo: dkey(nextSun),
  week,
  marketNews: marketNews.slice(0, 20),
  lifeNews: lifeNews.slice(0, 15),
};
writeFileSync(join(ROOT, "site", "data", "events.js"), "window.DATA_EVENTS=" + JSON.stringify(out) + ";", "utf-8");
writeFileSync(join(ROOT, "data", "events.json"), JSON.stringify(out, null, 1), "utf-8");
console.log(`week ${week.length} 筆（高雄 ${week.filter(e => e.cities.includes("高雄市")).length}）`);
console.log(`written: 親子 ${kids.length} 筆、週末 ${weekend.length} 筆、市集報導 ${marketNews.length} 筆、民生快訊 ${lifeNews.length} 筆（全部 ${all.length}）`);

// 停車場靜態資料：交通部 TDX「路外停車場基本資料」＋「停車位數」→ site/data/parking.js、data/parking.json
// 來源與授權見 data/來源.md 第 13 節；需要環境變數 TDX_CLIENT_ID、TDX_CLIENT_SECRET，沒有就略過（exit 0）
// 用法：node tools/build_parking.mjs
//
// 已查證（2026-12-07，官方 Swagger JSON：https://tdx.transportdata.tw/webapi/File/Swagger/V3/945f57da-f29d-4dfd-94ec-c35d9f62be7d ，
// 資料集頁 https://data.gov.tw/en/datasets/161174）：
//  - 伺服器 https://tdx.transportdata.tw/api/basic
//  - 基本資料 GET /v1/Parking/OffStreet/CarPark/City/{City}?$format=JSON → { CarParks: [ { CarParkID, CarParkName:{Zh_tw},
//    CarParkPosition:{PositionLat,PositionLon}, FareDescription, City, ... } ] }
//  - 車位數   GET /v1/Parking/OffStreet/ParkingSpace/City/{City}?$format=JSON → { ParkingSpaces: [ { CarParkID, TotalSpaces,
//    Spaces:[{SpaceType,NumberOfSpaces}] } ] }（基本資料沒有車位數，要另打這支用 CarParkID 對起來；SpaceType 1 = 自小客車位）
//  - City 列舉（官方）：Taipei, Taoyuan, Taichung, Tainan, Kaohsiung, Keelung, Hsinchu, HsinchuCounty, MiaoliCounty, ChanghuaCounty,
//    NantouCounty, YunlinCounty, ChiayiCounty, Chiayi, PingtungCounty, YilanCounty, HualienCounty, TaitungCounty, KinmenCounty,
//    PenghuCounty, LienchiangCounty。注意：官方列舉沒有 NewTaipei，新北市在這支 API 查不到（交辦清單有、實際沒有，所以不查）。
//  - token 網址（官方 openid-configuration 的 token_endpoint）：https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token
// 沒驗證：每秒呼叫次數上限的確切數字（文件沒找到），保守每次呼叫間隔 1.2 秒；用真金鑰實跑的回應內容。
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = process.env.PARKING_ROOT || join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.env.TDX_BASE || "https://tdx.transportdata.tw/api/basic";
const TOKEN_URL = process.env.TDX_TOKEN_URL || "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token";
const MAX_BYTES = 900 * 1024;
const GAP_MS = Number(process.env.TDX_GAP_MS || 1200);

const CITIES = [
  ["Taipei", "台北市"], ["Taoyuan", "桃園市"], ["Taichung", "台中市"], ["Tainan", "台南市"], ["Kaohsiung", "高雄市"],
  ["Keelung", "基隆市"], ["Hsinchu", "新竹市"], ["HsinchuCounty", "新竹縣"], ["MiaoliCounty", "苗栗縣"],
  ["ChanghuaCounty", "彰化縣"], ["NantouCounty", "南投縣"], ["YunlinCounty", "雲林縣"], ["Chiayi", "嘉義市"],
  ["ChiayiCounty", "嘉義縣"], ["PingtungCounty", "屏東縣"], ["YilanCounty", "宜蘭縣"], ["HualienCounty", "花蓮縣"],
  ["TaitungCounty", "台東縣"], ["PenghuCounty", "澎湖縣"], ["KinmenCounty", "金門縣"], ["LienchiangCounty", "連江縣"],
];

const id = process.env.TDX_CLIENT_ID, secret = process.env.TDX_CLIENT_SECRET;
if (!id || !secret) { console.log("沒有 TDX 金鑰，略過停車場"); process.exit(0); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

async function getToken() {
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error("token HTTP " + r.status);
  const j = await r.json();
  if (!j.access_token) throw new Error("token 回應沒有 access_token");
  return j.access_token;
}
async function api(token, path) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(BASE + path + "?$format=JSON", { headers: { authorization: "Bearer " + token, "accept-encoding": "gzip" }, signal: AbortSignal.timeout(90000) });
    if (r.status === 429) { await sleep(3000 * (i + 1)); continue; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  throw new Error("HTTP 429（重試仍被限流）");
}

let token;
try { token = await getToken(); } catch (e) { console.log("TDX 換 token 失敗，略過停車場：" + e.message); process.exit(0); }

const lots = [];
for (const [code, cname] of CITIES) {
  try {
    const base = await api(token, `/v1/Parking/OffStreet/CarPark/City/${code}`);
    await sleep(GAP_MS);
    let spaces = {};
    try {
      const sp = await api(token, `/v1/Parking/OffStreet/ParkingSpace/City/${code}`);
      for (const s of sp.ParkingSpaces || []) {
        const list = Array.isArray(s.Spaces) ? s.Spaces : [];
        const car = list.filter(x => x.SpaceType === 0 || x.SpaceType === 1).reduce((a, x) => a + (+x.NumberOfSpaces || 0), 0);
        spaces[s.CarParkID] = car > 0 ? car : (list.length ? 0 : (+s.TotalSpaces || 0));
      }
    } catch (e) { console.log(`${cname} 車位數取得失敗（仍收停車場，total 記 0）：${e.message}`); }
    let n = 0;
    for (const c of base.CarParks || []) {
      const lat = +c.CarParkPosition?.PositionLat, lng = +c.CarParkPosition?.PositionLon;
      const name = cut(c.CarParkName?.Zh_tw, 30);
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || !lat || !lng) continue;
      if (lat < 21 || lat > 27 || lng < 117 || lng > 123) continue;   // 台灣含離島的粗略範圍，擋掉錯誤座標
      lots.push({ name, city: cname, lat: +lat.toFixed(5), lng: +lng.toFixed(5), total: spaces[c.CarParkID] || 0, fare: cut(c.FareDescription, 30) });
      n++;
    }
    console.log(`${cname}：${n} 筆`);
  } catch (e) { console.log(`${cname} 失敗，略過：${e.message}`); }
  await sleep(GAP_MS);
}

if (lots.length < 100) { console.log(`只有 ${lots.length} 筆（少於 100），不覆蓋舊檔`); process.exit(0); }

const updated = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
const build = () => `window.DATA_PARKING = ${JSON.stringify({ updated, lots })};\n`;
let js = build();
if (Buffer.byteLength(js) > MAX_BYTES) { for (const l of lots) l.fare = cut(l.fare, 12); js = build(); }
if (Buffer.byteLength(js) > MAX_BYTES) { for (const l of lots) l.fare = ""; js = build(); }
if (Buffer.byteLength(js) > MAX_BYTES) { console.log("縮減後仍超過 900 KB，不覆蓋舊檔"); process.exit(0); }

mkdirSync(join(ROOT, "site", "data"), { recursive: true });
mkdirSync(join(ROOT, "data"), { recursive: true });
writeFileSync(join(ROOT, "site", "data", "parking.js"), js, "utf-8");
writeFileSync(join(ROOT, "data", "parking.json"), JSON.stringify({ updated, lots }, null, 1), "utf-8");
console.log(`完成：${lots.length} 筆，${(Buffer.byteLength(js) / 1024).toFixed(0)} KB`);

// 參考票價：Travelpayouts（Aviasales）Data API v1/prices/cheap
// 快取歷史價（約 2–7 天內的搜尋快取，非即時報價）。TPE 出發熱門航線，每天 Actions 跑一次。
// 需要環境變數 TRAVELPAYOUTS_TOKEN（GitHub Secrets，絕不寫進程式或 log）。
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { addObservation, judge, spark, twDate } from "./fares_stats.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = process.env.TRAVELPAYOUTS_TOKEN;
if (!TOKEN) throw new Error("缺 TRAVELPAYOUTS_TOKEN 環境變數（本機不跑，交給 GitHub Actions）");

const DESTS = [
  ["TYO", "東京"], ["OSA", "大阪"], ["FUK", "福岡"], ["OKA", "沖繩"], ["SPK", "札幌"],
  ["SEL", "首爾"], ["HKG", "香港"], ["MFM", "澳門"], ["BKK", "曼谷"], ["SIN", "新加坡"],
  ["DAD", "峴港"], ["SGN", "胡志明市"],
];

const routes = [];
for (const [code, city] of DESTS) {
  const url = `https://api.travelpayouts.com/v1/prices/cheap?origin=TPE&destination=${code}&currency=twd`;
  try {
    const r = await fetch(url, { headers: { "X-Access-Token": TOKEN } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    const best = j && j.success && j.data && j.data[code] && (j.data[code]["0"] || Object.values(j.data[code])[0]);
    if (best && best.price) {
      routes.push({
        dest: code, city,
        price: best.price,
        airline: best.airline || "",
        depart: (best.departure_at || "").slice(0, 10),
        ret: (best.return_at || "").slice(0, 10),
      });
      console.log(`[ok] ${code} ${best.price}`);
    } else {
      console.log(`[empty] ${code}（快取裡沒有這條航線）`);
    }
  } catch (e) {
    console.log(`[fail] ${code}: ${e.message}`);
  }
}

// 一條都沒拿到：不覆蓋舊檔、正常結束（不擋後面的提交與推播）；頁面看 updated 超過 2 天會顯示警示
if (!routes.length) { console.log("[警告] 一條航線都沒拿到，來源可能出問題，不覆蓋舊檔"); process.exit(0); }

// 累積走勢：data/fares-history.json（一天一筆，留 400 天），並算低價判斷
const HIST = join(ROOT, "data", "fares-history.json");
const hist = existsSync(HIST) ? JSON.parse(readFileSync(HIST, "utf-8")) : {};
const day = twDate();
for (const r of routes) {
  const dm = (r.depart || "").slice(0, 7);
  Object.assign(r, judge(hist[r.dest], day, r.price, dm));
  addObservation(hist, r.dest, day, r.price, dm);
  r.spark = spark(hist[r.dest]);
}
writeFileSync(HIST, JSON.stringify(hist), "utf-8");

const out = {
  updated: new Date().toISOString().slice(0, 16).replace("T", " "),
  origin: "TPE",
  note: "Aviasales 搜尋快取的歷史最低來回價（約 2–7 天內），非即時報價；幣別 TWD。實際價格以訂票網站為準。deal＝本站依每日紀錄判斷的低價（規則見 tools/fares_stats.mjs）。",
  routes,
};
writeFileSync(join(ROOT, "site", "data", "fares.js"), "window.DATA_FARES=" + JSON.stringify(out) + ";", "utf-8");
writeFileSync(join(ROOT, "data", "fares.json"), JSON.stringify(out, null, 1), "utf-8");
console.log(`written: ${routes.length}/${DESTS.length} 條航線`);

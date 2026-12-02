// 參考票價：Travelpayouts（Aviasales）Data API v1/prices/cheap
// 快取歷史價（約 2–7 天內的搜尋快取，非即時報價）。TPE 出發熱門航線，每天 Actions 跑一次。
// 需要環境變數 TRAVELPAYOUTS_TOKEN（GitHub Secrets，絕不寫進程式或 log）。
import { writeFileSync } from "node:fs";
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

if (!routes.length) throw new Error("一條航線都沒拿到，來源可能出問題，不覆蓋舊檔");

const out = {
  updated: new Date().toISOString().slice(0, 16).replace("T", " "),
  origin: "TPE",
  note: "Aviasales 搜尋快取的歷史最低來回價（約 2–7 天內），非即時報價；幣別 TWD。實際價格以訂票網站為準。",
  routes,
};
writeFileSync(join(ROOT, "site", "data", "fares.js"), "window.DATA_FARES=" + JSON.stringify(out) + ";", "utf-8");
writeFileSync(join(ROOT, "data", "fares.json"), JSON.stringify(out, null, 1), "utf-8");
console.log(`written: ${routes.length}/${DESTS.length} 條航線`);

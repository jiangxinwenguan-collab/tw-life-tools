// 從台灣中油開放資料產生 site/data/oil.json 與 site/data/oil.js
// 目前牌價：https://vipmbr.cpc.com.tw/openData/MainProdListPrice（JSON）
// 歷史牌價：.../CPCSTN/ListPriceWebService.asmx/getCPCMainProdListPrice_Historical?prodid=N（XML）
// 防呆：任何抓取失敗、四種油沒到齊、歷史筆數比舊檔少，就只印警告、不覆蓋舊檔、exit 0（不拖垮每日工作流程）
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_JSON = join(ROOT, "site", "data", "oil.json");
const OUT_JS = join(ROOT, "site", "data", "oil.js");
const NOW_URL = "https://vipmbr.cpc.com.tw/openData/MainProdListPrice";
const HIST_URL = "https://vipmbr.cpc.com.tw/CPCSTN/ListPriceWebService.asmx/getCPCMainProdListPrice_Historical?prodid=";
const PROD = { 1: "92", 2: "95", 3: "98", 4: "diesel" };
const WANTED = { "92無鉛汽油": "92", "95無鉛汽油": "95", "98無鉛汽油": "98", "超級柴油": "diesel", "超級/高級柴油": "diesel" };
const KEYS = ["92", "95", "98", "diesel"];
const SINCE = "2024-01-01";

async function getText(url) {
  const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
  return (await r.text()).replace(/^﻿/, "");
}

function tag(block, names) {
  for (const n of names) {
    const m = block.match(new RegExp("<" + n + ">([^<]*)</" + n + ">"));
    if (m && m[1].trim()) return m[1].trim();
  }
  return "";
}

function parseHist(xml) {
  const out = [];
  const re = /<tbTable\b[^>]*>([\s\S]*?)<\/tbTable>/g;
  let m;
  while ((m = re.exec(xml))) {
    const dt = tag(m[1], ["牌價生效時間", "牌價生效日期"]);
    const price = tag(m[1], ["參考牌價", "參考牌價_金額"]);
    if (!dt || !price) continue;
    const day = dt.slice(0, 10);
    const p = Number(price);
    if (day >= SINCE && Number.isFinite(p)) out.push([day, p]);
  }
  out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return out;
}

function twToday() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(new Date());
}

async function main() {
  const nowArr = JSON.parse(await getText(NOW_URL));
  const current = {};
  let eff = null;
  for (const item of nowArr) {
    const name = String(item["產品名稱"] || "").trim();
    if (WANTED[name] && String(item["交貨地點"] || "").trim() === "中油自營站") {
      current[WANTED[name]] = Number(item["參考牌價_金額"]);
      eff = item["牌價生效日期"];
    }
  }
  for (const k of KEYS) if (!Number.isFinite(current[k])) throw new Error("目前牌價缺 " + k);

  const history = {};
  for (const [pid, key] of Object.entries(PROD)) {
    history[key] = parseHist(await getText(HIST_URL + pid));
    if (!history[key].length) throw new Error("歷史牌價為空：" + key);
  }

  // 交叉驗證 prodid 對應：歷史最後一筆 = 目前牌價
  for (const k of KEYS) {
    const last = history[k][history[k].length - 1];
    if (last[1] !== current[k]) throw new Error(`prodid 對應或資料不符：${k} 歷史最後一筆 ${last} ≠ 目前牌價 ${current[k]}`);
  }

  // 筆數不得比舊檔少
  let old = null;
  try { old = JSON.parse(readFileSync(OUT_JSON, "utf-8")); } catch { /* 沒舊檔就略過 */ }
  if (old) {
    for (const k of KEYS) {
      const n = (old.history?.[k] || []).length;
      if (history[k].length < n) throw new Error(`${k} 歷史筆數 ${history[k].length} 少於舊檔 ${n}，不覆蓋`);
    }
  }

  const out = {
    source: "台灣中油「主產品牌價」開放資料 JSON 與歷史牌價 Web Service，抓取日 " + twToday(),
    effective_roc: eff,
    current: { 98: current["98"], 95: current["95"], 92: current["92"], diesel: current.diesel },
    history,
  };
  const body = JSON.stringify(out);
  writeFileSync(OUT_JSON, body, "utf-8");
  writeFileSync(OUT_JS, "window.DATA_OIL=" + body + ";", "utf-8");
  console.log("oil:", eff, JSON.stringify(out.current), KEYS.map(k => k + "=" + history[k].length).join(" "));
}

main().catch(e => {
  console.warn("警告：油價更新失敗，保留舊檔 —", e.message);
  process.exit(0);
});

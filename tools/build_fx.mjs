// 從中央銀行開放資料 BP01D01（銀行間參考匯率，每營業日）產生 site/data/fx.js
// 來源：https://data.gov.tw/dataset/6563（政府資料開放授權條款第1版）
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const URL = "https://www.cbc.gov.tw/public/data/OpenData/%E7%B6%93%E7%A0%94%E8%99%95/BP01D01.csv";

// dir: "perUSD" 表示欄位是「1 美元兌多少該幣」；"usdPer" 表示「1 該幣兌多少美元」
const CUR = [
  { code: "USD", name: "美元", col: "NTD/USD", dir: "ntd" },
  { code: "JPY", name: "日圓", col: "JPY/USD", dir: "perUSD" },
  { code: "CNY", name: "人民幣", col: "CNY/USD", dir: "perUSD" },
  { code: "KRW", name: "韓元", col: "KRW/USD", dir: "perUSD" },
  { code: "EUR", name: "歐元", col: "USD/EUR", dir: "usdPer" },
  { code: "GBP", name: "英鎊", col: "USD/GBP", dir: "usdPer" },
  { code: "AUD", name: "澳幣", col: "USD/AUD", dir: "usdPer" },
  { code: "HKD", name: "港幣", col: "HKD/USD", dir: "perUSD" },
  { code: "SGD", name: "新加坡幣", col: "SGD/USD", dir: "perUSD" },
  { code: "CAD", name: "加拿大幣", col: "CAD/USD", dir: "perUSD" },
  { code: "THB", name: "泰銖", col: "THB/USD", dir: "perUSD" },
  { code: "VND", name: "越南盾", col: "VND/USD", dir: "perUSD" },
  { code: "PHP", name: "菲律賓披索", col: "PHP/USD", dir: "perUSD" },
  { code: "MYR", name: "馬來西亞令吉", col: "MYR/USD", dir: "perUSD" },
  { code: "IDR", name: "印尼盾", col: "IDR/USD", dir: "perUSD" },
];

const r = await fetch(URL);
if (!r.ok) throw new Error("CBC HTTP " + r.status);
const text = (await r.text()).replace(/^﻿/, "");
const lines = text.trim().split(/\r?\n/);
const header = lines[0].split(",").map(h => h.replace(/"/g, "").trim());
const colIdx = {};
for (const c of CUR) {
  colIdx[c.code] = header.findIndex(h => h.includes(c.col));
  if (colIdx[c.code] < 0) throw new Error("找不到欄位 " + c.col);
}

function parseRow(line) {
  return line.split(",").map(v => v.replace(/"/g, "").trim());
}

// 由該日列算出各幣對台幣（中間價）
function twdOf(row, c) {
  const ntdusd = Number(row[colIdx.USD]);
  const v = row[colIdx[c.code]];
  if (v === "-" || v === "" || !Number.isFinite(Number(v))) return null;
  const n = Number(v);
  if (c.dir === "ntd") return ntdusd;
  if (c.dir === "perUSD") return ntdusd / n;
  return ntdusd * n; // usdPer
}

const rows = lines.slice(1).map(parseRow).filter(r => /^\d{8}$/.test(r[0]));
const last = rows[rows.length - 1];
const date = last[0];
const rates = CUR.map(c => ({ code: c.code, name: c.name, twd: twdOf(last, c) })).filter(x => x.twd);

// 近一年歷史（美元、日圓）
const cutoff = String(Number(date.slice(0, 4)) - 1) + date.slice(4);
const hist = { USD: [], JPY: [] };
for (const row of rows) {
  if (row[0] < cutoff) continue;
  const d = row[0].slice(0, 4) + "-" + row[0].slice(4, 6) + "-" + row[0].slice(6, 8);
  const usd = twdOf(row, CUR[0]);
  const jpy = twdOf(row, CUR[1]);
  if (usd) hist.USD.push([d, Number(usd.toFixed(3))]);
  if (jpy) hist.JPY.push([d, Number(jpy.toFixed(4))]);
}

const out = {
  date: date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6, 8),
  source: "中央銀行開放資料「我國與主要貿易對手通貨對美元之匯率」（銀行間成交參考匯率，台灣時間 16:00），非銀行牌告買賣價",
  rates: rates.map(x => ({ ...x, twd: Number(x.twd.toFixed(x.twd < 1 ? 5 : 4)) })),
  hist,
};
writeFileSync(join(ROOT, "site", "data", "fx.js"), "window.DATA_FX=" + JSON.stringify(out) + ";", "utf-8");
console.log("fx.js:", out.date, rates.length, "currencies; hist USD", hist.USD.length, "JPY", hist.JPY.length);

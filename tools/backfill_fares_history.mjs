// 一次性：從 git 歷史裡每天的 data/fares.json 補出 data/fares-history.json，
// 再用最新一份 fares.json 重算低價判斷與走勢，寫回 site/data/fares.js。
// 用法：node tools/backfill_fares_history.mjs（在 repo 根目錄、本機跑；不連 Travelpayouts）
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { addObservation, judge, spark } from "./fares_stats.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf-8", maxBuffer: 1 << 26 });
// updated 是 UTC「YYYY-MM-DD HH:MM」→ 換成台灣日期
const twDay = u => new Date(Date.parse(u.replace(" ", "T") + ":00Z") + 8 * 3600 * 1000).toISOString().slice(0, 10);

const hashes = git("log", "--reverse", "--format=%h", "--", "data/fares.json").trim().split("\n").filter(Boolean);
const hist = {};
for (const h of hashes) {
  const j = JSON.parse(git("show", `${h}:data/fares.json`));
  const day = twDay(j.updated);
  for (const r of j.routes) addObservation(hist, r.dest, day, r.price, (r.depart || "").slice(0, 7));
}

// 最新一份：用「今天以前」的歷史判斷
const cur = JSON.parse(readFileSync(join(ROOT, "data", "fares.json"), "utf-8"));
const day = twDay(cur.updated);
for (const r of cur.routes) {
  Object.assign(r, judge(hist[r.dest], day, r.price, (r.depart || "").slice(0, 7)));
  r.spark = spark(hist[r.dest]);
}
cur.note = "Aviasales 搜尋快取的歷史最低來回價（約 2–7 天內），非即時報價；幣別 TWD。實際價格以訂票網站為準。deal＝本站依每日紀錄判斷的低價（規則見 tools/fares_stats.mjs）。";
writeFileSync(join(ROOT, "data", "fares-history.json"), JSON.stringify(hist), "utf-8");
writeFileSync(join(ROOT, "data", "fares.json"), JSON.stringify(cur, null, 1), "utf-8");
writeFileSync(join(ROOT, "site", "data", "fares.js"), "window.DATA_FARES=" + JSON.stringify(cur) + ";", "utf-8");
console.log(`補了 ${hashes.length} 份快照，${Object.keys(hist).length} 條航線，各 ${Object.values(hist).map(x => x.length).join("/")} 天`);

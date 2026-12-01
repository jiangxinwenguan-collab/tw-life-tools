// 產生 site/data/salary.js：勞保／勞退分級表（抓官方開放資料 CSV）＋健保負擔金額表（官方頁面轉錄）＋費率設定
// 全部出處見 data/來源.md 第 8 節；查證日 2026-12-01
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

async function csv(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " HTTP " + r.status);
  return (await r.text()).replace(/^﻿/, "").trim().split(/\r?\n/).map(l => l.split(","));
}

// 勞保投保薪資分級表（只取一般勞工）：data.gov.tw/dataset/6258
const labor = (await csv("https://apiservice.mol.gov.tw/OdService/download/A17000000J-020014-Uy8"))
  .slice(1).filter(r => r[2] === "一般勞工").map(r => Number(r[5]));
if (labor.length < 10) throw new Error("勞保級距解析失敗");

// 勞退月提繳工資分級表：data.gov.tw/dataset/6274
const pension = (await csv("https://apiservice.mol.gov.tw/OdService/download/A17000000J-020031-PFu"))
  .slice(1).map(r => Number(r[2])).filter(n => Number.isFinite(n) && n > 0);
if (pension.length < 50) throw new Error("勞退級距解析失敗");

// 健保保險費負擔金額表（三）受僱者，115.1.1 生效：[月投保金額, 本人負擔30%, 單位負擔60%(含平均眷口1.56)]
// 轉錄自 https://www.nhi.gov.tw/ch/cp-19418-9eefb-2576-1.html（2026-12-01 瀏覽器讀取原文）
const health = [
  [29500,458,1428],[30300,470,1466],[31800,493,1539],[33300,516,1611],[34800,540,1684],
  [36300,563,1757],[38200,592,1849],[40100,622,1940],[42000,651,2032],[43900,681,2124],
  [45800,710,2216],[48200,748,2332],[50600,785,2449],[53000,822,2565],[55400,859,2681],
  [57800,896,2797],[60800,943,2942],[63800,990,3087],[66800,1036,3233],[69800,1083,3378],
  [72800,1129,3523],[76500,1187,3702],[80200,1244,3881],[83900,1301,4060],[87600,1359,4239],
  [92100,1428,4457],[96600,1498,4675],[101100,1568,4892],[105600,1638,5110],[110100,1708,5328],
  [115500,1791,5589],[120900,1875,5850],[126300,1959,6112],[131700,2043,6373],[137100,2126,6634],
  [142500,2210,6896],[147900,2294,7157],[150000,2327,7259],[156400,2426,7568],[162800,2525,7878],
  [169200,2624,8188],[175600,2724,8497],[182000,2823,8807],[189500,2939,9170],[197000,3055,9533],
  [204500,3172,9896],[212000,3288,10259],[219500,3404,10622],[228200,3539,11043],[236900,3674,11464],
  [245600,3809,11885],[254300,3944,12306],[263000,4079,12727],[273000,4234,13211],[283000,4389,13695],
  [293000,4544,14179],[303000,4700,14663],[313000,4855,15146],
];
if (health.length !== 58) throw new Error("健保表應為 58 級");

const out = {
  version: "民國 115 年（2026）",
  checked: "2026-12-01",
  rates: {
    laborRate: 0.125,      // 勞保普通事故 11.5%（勞保局 0005478 頁）＋就業保險 1%（勞動部 44095 頁，合併計收）
    laborEmployee: 0.2,    // 勞保條例第 15 條：勞工 20%、雇主 70%、政府 10%
    laborEmployer: 0.7,
    pensionEmployer: 0.06, // 勞退條例第 14 條：雇主至少 6%；勞工自願 0–6%（免稅）
    healthRate: 0.0517,    // 健保署負擔金額表附註：110/1/1 起 5.17%；眷口數 0.56（113/1/1 起）
    minWage: 29500,        // 勞動部 2025-09-26 新聞稿，115/1/1 生效
  },
  labor, pension, health,
};
writeFileSync(join(ROOT, "site", "data", "salary.js"), "window.DATA_SALARY=" + JSON.stringify(out) + ";", "utf-8");
console.log("salary.js:", labor.length, "勞保級,", pension.length, "勞退級, 58 健保級");

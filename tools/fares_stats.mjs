// 機票低價判斷（純函式，build_fares.mjs 與測試共用）
// 歷史格式：{ 航線代碼: [[觀察日 YYYY-MM-DD, 價格, 出發月 YYYY-MM], ...] }，每條航線一天一筆
// 判斷方式（2026-12-08 定）：
//   累積 60 筆以上：取近 365 天、同出發月份的紀錄（不足 20 筆就用全部），價格 ≤ 平均 − 2 個標準差 → 「比平常便宜很多」
//     ＊分出發月份是為了避免旺季把平均拉高、淡季天天觸發
//   7～59 筆：比近 30 天（不含今天）最低價還低 → 「近 30 天新低」
//   不足 7 筆：資料太少，不判斷
export const KEEP_DAYS = 400;

export function twDate(ms = Date.now()) {
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

// 把今天的觀察寫進歷史（同一天只留最後一筆），並刪掉太舊的
export function addObservation(hist, dest, day, price, departMonth) {
  const list = (hist[dest] || []).filter(r => r[0] !== day && daysBetween(r[0], day) <= KEEP_DAYS);
  list.push([day, price, departMonth || ""]);
  list.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  hist[dest] = list;
  return hist;
}

export function judge(list, day, price, departMonth) {
  const past = (list || []).filter(r => r[0] < day);
  const n = past.length;
  const last30 = past.filter(r => daysBetween(r[0], day) <= 30).map(r => r[1]);
  const low30 = last30.length ? Math.min(...last30) : null;
  const out = { n, low30, avg: null, sd: null, deal: false, why: "" };
  if (n >= 60) {
    const year = past.filter(r => daysBetween(r[0], day) <= 365);
    let pool = departMonth ? year.filter(r => r[2] && r[2].slice(5, 7) === departMonth.slice(5, 7)) : [];
    if (pool.length < 20) pool = year;
    const ps = pool.map(r => r[1]);
    const avg = ps.reduce((s, x) => s + x, 0) / ps.length;
    const sd = Math.sqrt(ps.reduce((s, x) => s + (x - avg) ** 2, 0) / ps.length);
    out.avg = Math.round(avg);
    out.sd = Math.round(sd);
    if (sd > 0 && price <= avg - 2 * sd) { out.deal = true; out.why = "比平常便宜很多"; }
  } else if (n >= 7 && low30 != null && price < low30) {
    out.deal = true; out.why = "近 30 天新低";
  }
  return out;
}

// 頁面畫走勢用：近 60 筆價格
export function spark(list) {
  return (list || []).slice(-60).map(r => r[1]);
}

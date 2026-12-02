// 航空促銷抓取：只收「事實」（標題、航線、期限、連結），輸出 data/promos.json 與 site/data/promos.js
// 用法：node fetch.mjs            正式抓取
//       node fetch.mjs --dump    另存四家 JS 渲染頁的 HTML 到 dump/ 供分析
import { chromium } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const DUMP = process.argv.includes("--dump");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const results = [];   // {airline, items:[{title,url,deadline?,note?}]} 或 {airline, error}
const dumpDir = join(HERE, "dump");
if (DUMP) mkdirSync(dumpDir, { recursive: true });

async function fetchText(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "zh-TW,zh;q=0.9" } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return await r.text();
}

function clean(s) {
  return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

// ── 1. AirAsia（SSR：卡片 aria-label 就有標題與價格） ──
async function airasia() {
  const url = "https://www.airasia.com/promotions/tw/zh/";
  const html = await fetchText(url);
  const items = [];
  for (const m of html.matchAll(/aria-label="([^"]{10,200})"/g)) {
    const t = m[1].replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "").replace(/\s+/g, " ").trim();
    if (!/[⇄折]|預訂/.test(t)) continue;           // 只留促銷卡
    if (/Actionable|Menu|Skip/.test(t)) continue;
    const title = t.replace(/ at ([\d,]+) T W D ?$/, (_, p) => `（${p} TWD 起）`);
    if (!items.some(i => i.title === title)) items.push({ title, url });
  }
  if (!items.length) throw new Error("頁面抓到了但沒解析出促銷卡（版面可能改了）");
  return items.slice(0, 12);
}

// ── 2. 星宇（SSR：member-specialoffers 的 h2 標題） ──
async function starlux() {
  const url = "https://www.starlux-airlines.com/flights/zh-tw/member-specialoffers";
  const html = await fetchText(url);
  const items = [];
  for (const m of html.matchAll(/<h2[^>]*><strong[^>]*>(?:<a[^>]*><\/a>)?([^<]{6,80})<\/strong><\/h2>/g)) {
    const title = clean(m[1]);
    if (/專區】?$/.test(title) || title.startsWith("【")) continue; // 頁首區塊標題不是活動
    if (!items.some(i => i.title === title)) items.push({ title, url });
  }
  if (!items.length) throw new Error("沒解析出活動標題（版面可能改了）");
  return items.slice(0, 12);
}

// ── 3. 華航小花GO（SSR：ci-go-card 卡片） ──
async function cal() {
  const url = "https://flights.china-airlines.com/zh-tw/limited-time_seats_sale";
  const html = await fetchText(url);
  const items = [];
  const cardRe = /data-expire="([^"]+)"[^>]*>[\s\S]{0,4000}?ci-go-region[^>]*>([^<]+)<[\s\S]{0,2000}?ci-go-airport[^>]*>([A-Z]{3})<\/span> <small[^>]*>([^<]+)<[\s\S]{0,600}?ci-go-airport[^>]*>([A-Z]{3})<\/span> <small[^>]*>([^<]+)</g;
  for (const m of html.matchAll(cardRe)) {
    const [, expire, region, a1, c1, a2, c2] = m.map(x => (x || "").trim());
    const item = {
      title: `${region}：${c1}（${a1}）⇄ ${c2}（${a2}）限時優惠`,
      url,
      deadline: expire.slice(0, 10),
    };
    if (!items.some(i => i.title === item.title && i.deadline === item.deadline)) items.push(item);
  }
  if (!items.length) throw new Error("沒解析出小花GO卡片（版面可能改了）");
  return items.slice(0, 12);
}

// ── 3b. 華航活動頁總覽（sitemap 列出的促銷活動頁，逐頁抓標題與效期） ──
async function calActivities() {
  const xml = await fetchText("https://flights.china-airlines.com/zh-tw/sitemap.xml");
  const slugs = [];
  for (const m of xml.matchAll(/<loc>(https:\/\/flights\.china-airlines\.com\/zh-tw\/[^<]+)<\/loc>/g)) {
    const u = m[1];
    // 排除：機票航線頁（上萬頁）、sitemap 導覽頁、首頁、已另抓的小花GO、非促銷的服務頁
    if (/flight-deals|flights-from|flights-to|\/sitemap\/|\/flights$|\/zh-tw\/?$|limited-time_seats_sale|travel-insurance/.test(u)) continue;
    slugs.push(u);
  }
  if (!slugs.length) throw new Error("sitemap 沒解析出活動頁（格式可能改了）");
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, "/");
  const items = [];
  for (const url of slugs.slice(0, 40)) {
    try {
      const html = await fetchText(url);
      const tm = html.match(/<title>([^<]{4,80})<\/title>/);
      if (!tm) continue;
      const title = clean(tm[1]).replace(/[｜|].*華航.*$/, "").trim();
      if (!title || /^TWN_/.test(title)) continue;      // 內部代號當標題的頁跳過
      // 頁內最大日期＝活動（或適用旅遊）期間的結束日；已過期就不列
      const dates = [...html.matchAll(/20\d{2}[./年]\s?\d{1,2}[./月]\s?\d{1,2}/g)]
        .map(d => d[0].replace(/[年月]/g, "/").replace(/\./g, "/").replace(/\s/g, ""))
        .map(d => d.split("/").map((p, i) => i ? p.padStart(2, "0") : p).join("/"));
      const maxDate = dates.length ? dates.reduce((a, b) => a > b ? a : b) : "";
      if (maxDate && maxDate < today) continue;
      // 網址 slug 裡的日期（如 tpe_20261116_）當「上架日」排序用；沒有就 0
      const sm = url.match(/(20\d{6})/);
      items.push({ title, url, _slugDate: sm ? sm[1] : "0", ...(maxDate ? { deadline: maxDate.replace(/\//g, "-") } : {}) });
    } catch { /* 單頁失敗不擋整批 */ }
  }
  if (!items.length) throw new Error("活動頁都抓不到標題（版面可能改了）");
  items.sort((a, b) => b._slugDate.localeCompare(a._slugDate));   // 新活動在前
  for (const i of items) delete i._slugDate;
  return items.slice(0, 12);
}

// ── 3c. 國泰航空（首頁 SSR 內嵌 JSON 的 hero banner，含促銷標題/說明/截止） ──
async function cathay() {
  const url = "https://www.cathaypacific.com/cx/zh_TW.html";
  const html = await fetchText(url);
  const items = [];
  for (const m of html.matchAll(/"heroBannerDescription"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    // 同一物件裡 bannerTitle / bannerTargetUrl / salesEndDateTime 都在 description 前面，往前找才不會撈到隔壁張
    const win = html.slice(Math.max(0, m.index - 1500), m.index);
    const g = key => {
      const all = [...win.matchAll(new RegExp('"' + key + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"', "g"))];
      if (!all.length) return "";
      const raw = all[all.length - 1][1];                     // 取最近的一個
      try { return clean(JSON.parse('"' + raw + '"')); } catch { return clean(raw); }
    };
    const title = g("bannerTitle");
    let desc = m[1];
    try { desc = clean(JSON.parse('"' + desc + '"')); } catch { desc = clean(desc); }
    const link = g("bannerTargetUrl") || url;
    const end = g("salesEndDateTime");
    if (!title) continue;
    const blob = title + " " + desc;
    if (!/機票|票價|航點|航線|訂票/.test(blob)) continue;   // 只留機票相關
    if (/里數|會員|禮券|貴賓室|購物/.test(blob)) continue;  // 排除里程與週邊活動
    const item = {
      title: desc ? `${title}：${desc.slice(0, 60)}` : title,
      url: link,
      ...(/^20\d{2}-\d{2}-\d{2}/.test(end) ? { deadline: end.slice(0, 10) } : {}),
    };
    if (!items.some(i => i.title === item.title)) items.push(item);
  }
  if (!items.length) throw new Error("首頁沒解析出機票類 hero banner（版面可能改了）");
  return items.slice(0, 8);
}

// ── 4–7. 要瀏覽器渲染的四家 ──
async function withPage(browser, url, fn, dumpName) {
  const page = await browser.newPage({ userAgent: UA, locale: "zh-TW" });
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    if (DUMP) writeFileSync(join(dumpDir, dumpName + ".html"), await page.content());
    return await fn(page);
  } finally {
    await page.close();
  }
}

// 虎航：最新消息列表（含促銷公告）
async function tigerair(browser) {
  return withPage(browser, "https://www.tigerairtw.com/zh-TW/news", async page => {
    const items = await page.$$eval('a[href*="/news/"]', as => as.map(a => ({
      title: a.textContent.replace(/\s+/g, " ").trim(),
      url: a.href,
    })));
    const all = items.filter(i => i.title.length > 6 && !i.url.endsWith("/news"));
    if (!all.length) throw new Error("消息列表沒解析出項目");
    const promo = all.filter(i => /促銷|優惠|開賣|航線|旅展|折|加開|套票|早鳥/.test(i.title));
    if (promo.length) return promo.slice(0, 10);
    return { items: all.slice(0, 5), note: "本期最新消息沒有促銷類公告，先列最新 5 則" };
  }, "tigerair");
}

// 越捷：zh-TW 版沒有穩定的促銷列表頁（舊網址已 404，首頁無促銷入口），列入 MANUAL。
// 樂桃、捷星：網站會辨識並拒絕自動化瀏覽器。不做偵測繞過（屬破解機器人偵測），列入 MANUAL 人工連結。

// ── 主流程 ──
const AIRLINES = [
  { key: "airasia", name: "AirAsia", home: "https://www.airasia.com/promotions/tw/zh/", fn: airasia },
  { key: "starlux", name: "星宇航空", home: "https://www.starlux-airlines.com/flights/zh-tw/member-specialoffers", fn: starlux },
  { key: "cal", name: "中華航空（小花GO）", home: "https://flights.china-airlines.com/zh-tw/limited-time_seats_sale", fn: cal },
  { key: "cal2", name: "華航活動總覽", home: "https://flights.china-airlines.com/zh-tw/flights", fn: calActivities },
  { key: "cathay", name: "國泰航空", home: "https://www.cathaypacific.com/cx/zh_TW.html", fn: cathay },
  { key: "tigerair", name: "台灣虎航（最新消息）", home: "https://www.tigerairtw.com/zh-TW/news", fn: tigerair, browser: true },
];

// 自動抓不到的五家：不繞過偵測、不硬掰，只放官網連結，人工維護
const MANUAL = [
  { key: "vietjet", name: "越捷航空", home: "https://www.vietjetair.com/zh-TW", manual: true },
  { key: "peach", name: "樂桃航空", home: "https://www.flypeach.com/tw", manual: true },
  { key: "jetstar", name: "捷星航空", home: "https://www.jetstar.com/tw/zh/deals", manual: true },
  { key: "eva", name: "長榮航空", home: "https://www.evaair.com/zh-tw/plan-and-book/special-offers/promotions/", manual: true },
  { key: "scoot", name: "酷航", home: "https://www.flyscoot.com/zhtw", manual: true },
];

const browser = await chromium.launch();
for (const a of AIRLINES) {
  try {
    const r = await (a.browser ? a.fn(browser) : a.fn());
    const items = Array.isArray(r) ? r : r.items;
    const note = Array.isArray(r) ? undefined : r.note;
    results.push({ key: a.key, name: a.name, home: a.home, items, ...(note ? { note } : {}) });
    console.log(`[ok] ${a.name}: ${items.length} 筆${note ? "（" + note + "）" : ""}`);
  } catch (e) {
    results.push({ key: a.key, name: a.name, home: a.home, error: String(e.message || e) });
    console.log(`[fail] ${a.name}: ${e.message || e}`);
  }
}
await browser.close();
for (const m of MANUAL) results.push({ key: m.key, name: m.name, home: m.home, manual: true });

const out = {
  fetched_at: new Date().toISOString().slice(0, 16).replace("T", " "),
  source: "各航空公司官網公開促銷頁，標題為轉述；詳情與價格以官網為準",
  airlines: results,
};
writeFileSync(join(ROOT, "data", "promos.json"), JSON.stringify(out, null, 1), "utf-8");
writeFileSync(join(ROOT, "site", "data", "promos.js"), "window.DATA_PROMOS=" + JSON.stringify(out) + ";", "utf-8");
console.log("written: data/promos.json, site/data/promos.js");

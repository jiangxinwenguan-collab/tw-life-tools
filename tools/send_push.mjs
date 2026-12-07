// 每日推播：使用者收藏的活動（end 在今天～2 天後、狀態不是 been）快結束時，用 FCM 推一則給他
// 需要環境變數 FIREBASE_SA（服務帳戶 JSON 字串）；沒有就略過（exit 0）
// 用法：node tools/send_push.mjs            （正式：讀 Firestore users、送 FCM）
//       node tools/send_push.mjs --dry 檔案.json   （不連網，讀本機 JSON 陣列模擬 users，只印出會送什麼）
//   dry 檔案格式：[ { "uid": "u1", "push": { "token": "t", "on": true }, "prefs": { "jdxs_wanted_v1": { "v": "{\"items\":[...]}", "t": 0 } } } ]
// 沒驗證：Firestore 與 FCM 的真實回應（沒有金鑰、沒實跑）；FCM 錯誤碼判斷依官方文件 UNREGISTERED / INVALID_ARGUMENT / 404。
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";

const LINK = "https://jiangxinwenguan-collab.github.io/tw-life-tools/wanted.html";
const ICON = "https://jiangxinwenguan-collab.github.io/tw-life-tools/icons/icon-192.png";
const TITLE = "收藏的活動快結束了";
const DAYS_AHEAD = 2;

// ---------- 判斷哪些項目快結束（台灣時間） ----------
function twToday() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }
function addDays(ymd, n) { const d = new Date(ymd + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

function endingItems(user, today) {
  const raw = user?.prefs?.jdxs_wanted_v1?.v;
  if (!raw) return [];
  let items;
  try { items = JSON.parse(raw).items; } catch { return []; }
  if (!Array.isArray(items)) return [];
  const last = addDays(today, DAYS_AHEAD);
  return items.filter(x => x && x.status !== "been" && typeof x.end === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.end) && x.end >= today && x.end <= last);
}
function buildBody(list) {
  const names = list.slice(0, 3).map(x => String(x.name || "活動")).join("、");
  return list.length > 3 ? `${names} 等 ${list.length} 個` : names;
}

// ---------- Firestore typed value → 一般物件 ----------
function fromValue(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  if ("mapValue" in v) return fromFields(v.mapValue.fields);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fromValue);
  return null;
}
function fromFields(f) { const o = {}; for (const k of Object.keys(f || {})) o[k] = fromValue(f[k]); return o; }

// ---------- Google 驗證 ----------
const b64u = b => Buffer.from(b).toString("base64url");
async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const sig = createSign("RSA-SHA256").update(head + "." + claim).sign(sa.private_key).toString("base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error("換 access token 失敗 HTTP " + r.status);
  return (await r.json()).access_token;
}

async function listUsers(pid, at) {
  const out = [];
  let pageToken = "";
  do {
    const url = `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents/users?pageSize=300` + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
    const r = await fetch(url, { headers: { authorization: "Bearer " + at }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error("讀 Firestore users 失敗 HTTP " + r.status);
    const j = await r.json();
    for (const d of j.documents || []) out.push({ uid: String(d.name).split("/").pop(), ...fromFields(d.fields) });
    pageToken = j.nextPageToken || "";
  } while (pageToken);
  return out;
}

async function disablePush(pid, at, uid) {
  const url = `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents/users/${encodeURIComponent(uid)}?updateMask.fieldPaths=push.on`;
  const r = await fetch(url, {
    method: "PATCH", headers: { authorization: "Bearer " + at, "content-type": "application/json" },
    body: JSON.stringify({ fields: { push: { mapValue: { fields: { on: { booleanValue: false } } } } } }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error("關閉 push.on 失敗 HTTP " + r.status);
}

function message(token, body) {
  return { message: { token, webpush: { notification: { title: TITLE, body, icon: ICON }, data: { link: LINK }, fcm_options: { link: LINK } } } };
}

async function sendFcm(pid, at, token, body) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${pid}/messages:send`, {
    method: "POST", headers: { authorization: "Bearer " + at, "content-type": "application/json" },
    body: JSON.stringify(message(token, body)), signal: AbortSignal.timeout(30000),
  });
  if (r.ok) return { ok: true };
  const text = await r.text();
  const dead = r.status === 404 || /UNREGISTERED/.test(text);   // INVALID_ARGUMENT 可能是訊息格式錯，不關使用者的通知
  return { ok: false, status: r.status, dead, text: text.slice(0, 200) };
}

// ---------- 主流程 ----------
const args = process.argv.slice(2);
const dry = args[0] === "--dry";
const today = twToday();

if (dry) {
  if (!args[1]) { console.log("用法：--dry 檔案.json"); process.exit(1); }
  const users = JSON.parse(readFileSync(args[1], "utf-8"));
  let withToken = 0, would = 0;
  for (const u of users) {
    if (!u.push?.token || u.push.on === false || u.push.on == null) continue;
    withToken++;
    const list = endingItems(u, today);
    if (!list.length) continue;
    would++;
    console.log(`[dry] ${u.uid} → ${TITLE}｜${buildBody(list)}｜點開 ${LINK}`);
  }
  console.log(`[dry] 今天(台灣) ${today}；使用者 ${users.length}、有 token 且開啟 ${withToken}、會送出 ${would}`);
  process.exit(0);
}

const saRaw = process.env.FIREBASE_SA;
if (!saRaw) { console.log("沒有 FIREBASE_SA，略過推播"); process.exit(0); }

let sa;
try { sa = JSON.parse(saRaw); } catch { console.log("FIREBASE_SA 不是合法 JSON，略過推播"); process.exit(0); }
const pid = sa.project_id;
if (!sa.client_email || !sa.private_key || !pid) { console.log("FIREBASE_SA 缺 client_email / private_key / project_id，略過推播"); process.exit(0); }

let at, users;
try {
  at = await getAccessToken(sa);
  users = await listUsers(pid, at);
} catch (e) { console.log("推播前置失敗：" + e.message); process.exit(1); }

let withToken = 0, sent = 0, failed = 0;
for (const u of users) {
  try {
    if (!u.push?.token || u.push.on !== true) continue;
    withToken++;
    const list = endingItems(u, today);
    if (!list.length) continue;
    const res = await sendFcm(pid, at, u.push.token, buildBody(list));
    if (res.ok) { sent++; continue; }
    failed++;
    console.log(`使用者 ${u.uid} 送出失敗 HTTP ${res.status}${res.dead ? "（token 失效，關閉推播）" : ""}`);
    if (res.dead) await disablePush(pid, at, u.uid);
  } catch (e) { failed++; console.log(`使用者 ${u.uid} 例外：${e.message}`); }
}
console.log(`推播完成：使用者 ${users.length}、有 token 且開啟 ${withToken}、送出 ${sent}、失敗 ${failed}`);

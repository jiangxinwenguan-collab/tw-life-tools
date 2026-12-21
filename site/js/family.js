/* 家人共用：Google 登入 + Firestore 即時同步。
   共用待辦全家可見；個人待辦只有本人與管理者可見（由 firestore.rules 強制）。 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut,
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, deleteField,
  collection, addDoc, query, where, onSnapshot, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

// 被預載（prerender）時不登入、不連線，等使用者真的切過來
if (document.prerendering) await new Promise(r => document.addEventListener("prerenderingchange", r, { once: true }));

const app = initializeApp(window.FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const status = t => { $("#fb-status").textContent = t; };
const show = id => {
  for (const s of ["sec-login", "sec-nofam", "sec-fam"]) $("#" + s).hidden = (s !== id);
};

let me = null;          // firebase user
let famId = null;
let famData = null;
let unsubs = [];        // onSnapshot 取消函式
const stop = () => { unsubs.forEach(u => u()); unsubs = []; };

/* ---------- 登入狀態 ---------- */
onAuthStateChanged(auth, async user => {
  stop();
  me = user;
  if (!user) { show("sec-login"); status("還沒登入。"); return; }
  status(`已登入：${user.displayName || user.email}`);
  try {
    const u = await getDoc(doc(db, "users", user.uid));
    famId = u.exists() ? u.data().famId : null;
  } catch (e) { famId = null; }
  if (!famId) { show("sec-nofam"); return; }
  await enterFamily();
});

$("#btn-login").addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) {
    status("登入沒有完成：" + (e.code === "auth/popup-closed-by-user" ? "視窗被關掉了，再按一次就好。" : e.message));
  }
});
$("#btn-logout").addEventListener("click", () => signOut(auth));

/* ---------- 建立 / 加入 ---------- */
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // 去掉易混淆字
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => CODE_CHARS[b % CODE_CHARS.length]).join("");

// 送出期間鎖住該表單的送出按鈕，避免快速按兩下重複送出
async function guarded(form, fn) {
  if (form.dataset.busy) return;
  const btn = form.querySelector('[type="submit"]');
  form.dataset.busy = "1";
  if (btn) btn.disabled = true;
  try { await fn(); }
  finally { delete form.dataset.busy; if (btn) btn.disabled = false; }
}

$("#f-create").addEventListener("submit", e => {
  e.preventDefault();
  guarded(e.currentTarget, createFamily);
});
async function createFamily() {
  const name = $("#create-name").value.trim();
  if (!name || !me) return;
  const code = newCode();
  try {
    await setDoc(doc(db, "families", code), {
      name,
      adminUid: me.uid,
      members: { [me.uid]: { name: me.displayName || me.email || "成員", joined: Date.now() } },
      created: Date.now(),
    });
    await setDoc(doc(db, "users", me.uid), { famId: code }, { merge: true });
    famId = code;
    await enterFamily();
  } catch (err) { status("建立失敗：" + err.message); }
}

$("#f-join").addEventListener("submit", e => {
  e.preventDefault();
  guarded(e.currentTarget, joinFamily);
});
async function joinFamily() {
  const code = $("#join-code").value.trim().toUpperCase();
  if (!code || !me) return;
  try {
    const f = await getDoc(doc(db, "families", code));
    if (!f.exists()) { status("找不到這個代碼的家庭，確認一下 8 碼有沒有抄對。"); return; }
    await updateDoc(doc(db, "families", code), {
      ["members." + me.uid]: { name: me.displayName || me.email || "成員", joined: Date.now() },
    });
    await setDoc(doc(db, "users", me.uid), { famId: code }, { merge: true });
    famId = code;
    await enterFamily();
  } catch (err) { status("加入失敗：" + err.message); }
}

/* ---------- 家庭畫面 ---------- */
async function enterFamily() {
  stop();
  const famRef = doc(db, "families", famId);
  unsubs.push(onSnapshot(famRef, snap => {
    if (!snap.exists()) { leaveLocal(); return; }
    famData = snap.data();
    // 被管理者移除時：成員名單裡沒有自己 → 回到建立/加入
    if (!famData.members || !famData.members[me.uid]) { leaveLocal(); return; }
    renderFamily();
  }, err => { status("讀取家庭失敗：" + err.message); }));

  const todos = collection(db, "families", famId, "todos");
  const isAdmin0 = await getDoc(famRef).then(s => s.exists() && s.data().adminUid === me.uid).catch(() => false);
  if (isAdmin0) {
    unsubs.push(onSnapshot(todos, snap => renderTodos(snap), err => status("讀取待辦失敗：" + err.message)));
  } else {
    // 一般成員：共用的一條訂閱、自己的一條訂閱（規則只放行這兩種查詢）
    const bucket = { shared: [], mine: [] };
    unsubs.push(onSnapshot(query(todos, where("scope", "==", "shared")), snap => {
      bucket.shared = snap.docs;
      renderBuckets(bucket);
    }, err => status("讀取共用清單失敗：" + err.message)));
    unsubs.push(onSnapshot(query(todos, where("owner", "==", me.uid)), snap => {
      bucket.mine = snap.docs;
      renderBuckets(bucket);
    }, err => status("讀取個人待辦失敗：" + err.message)));
  }
  show("sec-fam");
}

function leaveLocal() {
  stop();
  famId = null; famData = null;
  $("#sec-admin").hidden = true;
  show("sec-nofam");
  status(`已登入：${me.displayName || me.email}（目前不在任何家庭）`);
}

function renderFamily() {
  $("#fam-name").textContent = famData.name;
  $("#fam-code").textContent = "家庭代碼 " + famId;
  const names = Object.values(famData.members).map(m => m.name);
  const adminName = (famData.members[famData.adminUid] || {}).name || "管理者";
  $("#fam-members").textContent = `成員 ${names.length} 人：` + names.join("、");
  const amAdmin = famData.adminUid === me.uid;
  $("#admin-note").textContent = amAdmin
    ? `你是管理者：所有成員的個人待辦你都看得到，成員的畫面上也會標明這件事。把家庭代碼傳給家人，他們登入後輸入代碼就能加入。`
    : `提醒：管理者（${adminName}）看得到你在這裡建的所有待辦，包括個人的。`;
  $("#sec-admin").hidden = !amAdmin;
}

function todoHtml(d, t) {
  return `<li class="todo-item">
    <input type="checkbox" data-done="${esc(d.id)}" ${t.done ? "checked" : ""} aria-label="完成">
    <span style="flex:1;overflow-wrap:anywhere;${t.done ? "text-decoration:line-through;color:var(--color-muted)" : ""}">${esc(t.text)}
      ${t.scope === "shared" ? `<small class="tagchip">共用</small>` : ""}
      <small style="color:var(--color-muted)">${esc(ownerName(t.owner))}</small></span>
    <button type="button" class="todo-del" data-del="${esc(d.id)}" data-text="${esc(t.text)}" data-shared="${t.scope === "shared" ? "1" : ""}" aria-label="刪除">✕</button>
  </li>`;
}
const ownerName = uid => ((famData && famData.members && famData.members[uid]) || {}).name || "";
const byCreated = (a, b) => (a.data().created || 0) > (b.data().created || 0) ? -1 : 1;

function renderBuckets(bucket) {
  const sharedDocs = [...bucket.shared].sort(byCreated);
  const mineP = bucket.mine.filter(d => d.data().scope === "personal").sort(byCreated);
  $("#shared-list").innerHTML = sharedDocs.length ? sharedDocs.map(d => todoHtml(d, d.data())).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">還沒有共用待辦。</li>';
  $("#personal-list").innerHTML = mineP.length ? mineP.map(d => todoHtml(d, d.data())).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">還沒有個人待辦。</li>';
}

function renderTodos(snap) {   // 管理者：一次拿到全部
  const docs = [...snap.docs].sort(byCreated);
  const shared = docs.filter(d => d.data().scope === "shared");
  const mine = docs.filter(d => d.data().scope === "personal" && d.data().owner === me.uid);
  $("#shared-list").innerHTML = shared.length ? shared.map(d => todoHtml(d, d.data())).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">還沒有共用待辦。</li>';
  $("#personal-list").innerHTML = mine.length ? mine.map(d => todoHtml(d, d.data())).join("")
    : '<li class="result-note" style="padding:var(--space-2xs) 0">還沒有個人待辦。</li>';
  // 後台：每位成員（含自己）的個人待辦與完成數
  const pers = docs.filter(d => d.data().scope === "personal");
  const uids = Object.keys(famData ? famData.members : {});
  $("#admin-board").innerHTML = uids.map(uid => {
    const list = pers.filter(d => d.data().owner === uid);
    const doneN = list.filter(d => d.data().done).length;
    return `<h3 style="margin-bottom:var(--space-2xs)">${esc(ownerName(uid))} <small class="result-note num">${doneN}/${list.length} 完成</small></h3>
      <ul class="todo-list" style="max-width:48rem">${list.length ? list.map(d => todoHtml(d, d.data())).join("")
        : '<li class="result-note" style="padding:var(--space-2xs) 0">沒有個人待辦。</li>'}</ul>`;
  }).join("");
}

/* ---------- 新增 / 勾選 / 刪除 ---------- */
async function addTodo(scope, inputSel) {
  const text = $(inputSel).value.trim();
  if (!text || !me || !famId) return;
  try {
    await addDoc(collection(db, "families", famId, "todos"), {
      text, scope, owner: me.uid, done: false, created: Date.now(), ts: serverTimestamp(),
    });
    $(inputSel).value = "";
  } catch (err) { status("新增失敗：" + err.message); }
}
$("#f-shared").addEventListener("submit", e => { e.preventDefault(); guarded(e.currentTarget, () => addTodo("shared", "#shared-text")); });
$("#f-personal").addEventListener("submit", e => { e.preventDefault(); guarded(e.currentTarget, () => addTodo("personal", "#personal-text")); });

document.addEventListener("click", async e => {
  const del = e.target.closest("[data-del]");
  if (del && famId) {
    if (!confirm("刪除「" + (del.dataset.text || "這筆待辦") + "」？無法復原。" + (del.dataset.shared ? "全家都會少這一筆。" : ""))) return;
    try { await deleteDoc(doc(db, "families", famId, "todos", del.dataset.del)); }
    catch (err) { status("刪除失敗：" + err.message); }
  }
});
document.addEventListener("change", async e => {
  const chk = e.target.closest("[data-done]");
  if (chk && famId) {
    try { await updateDoc(doc(db, "families", famId, "todos", chk.dataset.done), { done: chk.checked }); }
    catch (err) { status("更新失敗：" + err.message); }
  }
});

/* ---------- 代碼與退出 ---------- */
$("#btn-copy-code").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(famId); status("家庭代碼已複製，貼給家人吧。"); }
  catch (e) { status("複製不了，代碼是：" + famId); }
});
$("#btn-leave").addEventListener("click", async () => {
  if (!famId || !me) return;
  if (famData && famData.adminUid === me.uid) {
    status("你是管理者，不能直接退出（家人會進不來）。要解散請先把資料處理好再說。");
    return;
  }
  if (!confirm("退出後看不到這個家庭的共用清單（無法復原，個人待辦也留在家庭裡給管理者）。確定退出？")) return;
  try {
    await updateDoc(doc(db, "families", famId), { ["members." + me.uid]: deleteField() });
    await setDoc(doc(db, "users", me.uid), { famId: null }, { merge: true });
    leaveLocal();
  } catch (err) { status("退出失敗：" + err.message); }
});

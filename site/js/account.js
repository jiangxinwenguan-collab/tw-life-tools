/* 帳號同步（選用）：Google 登入後，把個人設定與收藏存到自己的 Firestore users/{uid}.prefs，換裝置也在。
   - 不登入照常用（全部還是存在這台的 localStorage）。
   - 同步哪些：SYNC 清單。一個 key 一整包，比「最後修改時間」，新的贏。
   - 有登入過才載 Firebase（tabbar.js 每頁注入這支）；被預載（prerender）時等真的切過來才連線。
   - 安全規則：users/{uid} 只有本人讀寫（repo 根目錄 firestore.rules，已存在的規則，不用改）。 */
(function () {
  "use strict";
  if (window.JDXS_ACCT) return;
  var SDK = "https://www.gstatic.com/firebasejs/12.6.0/";
  var SYNC = {
    jdxs_home_v1: "首頁版面", jdxs_tabs_v1: "分頁釘選", jdxs_events_filter_v2: "活動篩選",
    jdxs_kids_v1: "親子出遊篩選", jdxs_wanted_v1: "待去清單與收藏",
  };
  var META = "jdxs_sync_meta", ACCT = "jdxs_acct_v1";
  var ls = window.localStorage;
  var rawSet = Storage.prototype.setItem;
  var getJ = function (k, d) { try { return JSON.parse(ls.getItem(k)) || d; } catch (e) { return d; } };
  var putRaw = function (k, v) { try { rawSet.call(ls, k, v); } catch (e) {} };
  var acct = getJ(ACCT, {});
  var fb = null, loading = null, me = null, pushTimer = null, applying = false, statusText = "";

  // 記下本機每個同步 key 的修改時間；登入中就排程上傳
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === ls && !applying && SYNC[k]) {
      var m = getJ(META, {}); m[k] = Date.now(); putRaw(META, JSON.stringify(m));
      if (me) schedulePush();
    }
  };

  function load() {
    if (fb) return Promise.resolve(fb);
    if (loading) return loading;
    if (!window.FIREBASE_CONFIG) {
      loading = new Promise(function (ok, bad) {
        var s = document.createElement("script");
        s.src = "js/firebase-config.js"; s.onload = ok; s.onerror = function () { bad(new Error("缺少 Firebase 設定檔")); };
        document.head.appendChild(s);
      }).then(start);
    } else loading = start();
    loading.catch(function () { loading = null; });
    return loading;
  }
  function start() {
    return Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-firestore.js")])
      .then(function (m) {
        // 用獨立名稱的 app，不跟家人共用、旅伴共編的預設 app 互撞（各自登入狀態）
        var app = m[0].getApps().some(function (a) { return a.name === "acct"; }) ? m[0].getApp("acct") : m[0].initializeApp(window.FIREBASE_CONFIG, "acct");
        fb = { auth: m[1].getAuth(app), db: m[2].getFirestore(app), fa: m[1], fs: m[2] };
        fb.fa.getRedirectResult(fb.auth).catch(function (e) { say("登入沒有完成：" + msg(e)); });
        fb.fa.onAuthStateChanged(fb.auth, function (u) {
          me = u;
          if (u) {
            acct = { on: true, name: u.displayName || u.email || "" };
            putRaw(ACCT, JSON.stringify(acct));
            pull();
          } else {
            if (acct.on) { acct = {}; putRaw(ACCT, "{}"); say("已登出，設定只存在這台。"); }
          }
          draw();
        });
        return fb;
      });
  }
  function msg(e) {
    var c = (e && e.code) || "";
    if (c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request") return "登入視窗被關掉了。";
    if (c === "auth/network-request-failed") return "網路連不上，晚點再試。";
    if (c === "permission-denied") return "沒有權限（安全規則擋下）。";
    return (e && e.message) || String(e);
  }
  function say(t) { statusText = t; draw(); }

  // 拉雲端：雲端比較新的 key 寫回本機；本機比較新的推上去
  function pull() {
    var ref = fb.fs.doc(fb.db, "users", me.uid);
    fb.fs.getDoc(ref).then(function (snap) {
      var prefs = (snap.exists() && snap.data().prefs) || {};
      var meta = getJ(META, {}), changed = [], needPush = false;
      Object.keys(SYNC).forEach(function (k) {
        var r = prefs[k], lt = meta[k] || 0;
        if (r && typeof r.v === "string" && (r.t || 0) > lt) {
          if (ls.getItem(k) !== r.v) { applying = true; putRaw(k, r.v); applying = false; changed.push(SYNC[k]); }
          meta[k] = r.t;
        } else if (ls.getItem(k) != null && (!r || lt > (r.t || 0))) needPush = true;
      });
      putRaw(META, JSON.stringify(meta));
      if (needPush) push();
      if (changed.length) {
        // 同一頁 10 秒內只重載一次，避免來回
        var key = "jdxs_acct_reload", last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last > 10000) { sessionStorage.setItem(key, String(Date.now())); location.reload(); return; }
      }
      say("已同步：" + Object.values(SYNC).join("、") + "。");
    }).catch(function (e) { say("同步失敗：" + msg(e)); });
  }
  function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(push, 1500); }
  function push() {
    if (!me || !fb) return;
    var meta = getJ(META, {}), prefs = {};
    Object.keys(SYNC).forEach(function (k) {
      var v = ls.getItem(k);
      if (v != null) prefs[k] = { v: v, t: meta[k] || Date.now() };
    });
    fb.fs.setDoc(fb.fs.doc(fb.db, "users", me.uid), { prefs: prefs }, { merge: true })
      .then(function () { say("已同步到帳號。"); })
      .catch(function (e) { say("上傳失敗：" + msg(e)); });
  }

  function login() {
    say("連線中…");
    load().then(function () {
      return fb.fa.signInWithPopup(fb.auth, new fb.fa.GoogleAuthProvider());
    }).catch(function (e) {
      if (e && e.code === "auth/popup-blocked") {
        say("這裡擋彈出視窗，改用整頁跳轉登入…");
        acct = { on: true }; putRaw(ACCT, JSON.stringify(acct));   // 跳回來時才會載 Firebase 收尾
        return fb.fa.signInWithRedirect(fb.auth, new fb.fa.GoogleAuthProvider()).catch(function (e2) { say("登入沒有完成：" + msg(e2)); });
      }
      say(e && e.message === "缺少 Firebase 設定檔" ? "登入元件載入失敗（可能沒網路）。" : "登入沒有完成：" + msg(e));
    });
  }
  function logout() {
    acct = {}; putRaw(ACCT, "{}");
    if (fb) fb.fa.signOut(fb.auth).catch(function (e) { say("登出失敗：" + msg(e)); });
    else draw();
  }

  // 更多頁的帳號區塊（#acct-box）
  function draw() {
    var box = document.getElementById("acct-box");
    if (!box) return;
    var st = box.querySelector("[data-acct-status]"), inB = box.querySelector("[data-acct-in]"), outB = box.querySelector("[data-acct-out]");
    var who = me ? (me.displayName || me.email || "已登入") : "";
    st.textContent = me ? ("已登入：" + who + "。" + (statusText ? statusText : "")) : (statusText || "還沒登入：設定只存在這台。");
    inB.hidden = !!me; outB.hidden = !me;
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-acct-in]")) login();
    else if (e.target.closest("[data-acct-out]")) logout();
  });

  function boot() {
    draw();
    if (acct.on) load().catch(function (e) { say("登入元件載入失敗（可能沒網路）：" + msg(e)); });
  }
  if (document.prerendering) document.addEventListener("prerenderingchange", boot, { once: true });
  else boot();

  window.JDXS_ACCT = { push: push, keys: SYNC };
})();

/* 帳號：全站要 Google 登入才能用（使用者 2026-12-07 選「強制登入」；資料來源與授權頁除外）。
   登入後，把個人設定與收藏存到自己的 Firestore users/{uid}.prefs，換裝置也在。
   - 沒登入：蓋一層登入畫面（gate）。登入過的這台先放行，Firebase 確認沒登入才蓋上（離線也能用已登入過的這台）。
   - 同步哪些：SYNC 清單。一個 key 一整包，比「最後修改時間」，新的贏。
   - 有登入過才載 Firebase（tabbar.js 每頁注入這支）；被預載（prerender）時等真的切過來才連線。
   - 記帳、行事曆（LEDGER）另外走逐筆合併（ledger-merge.js），存 users/{uid}.ledger；兩台同時記不會互蓋。
   - 同一台換人登入：前一個人的資料先收到 jdxs_stash_{uid}，不混在一起（switchOwner）。
   - 安全規則：users/{uid} 只有本人讀寫（repo 根目錄 firestore.rules，已存在的規則，不用改）。 */
(function () {
  "use strict";
  if (window.JDXS_ACCT) return;
  var SDK = "https://www.gstatic.com/firebasejs/12.6.0/";
  var SYNC = {
    jdxs_home_v1: "首頁版面", jdxs_tabs_v1: "分頁釘選", jdxs_events_filter_v2: "活動篩選",
    jdxs_kids_v1: "親子出遊篩選", jdxs_wanted_v1: "待去清單與收藏", jdxs_fares_watch_v1: "機票低價提醒",
  };
  var LEDGER = { jdxs_money_v1: "記帳", jdxs_todos_v1: "行事曆" }, BASE = "jdxs_base_", OWNER = "jdxs_owner";
  var LEDGER_MAX = 900000;   // Firestore 一份文件上限 1 MiB，留空間給其他設定
  var META = "jdxs_sync_meta", ACCT = "jdxs_acct_v1";
  var ls = window.localStorage;
  var rawSet = Storage.prototype.setItem;
  var getJ = function (k, d) { try { return JSON.parse(ls.getItem(k)) || d; } catch (e) { return d; } };
  var putRaw = function (k, v) { try { rawSet.call(ls, k, v); } catch (e) {} };
  var acct = getJ(ACCT, {});
  var fb = null, loading = null, me = null, pushTimer = null, applying = false, statusText = "";
  // 給其他頁用（親子出遊的留言、回報）：登入確認後 resolve {fb, me}
  var readyOk, readyP = new Promise(function (ok) { readyOk = ok; });

  // 記下本機每個同步 key 的修改時間；登入中就排程上傳
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === ls && !applying && SYNC[k]) {
      var m = getJ(META, {}); m[k] = Date.now(); putRaw(META, JSON.stringify(m));
      if (me) schedulePush();
    }
    if (this === ls && LEDGER[k] && me) scheduleLedger(1500);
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
    if (!window.JDXS_MERGE) {
      var ms = document.createElement("script");
      ms.src = "js/ledger-merge.js"; ms.onload = function () { scheduleLedger(0); };
      document.head.appendChild(ms);
    }
    return Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-firestore.js")])
      .then(function (m) {
        // 用獨立名稱的 app，不跟家人共用、旅伴共編的預設 app 互撞（各自登入狀態）
        var app = m[0].getApps().some(function (a) { return a.name === "acct"; }) ? m[0].getApp("acct") : m[0].initializeApp(window.FIREBASE_CONFIG, "acct");
        fb = { auth: m[1].getAuth(app), db: m[2].getFirestore(app), fa: m[1], fs: m[2] };
        fb.fa.getRedirectResult(fb.auth).catch(function (e) { say("登入沒有完成：" + msg(e)); });
        fb.fa.onAuthStateChanged(fb.auth, function (u) {
          if (u) {
            var sw = switchOwner(u.uid);
            if (sw === "switched") { location.reload(); return; }   // 頁面手上還是前一個人的資料，重載再用
            if (sw === "full") { say("這台的儲存空間滿了，沒辦法換帳號。請先用原本的帳號登入。"); fb.fa.signOut(fb.auth); return; }
          }
          me = u;
          warm = true;
          if (statusText === PREP) statusText = "";
          gate(!u);
          if (u) readyOk({ fb: fb, me: u });
          if (u) {
            acct = { on: true, name: u.displayName || u.email || "" };
            putRaw(ACCT, JSON.stringify(acct));
            pull();
            scheduleLedger(0);
          } else {
            var wasRedirect = sessionStorage.getItem("jdxs_acct_redirect");
            sessionStorage.removeItem("jdxs_acct_redirect");
            if (wasRedirect) { acct = {}; putRaw(ACCT, "{}"); say("這個瀏覽器擋住了登入（App 內建瀏覽器常見），請改用 Chrome 或 Safari 開啟本站再登入。"); }
            else if (acct.on) { acct = {}; putRaw(ACCT, "{}"); say("已登出，設定只存在這台。"); }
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

  // 換人登入：前一個人的資料收起來，換成這個人的（沒有就是空的，等雲端拉下來）
  function switchOwner(uid) {
    var old = ls.getItem(OWNER);
    if (old === uid) return "same";
    if (!old) { putRaw(OWNER, uid); return "same"; }   // 第一次登入：這台原有的資料就算他的
    var keys = Object.keys(SYNC).concat(Object.keys(LEDGER), Object.keys(LEDGER).map(function (k) { return BASE + k; }), [META]);
    var box = {}, restore = function (o) { keys.forEach(function (k) { if (typeof o[k] === "string") putRaw(k, o[k]); else ls.removeItem(k); }); };
    keys.forEach(function (k) { var v = ls.getItem(k); if (v != null) box[k] = v; });
    var str = JSON.stringify(box), mine = getJ("jdxs_stash_" + uid, {});
    restore({});   // 先清再收，免得同一份資料佔兩份空間
    putRaw("jdxs_stash_" + old, str);
    if (ls.getItem("jdxs_stash_" + old) !== str) { restore(box); return "full"; }
    restore(mine);
    ls.removeItem("jdxs_stash_" + uid);
    putRaw(OWNER, uid);
    return "switched";
  }

  // ── 記帳、行事曆：在一次交易裡讀雲端、合併、寫回 ──
  var ledTimer = null, ledBusy = false, ledAgain = false, ledAt = 0;
  var PAGE = location.pathname.split("/").pop() || "index.html";
  function ledgerSay(t) {
    Array.prototype.forEach.call(document.querySelectorAll("[data-ledger-status]"), function (el) { el.textContent = t; });
  }
  function scheduleLedger(ms) { clearTimeout(ledTimer); ledTimer = setTimeout(syncLedger, ms); }
  function syncLedger() {
    clearTimeout(ledTimer); ledTimer = null;
    var M = window.JDXS_MERGE;
    if (!me || !fb || !M) return;
    // 這一頁的程式還是舊版（不會重讀資料）就先不同步，免得它用舊資料蓋回去
    if (/^(money|holidays)(\.html)?$/.test(PAGE) && !window.JDXS_LEDGER_LIVE) return;
    if (ledBusy) { ledAgain = true; return; }
    ledBusy = true;
    var uid = me.uid, ref = fb.fs.doc(fb.db, "users", uid);
    fb.fs.runTransaction(fb.db, function (tx) {
      return tx.get(ref).then(function (snap) {
        var cloud = (snap.exists() && snap.data().ledger) || {}, up = {}, size = 0, plan = [];
        Object.keys(LEDGER).forEach(function (k) {
          var rv = cloud[k] && typeof cloud[k].v === "string" ? cloud[k].v : null;
          var R = M.flat(k, rv);
          if (rv && !R) throw new Error("雲端的" + LEDGER[k] + "資料讀不懂，先不同步");
          var L = M.flat(k, ls.getItem(k)), out = M.merge(getJ(BASE + k, null), L, R);
          var packed = M.unflat(k, out, null);
          size += new Blob([packed]).size;
          if (!M.same(out, R)) up[k] = { v: packed, t: Date.now() };
          plan.push({ k: k, L: L, out: out });
        });
        if (Object.keys(up).length) {
          if (size > LEDGER_MAX) throw new Error("資料太多，超過雲端一份的上限，請匯出備份後刪掉舊的");
          tx.set(ref, { ledger: up }, { merge: true });
        }
        return plan;
      });
    }).then(function (plan) {
      if (!me || me.uid !== uid || ls.getItem(OWNER) !== uid) return;
      var changed = false;
      plan.forEach(function (p) {
        // 等網路的時候這台可能又記了一筆：以當時的樣子為底再併一次
        var raw = ls.getItem(p.k), now = M.flat(p.k, raw);
        var next = M.same(now, p.L) ? p.out : M.merge(p.L, now, p.out);
        if (!M.same(next, now)) {
          var str = M.unflat(p.k, next, raw);
          putRaw(p.k, str);
          if (ls.getItem(p.k) !== str) throw new Error("這台的儲存空間滿了");   // 沒寫進去就不能更新 base，不然下次會當成刪除
          changed = true;
        }
        putRaw(BASE + p.k, JSON.stringify(p.out));
        if (!M.same(next, p.out)) ledAgain = true;
      });
      ledAt = Date.now();
      ledgerSay("記帳和行事曆已存到你的帳號（" + new Date().toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false }) + "）。");
      if (changed) {
        window.dispatchEvent(new Event("jdxs:ledger"));
        if (/^index(\.html)?$/.test(PAGE)) reloadOnce();   // 首頁的本月支出、待辦圖示
      }
    }).catch(function (e) {
      var off = e && e.code === "unavailable" || !navigator.onLine;
      ledgerSay(off ? "記帳和行事曆還沒存到帳號：沒有網路，連上後會自動補傳。" : "記帳和行事曆還沒存到帳號：" + msg(e) + "。");
    }).then(function () {
      ledBusy = false;
      if (ledAgain) { ledAgain = false; scheduleLedger(1500); }
    });
  }
  function reloadOnce() {
    // 同一頁 10 秒內只重載一次，避免來回
    var key = "jdxs_acct_reload", last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last <= 10000) return false;
    sessionStorage.setItem(key, String(Date.now())); location.reload(); return true;
  }
  window.addEventListener("online", function () { scheduleLedger(0); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") { if (ledTimer) syncLedger(); }   // 切走前把還沒傳的先傳
    else if (Date.now() - ledAt > 30000) scheduleLedger(0);                       // 切回來看看別台有沒有新的
  });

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
      if (changed.length && reloadOnce()) return;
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

  // iPhone 的 Safari 只准「按下的當下」開視窗：元件要先載好（warm），按了才能立刻開。
  // 登入畫面一蓋上就先載（prepare）；還沒好就按的，載好後請他再按一次，不自己開（會被擋）。
  var PREP = "準備登入中…", warm = false, tries = 0;
  var IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function prepare() {
    load().catch(function (e) { say("登入元件載入失敗（可能沒網路），再按一次重試。" + (e && e.code ? msg(e) : "")); });
  }
  function login() {
    if (!warm) {
      say(PREP);
      load().then(function () { return fb.auth.authStateReady(); })
        .then(function () { if (!me) say("準備好了，請再按一次「用 Google 登入」。"); })
        .catch(function () { say("登入元件載入失敗（可能沒網路），再按一次重試。"); });
      return;
    }
    var n = ++tries;   // 再按一次會取消上一次，上一次的訊息就不用顯示
    var p = fb.fa.signInWithPopup(fb.auth, new fb.fa.GoogleAuthProvider());
    say("請在跳出的視窗選 Google 帳號…");
    // 從主畫面開的 iPhone 網頁偵測不到視窗被關掉，會一直等：給一句出路
    var slow = setTimeout(function () {
      if (n === tries && !me) say("還沒收到登入結果。選好帳號卻停在這裡的話，關掉登入視窗再按一次。");
    }, 20000);
    p.catch(function (e) {
      if (n !== tries) return;
      if (e && e.code === "auth/popup-blocked") {
        // iPhone 擋跨網域存資料，整頁跳轉登完也會回到沒登入，所以不跳
        if (IOS) { say("登入視窗被擋住了，請再按一次。還是不行的話，用 Safari 開本站再登入。"); return; }
        say("這裡擋彈出視窗，改用整頁跳轉登入…");
        acct = { on: true }; putRaw(ACCT, JSON.stringify(acct));   // 跳回來時才會載 Firebase 收尾
        sessionStorage.setItem("jdxs_acct_redirect", "1");          // 跳回來仍沒登入＝瀏覽器擋了跨網域登入
        return fb.fa.signInWithRedirect(fb.auth, new fb.fa.GoogleAuthProvider()).catch(function (e2) { say("登入沒有完成：" + msg(e2)); });
      }
      say("登入沒有完成：" + msg(e));
    }).then(function () { clearTimeout(slow); });
  }
  function logout() {
    acct = {}; putRaw(ACCT, "{}");
    if (fb) fb.fa.signOut(fb.auth).catch(function (e) { say("登出失敗：" + msg(e)); });
    else draw();
  }

  // ── 推播（收藏的活動快結束）：FCM token 存 users/{uid}.push，每天由 GitHub Actions 的 tools/send_push.mjs 送 ──
  function enablePush(on) {
    if (!me) { say("先登入才能開通知。"); return; }
    if (!on) {
      fb.fs.setDoc(fb.fs.doc(fb.db, "users", me.uid), { push: { on: false, upd: Date.now() } }, { merge: true })
        .then(function () { putRaw("jdxs_push_v1", "0"); say("已關掉通知。"); })
        .catch(function (e) { say("關通知失敗：" + msg(e)); });
      return;
    }
    if (!window.FIREBASE_VAPID) { say("通知功能還在設定中（站主還沒完成 Firebase 推播金鑰）。"); return; }
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      say("這個瀏覽器不支援通知。iPhone 要先「加入主畫面」，從主畫面打開才能開通知。"); return;
    }
    say("請在跳出的視窗按「允許」…");
    Notification.requestPermission().then(function (p) {
      if (p !== "granted") throw new Error("你沒有允許通知；要開的話到瀏覽器的網站設定改成允許。");
      return Promise.all([import(SDK + "firebase-messaging.js"), navigator.serviceWorker.ready]);
    }).then(function (m) {
      var messaging = m[0].getMessaging(fb.auth.app);
      return m[0].getToken(messaging, { vapidKey: window.FIREBASE_VAPID, serviceWorkerRegistration: m[1] });
    }).then(function (token) {
      if (!token) throw new Error("拿不到通知代碼，晚點再試。");
      return fb.fs.setDoc(fb.fs.doc(fb.db, "users", me.uid), { push: { token: token, on: true, upd: Date.now() } }, { merge: true });
    }).then(function () {
      putRaw("jdxs_push_v1", "1");
      say("已開通知：收藏的活動結束前 2 天內，每天早上提醒一次。");
    }).catch(function (e) { say("開通知失敗：" + (e && e.message ? e.message : msg(e))); });
  }

  // 更多頁的帳號區塊（#acct-box）
  function draw() {
    var gs = document.querySelector("[data-acct-gate]");
    if (gs) gs.textContent = statusText;
    var box = document.getElementById("acct-box");
    if (!box) return;
    var st = box.querySelector("[data-acct-status]"), inB = box.querySelector("[data-acct-in]"), outB = box.querySelector("[data-acct-out]");
    var who = me ? (me.displayName || me.email || "已登入") : "";
    st.textContent = me ? ("已登入：" + who + "。" + (statusText ? statusText : "")) : (statusText || "還沒登入：設定只存在這台。");
    inB.hidden = !!me; outB.hidden = !me;
    var pb = box.querySelector("[data-acct-push]");
    if (pb) {
      var pon = ls.getItem("jdxs_push_v1") === "1";
      pb.hidden = !me;
      pb.textContent = pon ? "關掉通知" : "開啟通知（收藏快結束、機票低價）";
      pb.dataset.on = pon ? "1" : "0";
    }
    var idEl = box.querySelector("[data-acct-uid]");
    if (idEl) idEl.textContent = me ? "帳號編號：" + me.uid : "";
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-acct-in]")) login();
    else if (e.target.closest("[data-acct-out]")) logout();
    else if (e.target.closest("[data-acct-push]")) enablePush(e.target.closest("[data-acct-push]").dataset.on !== "1");
  });

  // ── 登入畫面（蓋住整頁；登入成功就拿掉） ──
  var EXEMPT = /(^|\/)sources\.html$/.test(location.pathname);
  var gateEl = null;
  function gate(on) {
    if (EXEMPT) return;
    if (!on) {
      if (gateEl) { gateEl.remove(); gateEl = null; }
      Array.prototype.forEach.call(document.body.children, function (el) { el.inert = false; });
      document.documentElement.classList.remove("has-gate");
      return;
    }
    if (gateEl) return;
    gateEl = document.createElement("div");
    gateEl.className = "gate";
    gateEl.setAttribute("role", "dialog");
    gateEl.setAttribute("aria-modal", "true");
    gateEl.setAttribute("aria-labelledby", "gate-title");
    gateEl.innerHTML = '<div class="gate__in">' +
      '<h1 id="gate-title">生活小幫手</h1>' +
      '<p>請先用 Google 帳號登入。登入後首頁版面、釘選、篩選和收藏會跟著帳號，換手機也在。</p>' +
      '<p class="gate__small">我們只拿你的名字和信箱來辨識帳號，不寄信、不放廣告。記帳和行事曆也會存到你的帳號，其他使用者看不到；站主管理資料庫，技術上看得到。</p>' +
      '<button type="button" class="gate__btn" data-acct-in>用 Google 登入</button>' +
      '<p class="gate__status" data-acct-gate aria-live="polite"></p>' +
      '<p class="gate__small"><a href="sources.html">資料來源與授權</a></p></div>';
    Array.prototype.forEach.call(document.body.children, function (el) { el.inert = true; });
    document.body.appendChild(gateEl);
    document.documentElement.classList.add("has-gate");
    draw();
    prepare();
  }

  function boot() {
    if (!acct.on) gate(true);
    draw();
    if (acct.on) load().catch(function (e) { say("登入元件載入失敗（可能沒網路）：" + msg(e)); });
  }
  if (document.prerendering) document.addEventListener("prerenderingchange", boot, { once: true });
  else boot();

  window.JDXS_ACCT = {
    push: push, keys: SYNC,
    ready: function () { if (!acct.on && !me) return readyP; load().catch(function () {}); return readyP; },
  };
  window.dispatchEvent(new Event("jdxs:acct"));
})();

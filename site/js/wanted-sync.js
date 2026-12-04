/* 待去清單：旅伴即時共編（Google 登入＋Firestore wrooms/{code}，整份清單一包同步，最後改的人贏）。
   一般 script：Firebase SDK 用 dynamic import() 載入，只有開過共編或按了「旅伴共編」才載，平常不吃流量。
   依賴 wanted.js 提供的 window.jdxsWanted 與 "jdxs:saved" 事件。 */
(function () {
  "use strict";
  const W = window.jdxsWanted;
  if (!W) return;
  const $ = s => document.querySelector(s);
  const SDK = "https://www.gstatic.com/firebasejs/12.6.0/";
  const MAX_ITEMS = 200;
  const TOKEN = crypto.randomUUID();   // 這次頁面載入的寫入者識別：自己寫的快照不回灌
  const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // 去掉易混淆字（同 family.js）
  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => CODE_CHARS[b % CODE_CHARS.length]).join("");

  let fb = null;          // { auth, db, fa(auth 函式), fs(firestore 函式) }
  let fbLoading = null;
  let me = null;
  let authKnown = false;
  const subs = {};        // code → 取消訂閱函式
  const roomData = {};    // code → 最新快照資料
  const lastPushed = {};  // code → 上次推出去的 JSON 字串
  let pushTimer = null;

  const status = t => { $("#w-sync-status").textContent = t; };
  const curName = () => { const g = W.current(); return g === "all" ? null : g; };
  const myName = () => (me && (me.displayName || me.email)) || "旅伴";
  const errMsg = e => {
    const c = e && e.code || "";
    if (c === "permission-denied") return "沒有權限（可能房間已解散，或你不在成員名單裡）。";
    if (c === "unavailable") return "連不上伺服器，網路恢復後再試。";
    if (c === "auth/popup-closed-by-user") return "視窗被關掉了，再按一次就好。";
    if (c === "auth/popup-blocked") return "登入視窗被瀏覽器擋掉了，允許彈出視窗後再按一次。";
    return (e && e.message) || String(e);
  };

  // 改了 rooms() 物件後要存檔：wanted.js 只開放 replace 會呼叫 save()，
  // 所以用「把同一份清單原封不動 replace 一次」來觸發存檔（replace 會標成遠端寫入，不會又推一次）。
  const persistRooms = name => W.replace(name, W.get(name), null, 0);

  /* ---------- Firebase 延遲載入 ---------- */
  function initFirebase() {
    if (fb) return Promise.resolve(fb);
    if (fbLoading) return fbLoading;
    if (!window.FIREBASE_CONFIG) return Promise.reject(new Error("缺少 Firebase 設定檔"));
    status("連線中…");
    fbLoading = (async () => {
      const [appM, fa, fs] = await Promise.all([
        import(SDK + "firebase-app.js"),
        import(SDK + "firebase-auth.js"),
        import(SDK + "firebase-firestore.js"),
      ]);
      const app = appM.initializeApp(window.FIREBASE_CONFIG);
      fb = { auth: fa.getAuth(app), db: fs.getFirestore(app), fa, fs };
      // 彈出視窗被擋改走整頁跳轉時，回來這裡收尾（失敗才需要講）
      fa.getRedirectResult(fb.auth).catch(e => status("登入沒有完成：" + errMsg(e)));
      fa.onAuthStateChanged(fb.auth, user => {
        me = user;
        authKnown = true;
        stopAll();
        if (user) {
          status("已登入：" + myName());
          for (const [name, code] of Object.entries(W.rooms())) subscribe(code, name);
        } else {
          status(Object.keys(W.rooms()).length
            ? "還沒登入：共編中的清單暫停同步，登入後會接著同步。"
            : "還沒登入。");
        }
        renderBox();
      });
      return fb;
    })();
    fbLoading.catch(e => {
      fbLoading = null;
      status("共編元件載入失敗（可能沒網路）：" + errMsg(e) + " 網路好了再按一次「旅伴共編」。");
    });
    return fbLoading;
  }
  const roomRef = code => fb.fs.doc(fb.db, "wrooms", code);

  /* ---------- 訂閱 ---------- */
  function stopAll() { for (const c of Object.keys(subs)) { subs[c](); delete subs[c]; } }
  function unsubscribe(code) { if (subs[code]) { subs[code](); delete subs[code]; } delete roomData[code]; }

  function subscribe(code, name) {
    if (!fb || !me || subs[code]) return;
    subs[code] = fb.fs.onSnapshot(roomRef(code), snap => {
      if (!snap.exists()) {   // 房間被解散了
        unsubscribe(code);
        if (W.rooms()[name] === code) { delete W.rooms()[name]; persistRooms(name); }
        status("「" + name + "」的共編房間已被管理者解散，這份清單留在你手機上，不會再同步。");
        renderBox();
        return;
      }
      const d = snap.data();
      roomData[code] = d;
      if (d.updBy !== TOKEN) {
        lastPushed[code] = JSON.stringify(payloadOf(d.items, d.pack, d.split));
        W.replace(name, Array.isArray(d.items) ? d.items : [], d.pack, d.split);
      }
      renderBox();
    }, err => {
      unsubscribe(code);
      status("「" + name + "」同步中斷：" + errMsg(err) + " 重新整理頁面再試；還是不行就按「停止共編」。");
      renderBox();
    });
  }

  /* ---------- 本機改動 → 推到雲端 ---------- */
  const stripList = items => items.map(x => { const { list, ...rest } = x; return rest; });
  const payloadOf = (items, pack, split) =>
    JSON.parse(JSON.stringify({ items: items || [], pack: pack || [], split: Number(split) || 0 }));   // 去掉 undefined，Firestore 不收

  document.addEventListener("jdxs:saved", e => {
    if (e.detail && e.detail.remote) return;
    if (!Object.keys(W.rooms()).length) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushAll, 600);
  });

  async function pushAll() {
    if (!fb || !me) {
      if (Object.keys(W.rooms()).length) status("還沒登入：剛剛的改動只存在這台，登入後才會同步給旅伴。");
      return;
    }
    for (const [name, code] of Object.entries(W.rooms())) {
      const items = W.get(name);
      if (items.length > MAX_ITEMS) {
        status("「" + name + "」超過 " + MAX_ITEMS + " 筆，共編放不下，這次的改動沒有同步。刪掉一些再改一次就會送出。");
        continue;
      }
      const body = payloadOf(stripList(items), W.pack(name), W.split(name));
      const json = JSON.stringify(body);
      if (json === lastPushed[code]) continue;
      try {
        await fb.fs.updateDoc(roomRef(code), { ...body, upd: Date.now(), updBy: TOKEN });
        lastPushed[code] = json;
      } catch (err) {
        status("「" + name + "」同步失敗：" + errMsg(err) + " 改動還在這台，下次修改時會再送一次。");
      }
    }
  }

  /* ---------- 畫面 ---------- */
  function renderBtn() {
    const name = curName();
    $("#w-sync").hidden = !name;
    if (!name) $("#w-sync-box").hidden = true;
  }

  function renderBox() {
    renderBtn();
    const box = $("#w-sync-box");
    if (box.hidden) return;
    const name = curName();
    const code = name && W.rooms()[name];
    const on = !!code;
    $("#w-sync-login").hidden = !authKnown || !!me;
    $("#w-sync-none").hidden = !me || on;
    $("#w-sync-on").hidden = !me || !on;
    $("#w-sync-logout").hidden = !me;
    if (!me || !on) return;
    const d = roomData[code];
    const n = d && d.members ? Object.keys(d.members).length : 0;
    $("#w-sync-code").textContent = code;
    $("#w-sync-info").textContent = d ? "「" + name + "」共編中，成員 " + n + " 人。" : "「" + name + "」共編中，讀取房間資料…";
    $("#w-sync-dissolve").hidden = !(d && d.adminUid === me.uid);
  }

  $("#w-groups").addEventListener("change", renderBox);   // 冒泡：wanted.js 先改了 groupSel 才輪到這裡
  document.addEventListener("jdxs:saved", renderBox);

  $("#w-sync").addEventListener("click", () => {
    const box = $("#w-sync-box");
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    renderBox();
    initFirebase().then(renderBox, () => {});
    box.scrollIntoView({ block: "center" });
  });
  $("#w-sync-close").addEventListener("click", () => { $("#w-sync-box").hidden = true; });

  $("#w-sync-login-btn").addEventListener("click", async () => {
    try {
      await initFirebase();
      await fb.fa.signInWithPopup(fb.auth, new fb.fa.GoogleAuthProvider());
    } catch (e) {
      if (e && e.code === "auth/popup-blocked") {
        // 裝到主畫面的 App 常擋彈出視窗：改用整頁跳轉登入，登入完會跳回來
        status("這裡擋彈出視窗，改用整頁跳轉登入…");
        try { await fb.fa.signInWithRedirect(fb.auth, new fb.fa.GoogleAuthProvider()); }
        catch (e2) { status("登入沒有完成：" + errMsg(e2)); }
        return;
      }
      status("登入沒有完成：" + errMsg(e));
    }
  });
  $("#w-sync-logout").addEventListener("click", async () => {
    if (!fb) return;
    try { await fb.fa.signOut(fb.auth); } catch (e) { status("登出失敗：" + errMsg(e)); }
  });

  /* ---------- 開共編 / 加入 ---------- */
  $("#w-sync-open").addEventListener("click", async () => {
    const name = curName();
    if (!name || !me) return;
    if (W.rooms()[name]) { renderBox(); return; }
    const items = W.get(name);
    if (items.length > MAX_ITEMS) {
      status("「" + name + "」有 " + items.length + " 筆，共編一份最多 " + MAX_ITEMS + " 筆（雲端單一文件放不下）。先拆成兩份清單再開。");
      return;
    }
    const code = newCode();
    const body = payloadOf(stripList(items), W.pack(name), W.split(name));
    try {
      await fb.fs.setDoc(roomRef(code), {
        name,
        adminUid: me.uid,
        members: { [me.uid]: { name: myName(), joined: Date.now() } },
        ...body,
        upd: Date.now(),
        updBy: TOKEN,
        created: Date.now(),
      });
      lastPushed[code] = JSON.stringify(body);
      W.rooms()[name] = code;
      persistRooms(name);
      subscribe(code, name);
      status("共編開好了，把代碼傳給旅伴。");
      renderBox();
    } catch (err) { status("開共編失敗：" + errMsg(err)); }
  });

  $("#w-sync-join").addEventListener("submit", async e => {
    e.preventDefault();
    const code = $("#w-sync-join-code").value.trim().toUpperCase();
    if (!code || !me) return;
    if (!/^[A-Z0-9]{8}$/.test(code)) { status("代碼是 8 碼英數字，確認一下有沒有抄對。"); return; }
    try {
      const snap = await fb.fs.getDoc(roomRef(code));
      if (!snap.exists()) { status("找不到這個代碼的共編房間，確認一下 8 碼有沒有抄對，或問旅伴房間是不是解散了。"); return; }
      const d = snap.data();
      const name = String(d.name || "").slice(0, 20) || "共編清單";
      if (W.rooms()[name] && W.rooms()[name] !== code) {
        status("你已經有一份叫「" + name + "」的清單在跟別的房間共編，先停止那份再加入。");
        return;
      }
      if (W.get(name).length &&
        !confirm("你手機上已經有「" + name + "」這份清單（" + W.get(name).length + " 筆）。加入後，本機這份清單會被房間內容取代，無法復原。確定加入？")) return;
      if (!(d.members && d.members[me.uid])) {
        await fb.fs.updateDoc(roomRef(code), {
          ["members." + me.uid]: { name: myName(), joined: Date.now() },
        });
      }
      W.rooms()[name] = code;
      lastPushed[code] = JSON.stringify(payloadOf(d.items, d.pack, d.split));
      W.replace(name, Array.isArray(d.items) ? d.items : [], d.pack, d.split);   // 順便把 rooms 存檔
      subscribe(code, name);
      $("#w-sync-join-code").value = "";
      W.select(name);   // 直接切到剛加入的清單
      status("加入了「" + name + "」，下面就是旅伴的清單，改了會即時同步。");
      renderBox();
    } catch (err) { status("加入失敗：" + errMsg(err)); }
  });

  /* ---------- 代碼、停止、解散 ---------- */
  $("#w-sync-copy").addEventListener("click", async () => {
    const code = W.rooms()[curName()];
    if (!code) return;
    try { await navigator.clipboard.writeText(code); status("代碼已複製，貼給旅伴吧。"); }
    catch (e) { status("複製不了，代碼是：" + code); }
  });

  $("#w-sync-stop").addEventListener("click", () => {
    const name = curName();
    const code = name && W.rooms()[name];
    if (!code) return;
    if (!confirm("停止共編後，「" + name + "」只留在這台，不再收到旅伴的改動（房間還在，之後可以用同一組代碼再加入）。確定停止？")) return;
    unsubscribe(code);
    delete W.rooms()[name];
    persistRooms(name);
    status("已停止共編，「" + name + "」現在只存在這台。");
    renderBox();
  });

  $("#w-sync-dissolve").addEventListener("click", async () => {
    const name = curName();
    const code = name && W.rooms()[name];
    if (!code || !me) return;
    if (!confirm("解散房間會刪掉雲端上的共編資料，無法復原；旅伴之後再也同步不到這份清單（他們手機上的會留著）。確定解散？")) return;
    try {
      await fb.fs.deleteDoc(roomRef(code));
      unsubscribe(code);
      delete W.rooms()[name];
      persistRooms(name);
      status("房間解散了，「" + name + "」留在這台。");
      renderBox();
    } catch (err) { status("解散失敗：" + errMsg(err)); }
  });

  /* ---------- 啟動 ---------- */
  renderBtn();
  const boot = () => { if (Object.keys(W.rooms()).length) initFirebase().catch(() => {}); };   // 有共編過才載 SDK
  if (document.prerendering) document.addEventListener("prerenderingchange", boot, { once: true }); else boot();   // 預載時不登入
})();

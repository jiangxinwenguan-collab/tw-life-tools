/* 親子出遊的社群功能（Firestore，登入才用得到；規則在 repo 根目錄 firestore.rules）
   - posts：地點留言（去過／想問），有幫助（posts/{id}/helps/{uid} 一人一次）
   - stats/{地點鍵}：收藏、去過、留言人數（只能 +1）→ 爸媽雷達排行
   - reports：回報區（資料有錯、新增地點、功能建議）；管理者（meta/admins.uids）可標已處理、刪除
   顯示名稱只露名字第一個字（例：王○○），不露信箱。 */
(function () {
  "use strict";
  const KD = window.KD;
  if (!KD) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SDK = "https://www.gstatic.com/firebasejs/12.6.0/";
  let F = null, me = null, admin = false, db = null;

  // account.js 由 tabbar.js 注入，比這支晚載：等它宣告好
  const acctP = window.JDXS_ACCT ? Promise.resolve() : new Promise(ok => window.addEventListener("jdxs:acct", ok, { once: true }));
  const ready = acctP.then(() => window.JDXS_ACCT.ready()).then(async ({ fb, me: u }) => {
    F = await import(SDK + "firebase-firestore.js");
    db = fb.db; me = u;
    try {
      const a = await F.getDoc(F.doc(db, "meta", "admins"));
      admin = a.exists() && Array.isArray(a.data().uids) && a.data().uids.includes(u.uid);
    } catch (e) { admin = false; }
  });

  const nick = () => { const n = (me && me.displayName) || ""; return (n.slice(0, 1) || "匿") + "○○"; };
  const when = ts => {
    const d = ts && ts.toDate ? ts.toDate() : null;
    if (!d) return "剛剛";
    const m = Math.round((Date.now() - d) / 60000);
    if (m < 60) return Math.max(1, m) + " 分鐘前";
    if (m < 1440) return Math.round(m / 60) + " 小時前";
    return (d.getMonth() + 1) + "/" + d.getDate();
  };
  const err = e => (e && e.code === "permission-denied") ? "沒有權限（安全規則擋下，可能還沒發布新規則）。" : (!navigator.onLine || (e && (e.code === "unavailable" || /fetch|network|import/i.test(e.message || "")))) ? "網路不通，稍後再試" : "沒成功，稍後再試";

  // 統計 +1（收藏、去過、留言）；第一次會建立
  function bump(batch, it, field) {
    const ref = F.doc(db, "stats", KD.pk(it));
    const data = { pname: it.name.slice(0, 60), ptype: it.k, city: it.city || "", last: F.serverTimestamp() };
    data[field] = F.increment(1);
    batch.set(ref, data, { merge: true });
  }
  KD.onSave = it => {
    ready.then(() => { const b = F.writeBatch(db); bump(b, it, "saves"); return b.commit(); }).catch(() => {});
  };

  // ── 地點留言（「看看」展開時載入） ──
  document.addEventListener("kd:detail", ev => {
    const { it, el, pk } = ev.detail;
    el.innerHTML = `<h3>爸媽留言</h3><ul class="kd-posts"><li class="kd-posts__empty">載入中…</li></ul>
      <form class="kd-form" data-post>
        <div class="keys" role="radiogroup" aria-label="留言類型">
          <label class="key"><input type="radio" name="ptag-${esc(pk)}" value="去過" checked><span>我去過</span></label>
          <label class="key"><input type="radio" name="ptag-${esc(pk)}" value="想問"><span>想問問</span></label>
        </div>
        <textarea maxlength="300" rows="2" required aria-label="留言內容（300 字內）" placeholder="好不好玩、適不適合小孩、停車、人多不多…"></textarea>
        <p class="kd-form__foot"><button type="submit" class="linkchip">送出留言</button><span class="kd-form__msg" aria-live="polite"></span></p>
      </form>`;
    const ul = el.querySelector(".kd-posts"), form = el.querySelector("[data-post]"), msg = form.querySelector(".kd-form__msg");
    const load = () => ready.then(() => F.getDocs(F.query(F.collection(db, "posts"), F.where("pk", "==", pk), F.limit(50))))
      .then(snap => {
        const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }))
          .sort((a, b) => ((b.created && b.created.seconds) || 9e12) - ((a.created && a.created.seconds) || 9e12));
        ul.innerHTML = rows.length ? rows.map(postLi).join("") : `<li class="kd-posts__empty">還沒有人留言，當第一個吧。</li>`;
      }).catch(e => { ul.innerHTML = `<li class="kd-posts__empty">留言載入失敗：${esc(err(e))}</li>`; });
    load();
    form.addEventListener("submit", e => {
      e.preventDefault();
      const text = form.querySelector("textarea").value.trim();
      const tag = (form.querySelector("input:checked") || {}).value || "去過";
      if (!text) return;
      const sbtn = form.querySelector('button[type="submit"]');
      if (sbtn.disabled) return;
      sbtn.disabled = true;
      msg.textContent = "送出中…";
      ready.then(() => {
        const b = F.writeBatch(db);
        b.set(F.doc(F.collection(db, "posts")), {
          pk, pname: it.name.slice(0, 60), ptype: it.k, city: it.city || "", tag, text: text.slice(0, 300),
          uid: me.uid, name: nick(), helpful: 0, created: F.serverTimestamp(),
        });
        bump(b, it, "posts");
        if (tag === "去過") bump(b, it, "been");
        return b.commit();
      }).then(() => { form.reset(); msg.textContent = "已送出。"; load(); })
        .catch(e2 => { msg.textContent = "送出失敗：" + err(e2); })
        .finally(() => { sbtn.disabled = false; });
    });
  });

  function postLi(p) {
    const mine = me && p.uid === me.uid;
    return `<li class="kd-post" data-id="${esc(p.id)}">
      <p class="kd-post__head"><small class="tagchip${p.tag === "去過" ? " tagchip--free" : ""}">${esc(p.tag)}</small><span>${esc(p.name)}</span><small>${when(p.created)}</small></p>
      <p class="kd-post__text">${esc(p.text)}</p>
      <p class="kd-post__acts"><button type="button" class="ev-textbtn" data-help="${esc(p.id)}">有幫助 ${Number(p.helpful) || 0}</button>${(mine || admin) ? `<button type="button" class="ev-textbtn" data-delpost="${esc(p.id)}">刪除</button>` : ""}</p>
    </li>`;
  }

  document.addEventListener("click", e => {
    const h = e.target.closest("[data-help]");
    if (h) {
      h.disabled = true;
      const orig = h.textContent;
      ready.then(() => {
        const ref = F.doc(db, "posts", h.dataset.help), b = F.writeBatch(db);
        b.set(F.doc(db, "posts", h.dataset.help, "helps", me.uid), { at: F.serverTimestamp() });
        b.update(ref, { helpful: F.increment(1) });
        return b.commit();
      }).then(() => { h.textContent = h.textContent.replace(/\d+$/, n => Number(n) + 1); })
        .catch(e2 => {
          if (e2 && e2.code === "permission-denied") { h.textContent = "按過了"; return; }   // 規則擋下＝已經按過
          h.textContent = "沒送出，稍後再試"; h.disabled = false;
          setTimeout(() => { if (h.isConnected && !h.disabled) h.textContent = orig; }, 3000);
        });
      return;
    }
    const d = e.target.closest("[data-delpost]");
    if (d) {
      if (!confirm("刪除這則留言？刪了無法復原。")) return;
      ready.then(() => F.deleteDoc(F.doc(db, "posts", d.dataset.delpost)))
        .then(() => d.closest("li").remove()).catch(e2 => alert("刪除失敗：" + err(e2)));
    }
  });

  // ── 爸媽雷達 ──
  const radarList = $("#radar-list");
  function radar() {
    const v = (document.querySelector('input[name="radar"]:checked') || {}).value || "new";
    radarList.innerHTML = `<li class="ev-empty"><p>載入中…</p></li>`;
    ready.then(() => v === "new"
      ? F.getDocs(F.query(F.collection(db, "posts"), F.orderBy("created", "desc"), F.limit(20)))
      : F.getDocs(F.query(F.collection(db, "stats"), F.orderBy(v, "desc"), F.limit(15))))
      .then(snap => {
        const rows = snap.docs.map(d => d.data());
        if (!rows.length) { radarList.innerHTML = `<li class="ev-empty"><p>還沒有資料。去「看看」任何地點留第一則言吧。</p></li>`; return; }
        radarList.innerHTML = rows.map(r => v === "new"
          ? `<li class="ev"><p class="ev__head"><small class="tagchip">${esc(KD.TYPE_NAME[r.ptype] || "")}</small><span>${esc(r.city)}</span><small>${when(r.created)}</small></p>
             <p class="ev__title">${esc(r.pname)}</p><p class="ev__place"><small class="tagchip${r.tag === "去過" ? " tagchip--free" : ""}">${esc(r.tag)}</small> ${esc(r.name)}：${esc(r.text)}</p></li>`
          : `<li class="ev"><p class="ev__head"><small class="tagchip">${esc(KD.TYPE_NAME[r.ptype] || "")}</small><span>${esc(r.city)}</span></p>
             <p class="ev__title">${esc(r.pname)}</p><p class="ev__place num">${Number(r.been) || 0} 人去過　${Number(r.posts) || 0} 則留言　${Number(r.saves) || 0} 人收藏</p></li>`).join("");
      }).catch(e => { radarList.innerHTML = `<li class="ev-empty"><p>載入失敗：${esc(err(e))}</p></li>`; });
  }
  $("#radar-tabs").addEventListener("change", radar);
  radar();

  // ── 回報區 ──
  const rForm = $("#report-form"), rMsg = $("#report-msg"), rList = $("#report-list");
  function reports() {
    ready.then(() => F.getDocs(F.query(F.collection(db, "reports"), F.orderBy("created", "desc"), F.limit(30))))
      .then(snap => {
        const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        rList.innerHTML = rows.length ? rows.map(r => `<li class="ev" data-id="${esc(r.id)}">
          <p class="ev__head"><small class="tagchip">${esc(r.tag)}</small>${r.status === "done" ? `<small class="tagchip tagchip--free">已處理</small>` : `<small class="tagchip">處理中</small>`}<span>${esc(r.name)}</span><small>${when(r.created)}</small></p>
          <p class="kd-post__text">${esc(r.text)}</p>
          ${r.reply ? `<p class="ev__place">站主：${esc(r.reply)}</p>` : ""}
          <p class="kd-post__acts">${admin && r.status !== "done" ? `<button type="button" class="ev-textbtn" data-done="${esc(r.id)}">標已處理</button>` : ""}${(admin || (me && r.uid === me.uid)) ? `<button type="button" class="ev-textbtn" data-delrep="${esc(r.id)}">刪除</button>` : ""}</p>
        </li>`).join("") : `<li class="ev-empty"><p>還沒有回報。</p></li>`;
      }).catch(e => { rList.innerHTML = `<li class="ev-empty"><p>載入失敗：${esc(err(e))}</p></li>`; });
  }
  rForm.addEventListener("submit", e => {
    e.preventDefault();
    const text = $("#report-text").value.trim();
    const tag = (rForm.querySelector('input[name="rtag"]:checked') || {}).value || "資料有錯";
    if (!text) return;
    const rbtn = rForm.querySelector('button[type="submit"]');
    if (rbtn) { if (rbtn.disabled) return; rbtn.disabled = true; }
    rMsg.textContent = "送出中…";
    ready.then(() => F.addDoc(F.collection(db, "reports"), {
      tag, text: text.slice(0, 300), uid: me.uid, name: nick(), status: "open", reply: "", created: F.serverTimestamp(),
    })).then(() => { rForm.reset(); rMsg.textContent = "已送出，謝謝！"; reports(); })
      .catch(e2 => { rMsg.textContent = "送出失敗：" + err(e2); })
      .finally(() => { if (rbtn) rbtn.disabled = false; });
  });
  rList.addEventListener("click", e => {
    const dn = e.target.closest("[data-done]"), dl = e.target.closest("[data-delrep]");
    if (dn) {
      const reply = prompt("怎麼處理的？（會公開顯示，100 字內）", "已更正");
      if (reply == null) return;
      F.updateDoc(F.doc(db, "reports", dn.dataset.done), { status: "done", reply: reply.slice(0, 100) })
        .then(reports).catch(e2 => alert("更新失敗：" + err(e2)));
    } else if (dl) {
      if (!confirm("刪除這則回報？刪了無法復原。")) return;
      F.deleteDoc(F.doc(db, "reports", dl.dataset.delrep)).then(reports).catch(e2 => alert("刪除失敗：" + err(e2)));
    }
  });
  reports();
})();

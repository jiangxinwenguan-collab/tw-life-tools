/* 雲端備份：把記帳/待去/行事曆的資料與照片，傳到站主雲端硬碟（Apps Script 後端）。
   設定（後端網址、通行碼、名字）只存在這台裝置的 jdxs_cloud_v1。
   注意：POST 用純文字（不設 Content-Type）避開 CORS 預檢，Apps Script 才收得到。 */
(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var KEY = "jdxs_cloud_v1";
  var DATA = [
    ["jdxs_money_v1", "記帳.json"],
    ["jdxs_wanted_v1", "待去清單.json"],
    ["jdxs_todos_v1", "行事曆待辦.json"],
  ];
  var cfg;
  try { cfg = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { cfg = {}; }
  $("#c-url").value = cfg.url || "";
  $("#c-token").value = cfg.token || "";
  $("#c-name").value = cfg.name || "";

  function saveCfg() {
    cfg = { url: $("#c-url").value.trim(), token: $("#c-token").value.trim(), name: $("#c-name").value.trim() };
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {}
  }
  function ready() {
    saveCfg();
    if (!/^https:\/\/script\.google\.com\//.test(cfg.url)) { say("後端網址要是 https://script.google.com/ 開頭（跟站主拿）。"); return false; }
    if (!cfg.token) { say("還沒填通行碼（跟站主拿）。"); return false; }
    if (!cfg.name) { say("還沒填你的名字（雲端上用這個名字分資料夾）。"); return false; }
    return true;
  }
  function say(t) { $("#c-status").textContent = t; }

  function call(payload) {
    payload.token = cfg.token;
    payload.user = cfg.name;
    // 不設 Content-Type：維持「簡單請求」，Apps Script 不處理預檢
    return fetch(cfg.url, { method: "POST", body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); });
  }
  function b64(bytes) { // Uint8Array → base64（分段避免爆堆疊）
    var s = "";
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /* 備份資料 */
  $("#c-backup").addEventListener("click", function () {
    if (!ready()) return;
    var jobs = DATA.filter(function (d) { return localStorage.getItem(d[0]); });
    if (!jobs.length) { say("這台裝置上還沒有可備份的資料（記帳、待去、行事曆都是空的）。"); return; }
    say("備份中…");
    var done = 0, fails = [];
    (function next(i) {
      if (i >= jobs.length) {
        say(fails.length ? "完成 " + done + " 份，失敗：" + fails.join("、") : "備份完成（" + done + " 份已在雲端）。");
        return;
      }
      var raw = localStorage.getItem(jobs[i][0]);
      call({ kind: "data", name: jobs[i][1], mime: "application/json", data: btoa(unescape(encodeURIComponent(raw))) })
        .then(function (r) { r.ok ? done++ : fails.push(jobs[i][1] + "（" + r.error + "）"); next(i + 1); })
        .catch(function () { fails.push(jobs[i][1] + "（連不上後端）"); next(i + 1); });
    })(0);
  });

  /* 還原資料 */
  $("#c-restore").addEventListener("click", function () {
    if (!ready()) return;
    if (!confirm("還原會用雲端上最新的備份「取代」現有的記帳、待去、行事曆資料，帳號裡的也會一起換掉（無法復原）。確定？")) return;
    say("還原中…");
    var done = 0, fails = [];
    (function next(i) {
      if (i >= DATA.length) {
        say((done ? "還原完成 " + done + " 份，重新整理後生效。" : (fails.length ? "還原沒有成功。" : "雲端上沒有你的備份。")) + (fails.length ? "失敗：" + fails.join("、") : ""));
        return;
      }
      call({ action: "get", name: DATA[i][1] })
        .then(function (r) {
          if (r.ok) {
            try {
              var txt = decodeURIComponent(escape(atob(r.data)));
              JSON.parse(txt); // 確認是 JSON 才寫入
              localStorage.setItem(DATA[i][0], txt);
              done++;
            } catch (e) { fails.push(DATA[i][1] + "（檔案壞了）"); }
          } else if (!/沒有這個備份檔/.test(String(r.error || ""))) {
            // 後端說「沒有這個檔」才算沒備份；通行碼不對、沒填名字等其他錯誤要照實講
            fails.push(DATA[i][1] + "（" + (r.error || "後端回應異常") + "）");
          }
          next(i + 1);
        })
        .catch(function () { fails.push(DATA[i][1] + "（連不上後端）"); next(i + 1); });
    })(0);
  });

  /* 照片上傳 */
  $("#c-photos").addEventListener("change", function (e) {
    if (!ready()) { e.target.value = ""; return; }
    var files = Array.prototype.slice.call(e.target.files);
    if (!files.length) return;
    var done = 0, fails = [];
    (function next(i) {
      if (i >= files.length) {
        say(fails.length ? "照片傳好 " + done + " 張，失敗：" + fails.join("、") : "照片傳好 " + done + " 張。");
        e.target.value = "";
        return;
      }
      var f = files[i];
      say("照片上傳中 " + (i + 1) + "／" + files.length + "：" + f.name);
      if (f.size > 20 * 1024 * 1024) { fails.push(f.name + "（超過 20MB）"); next(i + 1); return; }
      f.arrayBuffer().then(function (buf) {
        return call({ kind: "photo", name: f.name, mime: f.type || "application/octet-stream", data: b64(new Uint8Array(buf)) });
      }).then(function (r) { r.ok ? done++ : fails.push(f.name + "（" + r.error + "）"); next(i + 1); })
        .catch(function () { fails.push(f.name + "（連不上後端）"); next(i + 1); });
    })(0);
  });

  /* 看雲端上有什麼 */
  $("#c-list").addEventListener("click", function () {
    if (!ready()) return;
    say("查詢中…");
    call({ action: "list" }).then(function (r) {
      if (!r.ok) { say(r.error); return; }
      if (!r.files.length) { say("雲端上還沒有你的檔案。"); return; }
      say("雲端上有 " + r.files.length + " 個檔：" + r.files.map(function (f) {
        return f.name + "（" + Math.max(1, Math.round(f.size / 1024)) + " KB）";
      }).join("、"));
    }).catch(function () { say("連不上後端：網址對嗎？"); });
  });

  ["c-url", "c-token", "c-name"].forEach(function (id) {
    document.getElementById(id).addEventListener("change", saveCfg);
  });
})();

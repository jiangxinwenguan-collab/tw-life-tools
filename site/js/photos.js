/* 照片整理：全程在本機瀏覽器處理，不上傳。
   選資料夾（File System Access API）→ 掃描 → SHA-256 完全重複 → dHash 相似 →
   模糊偵測（拉普拉斯變異數，僅供參考）→ EXIF 拍攝時間/相機 → 截圖、佔空間排行 →
   勾選後搬到 _待刪除（可復原上一次）或永久刪除 */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const IMG_RE = /\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?)$/i;
  const fmtMB = b => (b / 1048576).toLocaleString("zh-TW", { maximumFractionDigits: 1 }) + " MB";
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  let rootHandle = null;
  let files = [];      // {name, path, size, mtime, handle, parent, file, hash?, ph?, blur?, exifDate?, camera?, isShot}
  let byPath = {};
  let dupGroups = [];  // 完全相同
  let simGroups = [];  // 相似（不含完全相同已涵蓋的）
  let lastMove = [];   // 上一次搬移紀錄 {trashName, origName, parent}

  if (!window.showDirectoryPicker) {        // 手機或不支援的瀏覽器：只留「選取照片分析」
    $("#ph-pick").hidden = true;
    $("#ph-desktop-note").hidden = true;
  }

  // 掃描期間停用兩個入口，避免同時跑兩次
  let busy = false;
  function setBusy(on) {
    busy = on;
    $("#ph-pick").disabled = on;
    $("#ph-file").disabled = on;
    const lb = document.querySelector('label[for="ph-file"]');
    if (lb) { lb.style.pointerEvents = on ? "none" : ""; lb.style.opacity = on ? ".5" : ""; }
  }

  $("#ph-pick").addEventListener("click", async () => {
    if (busy) return;
    let handle;
    try {
      handle = await window.showDirectoryPicker();
    } catch (e) {
      $("#ph-progress").textContent = e && e.name === "AbortError"
        ? "沒有選到資料夾（視窗被取消了），再按一次「選擇照片資料夾」就可以重選。"
        : "無法讀取資料夾：" + (e && e.message ? e.message : e) + "。可能是「允許檢視檔案」被按了「封鎖」，再按一次按鈕重試。";
      return;
    }
    rootHandle = handle;
    setBusy(true);
    try {
      await scan();
    } catch (e) {
      $("#ph-progress").textContent = "掃描失敗：" + (e && e.message ? e.message : e);
    } finally {
      setBusy(false);
    }
  });

  async function scan() {
    files = []; dupGroups = []; simGroups = []; byPath = {};
    $("#ph-result").hidden = true;
    const prog = $("#ph-progress");
    prog.textContent = "掃描中…";
    async function walk(dir, path) {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === "directory") {
          if (name === "_待刪除" || name.startsWith(".")) continue;
          await walk(handle, path + name + "/");
        } else if (IMG_RE.test(name)) {
          const f = await handle.getFile();
          files.push({ name, path: path + name, size: f.size, mtime: f.lastModified, handle, parent: dir, file: f });
          if (files.length % 50 === 0) prog.textContent = "掃描中…已找到 " + files.length + " 張";
        }
      }
    }
    await walk(rootHandle, "");
    await finishScan(prog, "這個資料夾裡沒有找到照片檔。");
  }

  // 手機模式：從相簿選一批照片（只能讀，分析後列清單）
  $("#ph-file").addEventListener("change", async e => {
    const list = [...e.target.files];
    e.target.value = "";
    if (!list.length || busy) return;
    rootHandle = null;
    files = []; dupGroups = []; simGroups = []; byPath = {}; lastMove = [];
    $("#ph-result").hidden = true;
    const seen = {};
    for (const f of list) {
      const n = (seen[f.name] = (seen[f.name] || 0) + 1);   // 同名照片（相簿常見）給編號避免互相蓋掉
      files.push({ name: f.name, path: n > 1 ? f.name + "（" + n + "）" : f.name, size: f.size, mtime: f.lastModified, handle: null, parent: null, file: f });
    }
    setBusy(true);
    try {
      await finishScan($("#ph-progress"), "選到的檔案裡沒有照片。");
    } catch (err) {
      $("#ph-progress").textContent = "分析失敗：" + (err && err.message ? err.message : err);
    } finally {
      setBusy(false);
    }
  });

  async function finishScan(prog, emptyMsg) {
    if (!files.length) { prog.textContent = emptyMsg; return; }
    byPath = {};
    for (const f of files) byPath[f.path] = f;
    prog.textContent = "共 " + files.length + " 張，比對完全相同的重複…";
    await findDuplicates(prog);
    await analyze(prog);
    render();
    prog.textContent = "";
  }

  async function sha256(file) {
    const buf = await file.arrayBuffer();
    const h = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, "0")).join("");
  }

  async function findDuplicates(prog) {
    const bySize = {};
    for (const f of files) (bySize[f.size] = bySize[f.size] || []).push(f);
    const candidates = Object.values(bySize).filter(g => g.length > 1).flat();
    let done = 0;
    const byHash = {};
    for (const f of candidates) {
      f.hash = await sha256(f.file);
      (byHash[f.hash] = byHash[f.hash] || []).push(f);
      done++;
      if (done % 10 === 0) prog.textContent = "比對重複中… " + done + "/" + candidates.length;
    }
    dupGroups = Object.values(byHash).filter(g => g.length > 1);
    for (const g of dupGroups) g.sort((a, b) => a.path.localeCompare(b.path));
  }

  // ── 影像分析：dHash（9×8 差異雜湊）＋ 拉普拉斯變異數（模糊程度） ──
  const c9 = document.createElement("canvas"); c9.width = 9; c9.height = 8;
  const x9 = c9.getContext("2d", { willReadFrequently: true });
  const c64 = document.createElement("canvas"); c64.width = 64; c64.height = 64;
  const x64 = c64.getContext("2d", { willReadFrequently: true });
  function grayOf(ctx, w, h) {
    const d = ctx.getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    return g;
  }
  function dhashOf(g) {            // 9×8 → 64 bit，存成兩個 32 位整數
    let hi = 0, lo = 0, bit = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const b = g[y * 9 + x] > g[y * 9 + x + 1] ? 1 : 0;
      if (bit < 32) hi = (hi << 1) | b; else lo = (lo << 1) | b;
      bit++;
    }
    return [hi >>> 0, lo >>> 0];
  }
  function popcnt(n) { n = n - ((n >> 1) & 0x55555555); n = (n & 0x33333333) + ((n >> 2) & 0x33333333); return ((n + (n >> 4)) & 0x0f0f0f0f) * 0x01010101 >>> 24; }
  function hamming(a, b) { return popcnt(a[0] ^ b[0]) + popcnt(a[1] ^ b[1]); }
  function lapVar(g, w, h) {       // 拉普拉斯（4 鄰）變異數：低＝可能模糊
    let sum = 0, sum2 = 0, n = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const v = 4 * g[y * w + x] - g[y * w + x - 1] - g[y * w + x + 1] - g[(y - 1) * w + x] - g[(y + 1) * w + x];
      sum += v; sum2 += v * v; n++;
    }
    const mean = sum / n;
    return sum2 / n - mean * mean;
  }

  // ── 最小 EXIF 解析（只拿 JPEG 的拍攝時間與相機型號） ──
  async function readExif(file) {
    const dv = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (dv.byteLength < 4 || dv.getUint16(0) !== 0xFFD8) return {};
    let off = 2;
    while (off + 4 <= dv.byteLength) {
      const marker = dv.getUint16(off);
      if ((marker & 0xFF00) !== 0xFF00) break;
      const size = dv.getUint16(off + 2);
      if (marker === 0xFFE1 && off + 10 < dv.byteLength &&
          dv.getUint32(off + 4) === 0x45786966 /* "Exif" */) {
        return parseTiff(dv, off + 10);
      }
      if (marker === 0xFFDA) break;             // 進入影像資料就停
      off += 2 + size;
    }
    return {};
  }
  function parseTiff(dv, base) {
    const out = {};
    try {
      const little = dv.getUint16(base) === 0x4949;
      const u16 = o => dv.getUint16(base + o, little);
      const u32 = o => dv.getUint32(base + o, little);
      const str = (o, len) => {
        let s = "";
        for (let i = 0; i < len && dv.getUint8(base + o + i); i++) s += String.fromCharCode(dv.getUint8(base + o + i));
        return s.trim();
      };
      function readIfd(ifdOff, want) {
        const n = u16(ifdOff);
        const got = {};
        for (let i = 0; i < n; i++) {
          const e = ifdOff + 2 + i * 12;
          const tag = u16(e);
          if (!(tag in want)) continue;
          const count = u32(e + 4);
          const valOff = count <= 4 ? e + 8 : u32(e + 8);
          got[tag] = { off: valOff, count };
        }
        return got;
      }
      const ifd0 = readIfd(u32(4), { 0x010F: 1, 0x0110: 1, 0x8769: 1 });
      const make = ifd0[0x010F] ? str(ifd0[0x010F].off, ifd0[0x010F].count) : "";
      const model = ifd0[0x0110] ? str(ifd0[0x0110].off, ifd0[0x0110].count) : "";
      if (make || model) out.camera = (model.startsWith(make) ? model : (make + " " + model)).trim();
      if (ifd0[0x8769]) {
        const exif = readIfd(u32(ifd0[0x8769].off), { 0x9003: 1 });
        if (exif[0x9003]) {
          const s = str(exif[0x9003].off, exif[0x9003].count);   // "YYYY:MM:DD HH:MM:SS"
          const m = s.match(/^(\d{4}):(\d{2}):(\d{2})/);
          if (m) out.exifDate = m[1] + m[2] + m[3];
        }
      }
    } catch (e) { /* 壞掉的 EXIF 就當沒有 */ }
    return out;
  }

  async function analyze(prog) {
    let i = 0;
    for (const f of files) {
      i++;
      if (i % 5 === 0) prog.textContent = "分析相似、模糊與拍攝資訊… " + i + "/" + files.length;
      try {
        const bmp = await createImageBitmap(f.file);
        f.w = bmp.width; f.h = bmp.height;
        x9.drawImage(bmp, 0, 0, 9, 8);
        f.ph = dhashOf(grayOf(x9, 9, 8));
        x64.drawImage(bmp, 0, 0, 64, 64);
        f.blur = lapVar(grayOf(x64, 64, 64), 64, 64);
        bmp.close();
      } catch (e) { /* 解不開（HEIC 等）就跳過影像分析 */ }
      if (/\.jpe?g$/i.test(f.name)) {
        try { Object.assign(f, await readExif(f.file)); } catch (e) {}
      }
      f.isShot = /screenshot|screen[ _-]?shot|螢幕擷取|螢幕截圖|截圖/i.test(f.name);
    }
    // 相似分組：完全相同群組只留第一張參與，其餘由「重複」處理
    const shadowed = new Set(dupGroups.flatMap(g => g.slice(1).map(f => f.path)));
    const pool = files.filter(f => f.ph && !shadowed.has(f.path));
    const parent = {};
    const find = p => parent[p] === p ? p : (parent[p] = find(parent[p]));
    for (const f of pool) parent[f.path] = f.path;
    for (let a = 0; a < pool.length; a++) for (let b = a + 1; b < pool.length; b++) {
      if (hamming(pool[a].ph, pool[b].ph) <= 6) parent[find(pool[a].path)] = find(pool[b].path);
    }
    const groups = {};
    for (const f of pool) (groups[find(f.path)] = groups[find(f.path)] || []).push(f);
    simGroups = Object.values(groups).filter(g => g.length > 1);
    for (const g of simGroups) g.sort((a, b) => b.size - a.size);   // 大的（通常較清楚）排前面
  }

  function thumb(f) {
    if (!f.url) { try { f.url = URL.createObjectURL(f.file); } catch (e) { f.url = ""; } }
    return f.url;
  }

  function itemHtml(f, opts) {
    const o = opts || {};
    return `<figure class="ph-item${o.checked ? " is-checked" : ""}${o.sel === false ? "" : " ph-item--sel"}" ${o.sel === false ? "" : `data-path="${esc(f.path)}"`}>
      <img src="${thumb(f)}" alt="${esc(f.name)}" loading="lazy" width="120" height="120">
      <figcaption><span>${esc(o.label || f.path)}</span><em class="num">${o.meta || fmtMB(f.size)}</em></figcaption>
      ${o.sel === false ? "" : `<b>${o.checked ? "✓ 移除" : "保留"}</b>`}
    </figure>`;
  }

  function render() {
    $("#ph-result").hidden = false;

    const total = files.reduce((n, f) => n + f.size, 0);
    const dupCount = dupGroups.reduce((n, g) => n + g.length - 1, 0);
    const dupSize = dupGroups.reduce((n, g) => n + g.slice(1).reduce((m, f) => m + f.size, 0), 0);
    const simCount = simGroups.reduce((n, g) => n + g.length, 0);
    $("#ph-stats").innerHTML = `
      <div class="bigfig"><p class="what">照片總數</p><p class="val">${files.length.toLocaleString("zh-TW")}<small> 張</small></p><p class="note">共 ${fmtMB(total)}</p></div>
      <div class="bigfig${dupCount ? " bigfig--best" : ""}"><p class="what">完全相同的重複</p><p class="val">${dupCount}<small> 張</small></p><p class="note">${dupCount ? "清掉可省 " + fmtMB(dupSize) : "沒有內容完全相同的照片"}</p></div>
      <div class="bigfig"><p class="what">相似照片</p><p class="val">${simCount}<small> 張</small></p><p class="note">${simGroups.length ? "分成 " + simGroups.length + " 組，自己挑要留哪張" : "沒有看起來很像的組"}</p></div>`;

    // 完全相同
    $("#dup-note").textContent = dupGroups.length
      ? "共 " + dupGroups.length + " 組。每組第一張預設保留，其餘預設勾選（勾選＝要移除）。點縮圖可切換。"
      : "沒有找到內容完全相同的照片。";
    $("#dup-groups").innerHTML = dupGroups.map(g =>
      `<div class="ph-group">${g.map((f, i) => itemHtml(f, { checked: i > 0 })).join("")}</div>`).join("");

    // 相似
    $("#sim-sec").hidden = !simGroups.length;
    $("#sim-note").textContent = simGroups.length
      ? "共 " + simGroups.length + " 組（構圖很接近、連拍或改尺寸過的照片）。預設都不勾，點縮圖勾選要移除的；每組檔案大的排前面。"
      : "";
    $("#sim-groups").innerHTML = simGroups.map(g =>
      `<div class="ph-group">${g.map(f => itemHtml(f, { meta: (f.w ? f.w + "×" + f.h + "，" : "") + fmtMB(f.size) })).join("")}</div>`).join("");

    // 可能模糊（拉普拉斯變異數最低的，門檻內才列；僅供參考）
    const blurry = files.filter(f => f.blur !== undefined && f.blur < 60).sort((a, b) => a.blur - b.blur).slice(0, 12);
    $("#blur-sec").hidden = !blurry.length;
    $("#blur-grid").innerHTML = blurry.map(f =>
      itemHtml(f, { meta: "清晰度 " + f.blur.toFixed(0) })).join("");

    // 截圖
    const shots = files.filter(f => f.isShot);
    $("#shot-sec").hidden = !shots.length;
    $("#shot-note").textContent = shots.length ? "從檔名認出 " + shots.length + " 張截圖（檔名有 screenshot、螢幕擷取、截圖等字樣）。" : "";
    $("#shot-grid").innerHTML = shots.map(f => itemHtml(f)).join("");

    // 佔空間排行
    const big = [...files].sort((a, b) => b.size - a.size).slice(0, 12);
    $("#big-grid").innerHTML = big.map(f => itemHtml(f)).join("");

    // 月份分類：優先用 EXIF 拍攝日期，沒有就用檔案修改時間
    const byMonth = {};
    let exifUsed = 0;
    for (const f of files) {
      let key;
      if (f.exifDate) { key = f.exifDate.slice(0, 4) + "-" + f.exifDate.slice(4, 6); exifUsed++; }
      else { const d = new Date(f.mtime); key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }
      (byMonth[key] = byMonth[key] || []).push(f);
    }
    $("#month-src").textContent = exifUsed
      ? exifUsed + " 張有拍攝時間（EXIF），其餘 " + (files.length - exifUsed) + " 張用檔案修改時間。"
      : "這批照片都沒有拍攝時間（EXIF），用檔案修改時間分類。";
    const months = Object.keys(byMonth).sort().reverse();
    $("#month-groups").innerHTML = months.map(m => {
      const g = byMonth[m];
      const cams = [...new Set(g.map(f => f.camera).filter(Boolean))];
      return `<details class="ph-month"${months.length <= 3 ? " open" : ""}>
        <summary>${m.replace("-", " 年 ")} 月<em class="num">　${g.length} 張，${fmtMB(g.reduce((n, f) => n + f.size, 0))}</em>${cams.length ? `<em>　${esc(cams.slice(0, 3).join("、"))}</em>` : ""}</summary>
        <div class="ph-grid">${g.slice(0, 60).map(f => itemHtml(f, { sel: false, label: f.name })).join("")}
          ${g.length > 60 ? `<p class="result-note">（只顯示前 60 張）</p>` : ""}</div>
      </details>`;
    }).join("");

    // 手機（唯讀）模式：藏搬移與刪除，改顯示說明
    const readOnly = !rootHandle;
    $("#dup-move").hidden = readOnly;
    $("#dup-delete").hidden = readOnly;
    $("#mobile-note").hidden = !readOnly;
    $("#undo-move").hidden = readOnly || !lastMove.length;
    updateCount();
  }

  // ── 勾選與動作 ──
  function selectedFiles() {
    return [...document.querySelectorAll("#ph-result .ph-item.is-checked[data-path]")]
      .map(el => byPath[el.dataset.path]).filter(Boolean);
  }
  function updateCount() {
    const sel = selectedFiles();
    $("#act-count").textContent = "已勾選 " + sel.length + " 張（" + fmtMB(sel.reduce((n, f) => n + f.size, 0)) + "）";
  }
  $("#ph-result").addEventListener("click", e => {
    const fig = e.target.closest(".ph-item--sel[data-path]");
    if (!fig) return;
    fig.classList.toggle("is-checked");
    // 同一張照片可能出現在多個區塊，同步所有同路徑的勾選
    const on = fig.classList.contains("is-checked");
    document.querySelectorAll(`#ph-result .ph-item--sel[data-path="${CSS.escape(fig.dataset.path)}"]`).forEach(el => {
      el.classList.toggle("is-checked", on);
      el.querySelector("b").textContent = on ? "✓ 移除" : "保留";
    });
    updateCount();
  });

  async function ensureWrite() {
    const p = await rootHandle.requestPermission({ mode: "readwrite" });
    if (p !== "granted") throw new Error("沒有取得寫入權限");
  }

  async function removeSelected(permanent) {
    const sel = selectedFiles();
    if (!sel.length) { alert("沒有勾選任何照片。"); return; }
    const what = permanent
      ? "永久刪除 " + sel.length + " 張照片？\n\n不會進資源回收桶，無法復原！"
      : "把 " + sel.length + " 張照片移到「_待刪除」資料夾？";
    if (!confirm(what)) return;
    if (permanent && !confirm("再確認一次：永久刪除、無法復原。確定？")) return;
    try {
      await ensureWrite();
      const prog = $("#ph-progress");
      let trash = null;
      if (!permanent) { trash = await rootHandle.getDirectoryHandle("_待刪除", { create: true }); lastMove = []; }
      let done = 0;
      for (const f of sel) {
        if (!permanent) {
          const newName = f.path.replace(/\//g, "＿");
          const dest = await trash.getFileHandle(newName, { create: true });
          const w = await dest.createWritable();
          await w.write(await f.file.arrayBuffer());
          await w.close();
          lastMove.push({ trashName: newName, origName: f.name, parent: f.parent });
        }
        await f.parent.removeEntry(f.name);
        done++;
        prog.textContent = (permanent ? "刪除中… " : "搬移中… ") + done + "/" + sel.length;
      }
      prog.textContent = "";
      alert((permanent ? "已永久刪除 " : "已移到 _待刪除 ") + done + " 張。重新掃描更新畫面。");
      await scan();
    } catch (err) {
      alert("處理失敗：" + err.message + "\n已完成的部分不受影響，建議重新掃描確認。");
      await scan();
    }
  }

  async function undoMove() {
    if (!lastMove.length) return;
    if (!confirm("把上一次搬移的 " + lastMove.length + " 張照片放回原位？")) return;
    try {
      await ensureWrite();
      const trash = await rootHandle.getDirectoryHandle("_待刪除");
      let done = 0;
      for (const m of lastMove) {
        const src = await trash.getFileHandle(m.trashName);
        const data = await (await src.getFile()).arrayBuffer();
        const dest = await m.parent.getFileHandle(m.origName, { create: true });
        const w = await dest.createWritable();
        await w.write(data);
        await w.close();
        await trash.removeEntry(m.trashName);
        done++;
        $("#ph-progress").textContent = "復原中… " + done + "/" + lastMove.length;
      }
      lastMove = [];
      $("#ph-progress").textContent = "";
      alert("已放回 " + done + " 張。重新掃描更新畫面。");
      await scan();
    } catch (err) {
      alert("復原失敗：" + err.message + "\n建議打開資料夾手動確認 _待刪除 裡剩什麼。");
      await scan();
    }
  }

  $("#dup-move").addEventListener("click", () => removeSelected(false));
  $("#dup-delete").addEventListener("click", () => removeSelected(true));
  $("#undo-move").addEventListener("click", undoMove);

  // 演算法自測掛鉤（網址帶 ?selftest 才存在，正常使用不影響）
  if (new URLSearchParams(location.search).has("selftest")) {
    window.__pt = { dhashOf, hamming, lapVar, grayOf, readExif, x9, x64 };
  }
})();

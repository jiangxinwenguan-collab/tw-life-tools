/* 照片整理：全程在本機瀏覽器處理，不上傳。
   選資料夾（File System Access API）→ 掃描影像 → SHA-256 找重複 → 月份分類 → 搬移/刪除 */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const IMG_RE = /\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?)$/i;
  const fmtMB = b => (b / 1048576).toLocaleString("zh-TW", { maximumFractionDigits: 1 }) + " MB";

  let rootHandle = null;
  let files = [];   // {name, path, size, mtime, handle, parent, url?}
  let dupGroups = []; // [[file,...], ...]

  if (!window.showDirectoryPicker) {
    $("#ph-unsupported").hidden = false;
    $("#ph-pick").disabled = true;
  }

  $("#ph-pick").addEventListener("click", async () => {
    try {
      rootHandle = await window.showDirectoryPicker();
    } catch (e) {
      $("#ph-progress").textContent = e && e.name === "AbortError"
        ? "沒有選到資料夾（視窗被取消了），再按一次「選擇照片資料夾」就可以重選。"
        : "無法讀取資料夾：" + (e && e.message ? e.message : e) + "。可能是「允許檢視檔案」被按了「封鎖」，再按一次按鈕重試。";
      return;
    }
    await scan();
  });

  async function scan() {
    files = [];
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
    if (!files.length) { prog.textContent = "這個資料夾裡沒有找到照片檔。"; return; }
    prog.textContent = "找到 " + files.length + " 張，開始比對重複…";
    await findDuplicates(prog);
    render();
    prog.textContent = "";
  }

  async function sha256(file) {
    const buf = await file.arrayBuffer();
    const h = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, "0")).join("");
  }

  async function findDuplicates(prog) {
    // 先用檔案大小分組，同大小的才算雜湊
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
    // 每組依路徑排序，第一張預設保留
    for (const g of dupGroups) g.sort((a, b) => a.path.localeCompare(b.path));
  }

  function thumb(f) {
    if (!f.url) f.url = URL.createObjectURL(f.file);
    return f.url;
  }

  function render() {
    $("#ph-result").hidden = false;

    const total = files.reduce((n, f) => n + f.size, 0);
    const dupCount = dupGroups.reduce((n, g) => n + g.length - 1, 0);
    const dupSize = dupGroups.reduce((n, g) => n + g.slice(1).reduce((m, f) => m + f.size, 0), 0);
    $("#ph-stats").innerHTML = `
      <div class="bigfig"><p class="what">照片總數</p><p class="val">${files.length.toLocaleString("zh-TW")}<small> 張</small></p><p class="note">共 ${fmtMB(total)}</p></div>
      <div class="bigfig${dupCount ? " bigfig--best" : ""}"><p class="what">重複照片</p><p class="val">${dupCount}<small> 張</small></p><p class="note">${dupCount ? "清掉可省 " + fmtMB(dupSize) : "沒有內容完全相同的照片"}</p></div>`;

    // 重複群組
    $("#dup-note").textContent = dupGroups.length
      ? "共 " + dupGroups.length + " 組。每組第一張預設保留，其餘預設勾選（勾選＝要移除）。點縮圖可切換。"
      : "沒有找到重複照片。";
    $("#dup-groups").innerHTML = dupGroups.map((g, gi) => `
      <div class="ph-group">
        ${g.map((f, i) => `
          <figure class="ph-item${i > 0 ? " is-checked" : ""}" data-g="${gi}" data-i="${i}">
            <img src="${thumb(f)}" alt="${f.name}" loading="lazy" width="120" height="120">
            <figcaption><span>${f.path}</span><em class="num">${fmtMB(f.size)}</em></figcaption>
            <b>${i > 0 ? "✓ 移除" : "保留"}</b>
          </figure>`).join("")}
      </div>`).join("");
    $("#dup-actions").hidden = !dupGroups.length;
    updateDupCount();

    // 月份分類
    const byMonth = {};
    for (const f of files) {
      const d = new Date(f.mtime);
      const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      (byMonth[key] = byMonth[key] || []).push(f);
    }
    const months = Object.keys(byMonth).sort().reverse();
    $("#month-groups").innerHTML = months.map(m => {
      const g = byMonth[m];
      return `<details class="ph-month"${months.length <= 3 ? " open" : ""}>
        <summary>${m.replace("-", " 年 ")} 月<em class="num">　${g.length} 張，${fmtMB(g.reduce((n, f) => n + f.size, 0))}</em></summary>
        <div class="ph-grid">${g.slice(0, 60).map(f => `
          <figure class="ph-item"><img src="${thumb(f)}" alt="${f.name}" loading="lazy" width="120" height="120">
          <figcaption><span>${f.name}</span></figcaption></figure>`).join("")}
          ${g.length > 60 ? `<p class="result-note">（只顯示前 60 張）</p>` : ""}</div>
      </details>`;
    }).join("");
  }

  function selectedDups() {
    const out = [];
    document.querySelectorAll(".ph-item.is-checked[data-g]").forEach(el => {
      out.push(dupGroups[Number(el.dataset.g)][Number(el.dataset.i)]);
    });
    return out;
  }
  function updateDupCount() {
    const sel = selectedDups();
    $("#dup-count").textContent = "已勾選 " + sel.length + " 張（" + fmtMB(sel.reduce((n, f) => n + f.size, 0)) + "）";
  }

  $("#dup-groups").addEventListener("click", e => {
    const fig = e.target.closest(".ph-item[data-g]");
    if (!fig) return;
    fig.classList.toggle("is-checked");
    fig.querySelector("b").textContent = fig.classList.contains("is-checked") ? "✓ 移除" : "保留";
    updateDupCount();
  });

  async function ensureWrite() {
    const p = await rootHandle.requestPermission({ mode: "readwrite" });
    if (p !== "granted") throw new Error("沒有取得寫入權限");
  }

  async function removeSelected(permanent) {
    const sel = selectedDups();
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
      if (!permanent) trash = await rootHandle.getDirectoryHandle("_待刪除", { create: true });
      let done = 0;
      for (const f of sel) {
        if (!permanent) {
          // 搬移＝複製到 _待刪除 再刪原檔（避免同名覆蓋，加上路徑前綴）
          const newName = f.path.replace(/\//g, "＿");
          const dest = await trash.getFileHandle(newName, { create: true });
          const w = await dest.createWritable();
          await w.write(await f.file.arrayBuffer());
          await w.close();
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

  $("#dup-move").addEventListener("click", () => removeSelected(false));
  $("#dup-delete").addEventListener("click", () => removeSelected(true));
})();

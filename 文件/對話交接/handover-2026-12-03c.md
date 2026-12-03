# 交接檔 2026-12-03c（主對話換手：用量到 42%）

## 1. 一句話現況
油價已併入每日自動更新、Actions 升到 Node 24 版、首頁頁尾改說明更新方式，全部上線並在 GitHub 實跑通過；無進行中工作。

## 2. 做到一半的事
無。原本想做的下一件（未開工）：**核對政府資料開放授權的顯名格式、補齊全站來源聲明**。第一個動作：讀 `data/來源.md` 第 4 節（寫著「確切附件格式沒讀到，上線前再核一次條款附件」），到 https://data.gov.tw/license 讀條款附件的顯名聲明格式，再對首頁頁尾（site/index.html 約 122 行，目前只列台電／能源署／人事總處／中油，漏了央行匯率、文化部活動、勞保健保、台北台中 YouBike 等）與各工具頁的出處文字逐一比對。

## 3. 這個對話完成的（都查得到）
- 接手前一棒（舊主對話 local_2a33cdf8… 已封存、遠端關，get_session 親眼看到 isArchived: true）。
- 7c269db：tools/build_oil.mjs（中油目前牌價 JSON＋歷史 XML，抓不到／四種油不齊／最後一筆≠目前牌價／筆數變少就保留舊檔、exit 0），併入 update-promos.yml；prodid 1=92、3=98、4=柴油已交叉驗證；data/來源.md 第 2 節、交接.md「自動更新」列已同步。
- ad24f3e：deploy-pages（checkout v7、configure-pages v6、upload-pages-artifact v5、deploy-pages v5）、update-promos（checkout v7、setup-node v7），依官方發佈說明確認破壞性改動不影響（v4 起不上傳隱藏檔，site/.hallmark 是設計工具資料夾，不上傳較好）；首頁頁尾「資料抓取 2026-12-01」改成「油價、匯率、活動每天早上自動更新；電價、辦公日曆照各機關公告。」；SW 版號 jdxs-v11。
- GitHub 實跑：部署 47055098411 成功、無 Node 20 警告；每日更新 47055097681 全步驟 success、油價步驟輸出正常、機器人提交 a459d12 已拉回本機。375／桌面都驗過無溢出。

## 4. 還沒落地的東西
無（本交接 commit 推送＋備份後；用 `git status`、`git log -1` 驗）。

## 5. 等使用者決定或操作的事
1. 【等使用者測】真機待驗 13 項：使用者照 `文件/真機待驗清單.md` 拿手機測，回「編號＋過／不過＋看到什麼」。收到後在清單上標記、不過的派工修。不擋其他工作。
2. 【不急，不要再問】YouBike 其他縣市：官網全台 JSON 沒公開授權，要用得寫信向 YouBike 拿書面同意。使用者 2026-12-03 說「不用」寫信稿＝維持只做台北台中。
3. 其餘見 `文件/待確認清單.md`（本次沒新增）。

## 6. 使用者這段期間的新指示與指正（原話）
- 「繼續下一步」（2026-12-03，三次）：照既有規則由主對話自己挑下一件直接做，沒有新指示。

## 7. 試過但行不通的
- 這個對話的工作目錄是專案資料夾，launch.json 在 `C:\Users\User\Documents\.claude\`，所以 `preview_start` 找不到設定 → 改用 Bash 背景跑 `py -m http.server 8642 --directory "C:/Users/User/Documents/tw-life-tools/site"`，用完 TaskStop。file:// 開會變靜態快照、JS 不跑，不能用來驗證動態文字。
- PowerShell 用 `git commit -F -` 加 here-string 會失敗（被當成 pathspec）→ 訊息寫進 scratchpad 檔再 `git commit -F 檔案路徑`。
- 手動觸發的每日更新「安裝相依與 Chromium」一次跑了約 7 分鐘（前一次 1 分半），最後成功；推測是 GitHub apt 下載慢，沒驗證。之後若天天都慢再處理。
- `git pull` 在 PowerShell 回 exit 255（stderr 換行警告），實際已同步，用 `git status -sb` 確認。

## 8. 細節去哪找
本對話 session id：local_37aef559-5ceb-4e34-930d-da8f8cfc3a5a。關鍵字：「build_oil」「Node 24」「checkout@v7」「頁尾」。

## 9. 子對話清單
無（只用 Agent 工具的 s-worker 子代理寫 build_oil.mjs，已結束）。

## 10. 排程與背景工作
無掛在本對話下的排程與背景程序（預覽伺服器已停）。GitHub Actions 每日 08:30 更新照常跑，與本對話無關。

## 11. 瀏覽器登入狀態
- 內建窗格：只開本站 localhost 分頁（伺服器已停）、一個 file:// 靜態快照分頁。沒登入任何網站；console.firebase.google.com 本對話沒檢查。
- 使用者 Chrome：本對話沒用。

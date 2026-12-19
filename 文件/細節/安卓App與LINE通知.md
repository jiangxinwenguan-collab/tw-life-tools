# 安卓 App 與 LINE 通知整合

使用者要的：做在生活小幫手裡，轉成 APK 自己裝。

## 功能
- 讀 LINE 通知 → 一個對話一則通知，展開看得到最近 8 則；兩個以上對話會多一則收合標題。
- 預覽頁（LineActivity）：每個對話一張卡，先顯示 3 則、可展開；在這裡看不會已讀，按「開 LINE」才會。
- 手錶（使用者戴小米，要多相容其他牌子）：兩種發法，依手機裝的手錶 App 自動選，也能手動切換；頁面有「傳測試通知」。
  - 標準：Wear OS、三星。同一則通知更新內容、分組。
  - 相容：小米、Zepp、Garmin、華為、Fitbit、OHealth、Withings、Suunto、VeryFit、Gadgetbridge。每次有新訊息就換新編號重發、不分組、通知時間一定比上一則新、最新訊息排最上面。
- 預設收掉 LINE 原本的通知（不然手機和手錶各出現兩次），可關。來電、讀不出內容、自己沒有通知權限時，一律保留 LINE 原本的。鎖定時也先保留、解鎖才收（1.0.2，可關）：使用者真機回報鎖屏時完全沒通知、亮屏有，推測是小米預設不讓新裝的 App 顯示在鎖定畫面（程式讀不到這個設定，沒驗證）；頁面有「通知設定」和「關螢幕測試」。

## 檔案（`android/`，原生 Java）
| 檔 | 做什麼 |
|---|---|
| line/LineParser | 通知拆成訊息；先用 MessagingStyle，沒有才用標題＋內文 |
| line/LineStore | 手機內資料庫，留 7 天、去重；清除會抹掉原文 |
| line/LineNotifier | 重新發通知、收合標題、測試通知 |
| line/LineListener | 監聽服務，只看 `jp.naver.line.android` |
| line/WatchApps | 認得的手錶 App 清單與相容模式判斷；加牌子改這裡＋AndroidManifest 的 queries |
| line/LineActivity | 預覽頁、權限引導、設定 |
| check.cmd | 編譯＋lint＋模擬測試，不產生 APK（出 APK 用 make-apk.cmd）；畫面截圖在 `app/build/shots/` |

開發工具沿用 markpilot 的 `C:\Users\User\android-dev`（JDK 21＋SDK 36），不用 Android Studio。

## 決定與理由
- 訊息畫面做原生、不放進網頁：網站會載入外部程式碼，LINE 內容不該讓網頁碰到。App 目前沒有網路權限、也不進 Google 備份。
- 點整合後的通知是進預覽頁，不是直接開 LINE，避免不小心已讀。
- 相容模式的依據：Gadgetbridge 原始碼（NotificationListener.java，2026-12-14 讀）會丟掉時間沒比上一則新的通知、不轉送收合標題；小米官方說明是把手機通知列的內容轉到手錶（mi.com 支援頁 KA-13113）。其他牌子的 App 不公開做法，沒驗證。
- 不做通知上直接回覆：回覆會不會變已讀沒有確認。

## 限制
- 只讀得到通知裡有的：LINE 關掉通知、把聊天室設成靜音不通知、或關掉「顯示訊息內容」的，這裡也看不到。安裝前的舊訊息也沒有。
- 手錶 App 若關掉 LINE（避免震兩次），LINE 來電也不會上手錶。
- 貼圖、照片只有文字說明。
- 收掉原通知後，在 LINE 裡看過不會同步清掉這邊的預覽，要按「清除」或「開 LINE」。
- Android 15 起系統會遮住含驗證碼的通知，這種保留原通知。
- LINE 的通知格式沒有公開，真機沒驗過；格式不合時用預覽頁的「複製診斷資料」（不含訊息）回報。

## 打包（2026-12-14 打出 1.0）
- 做法：`android/make-apk.cmd` 跑測試、lint、出正式 APK；成品另存 `私人/APK/`。每次出新版把 `app/build.gradle` 的 versionCode 加 1。
- 1.0 在真機一開就當：androidbrowserhelper 2.8.0 每次開啟都會切換 ManageDataLauncherActivity，App 沒宣告就當掉（官方 PR 651 已修，2026-12-15 查還沒發新版）。1.0.1 起在 AndroidManifest 宣告函式庫要用的三個畫面，並關掉會故意當掉的 QualityEnforcer。模擬環境測不出這種當機，`WebTest` 改查有沒有宣告；升級函式庫前先對官方 demo 的 AndroidManifest。
- 網站用 Chrome 的 Trusted Web Activity 開（`web/WebActivity`，Google 官方 androidbrowserhelper 2.8.0）：登入在 Chrome 裡完成，不會被 Google 擋；App 自己仍沒有網路權限。只會開自己的網站，外面傳來的網址不採用。改網站不用重打 APK。
- 進 LINE 訊息：網站「更多」頁（App 開過一次、帶 `src=apk` 後這支手機就長期顯示）、長按圖示、點通知。
- 從別的 App 分享文字 →「加到待去清單」。
- 簽章：`私人/安卓簽章/`（jdxs.p12＋sign.properties，不進 git，隨備份到 F 槽）。弄丟就不能直接更新，要解除安裝重裝。憑證 SHA-256：`07:9C:01:AF:7E:3B:DF:59:FD:AB:92:3A:2C:C9:41:E2:CE:2D:1F:AE:DA:B9:F2:18:3F:96:E9:55:72:8A:B0:94`。
- 1.0.4 起開 life.jiangxinlab.com，驗證檔是 `site/.well-known/assetlinks.json`（2026-12-17 Google 的 assetlinks:check 回 linked: true）；換簽章兩份都要改。
- 去掉上方網址列（1.0.3 以前的舊網址）：驗證檔放在公開倉庫 `jiangxinwenguan-collab/jiangxinwenguan-collab.github.io` 的 `/.well-known/assetlinks.json`（2026-12-14 開，Google 的 assetlinks:check 回 linked: true）。倉庫不能刪；換簽章就要改裡面的指紋。真機還沒看。
- 套件識別碼 `tw.jdxs.life`：上 Google Play 後不能改。
- 這台電腦沒開虛擬化、跑不動模擬器。使用者真機 2026-12-15：1.0.1 打得開、亮屏時 LINE 整合通知有出現；1.0.2 鎖屏有通知，但縮成小條（頭像、名字、內容），測試通知也一樣，關掉懸浮通知沒差；原因不明。1.0.3 加「試 4 種樣式」（`line/StyleTest`，找到後可拿掉）等使用者回報哪種正常：A 最單純、B MessagingStyle、C 一般重要性頻道、D 自己排版；四種都小就是手機的鎖屏樣式。手錶、登入、網址列還沒回報。

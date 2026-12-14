# 安卓 App 與 LINE 通知整合

使用者要的：做在精打細算裡，最後轉成 APK；**先不打包 APK，等所有新功能寫完再一次打包**（2026-12-14）。

## 功能
- 讀 LINE 通知 → 一個對話一則通知，展開看得到最近 8 則；兩個以上對話會多一則收合標題。
- 預覽頁（LineActivity）：每個對話一張卡，先顯示 3 則、可展開；在這裡看不會已讀，按「開 LINE」才會。
- 手錶（使用者戴小米，要多相容其他牌子）：兩種發法，依手機裝的手錶 App 自動選，也能手動切換；頁面有「傳測試通知」。
  - 標準：Wear OS、三星。同一則通知更新內容、分組。
  - 相容：小米、Zepp、Garmin、華為、Fitbit、OHealth、Withings、Suunto、VeryFit、Gadgetbridge。每次有新訊息就換新編號重發、不分組、通知時間一定比上一則新、最新訊息排最上面。
- 預設收掉 LINE 原本的通知（不然手機和手錶各出現兩次），可關。來電、讀不出內容、自己沒有通知權限時，一律保留 LINE 原本的。

## 檔案（`android/`，原生 Java）
| 檔 | 做什麼 |
|---|---|
| line/LineParser | 通知拆成訊息；先用 MessagingStyle，沒有才用標題＋內文 |
| line/LineStore | 手機內資料庫，留 7 天、去重；清除會抹掉原文 |
| line/LineNotifier | 重新發通知、收合標題、測試通知 |
| line/LineListener | 監聽服務，只看 `jp.naver.line.android` |
| line/WatchApps | 認得的手錶 App 清單與相容模式判斷；加牌子改這裡＋AndroidManifest 的 queries |
| line/LineActivity | 預覽頁、權限引導、設定 |
| check.cmd | 編譯＋lint＋模擬測試，**不產生 APK**；畫面截圖在 `app/build/shots/` |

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

## 打包時才做
- 網站怎麼包進 App：Google 不允許在一般 WebView 裡登入，而本站強制登入；候選是 TWA（要在網域根目錄放驗證檔，GitHub Pages 專案頁放不到根目錄）或 WebView＋原生 Google 登入（要在 Firebase 登記 App）。還沒決定。
- 簽章金鑰要固定並備份，換了就不能直接更新、要解除安裝重裝。
- 套件識別碼暫定 `tw.jdxs.life`，裝到手機前確認；上 Google Play 後不能改。

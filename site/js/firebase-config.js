/* Firebase 專案設定（jdxs-family）。
   這組值是公開的「專案識別碼」，不是密碼——Firebase 官方設計本來就放前端；
   資料的防護靠 Firestore 安全規則（repo 根目錄 firestore.rules）。 */
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyBkH0jTAGu1aymN34GVqoEd1neb-IuF_nY",
  authDomain: "jdxs-family.firebaseapp.com",
  projectId: "jdxs-family",
  storageBucket: "jdxs-family.firebasestorage.app",
  messagingSenderId: "580448743294",
  appId: "1:580448743294:web:59ccd7e48cc549070fcd2f",
};

/* 網頁推播的公開金鑰（VAPID，Firebase 控制台 → 專案設定 → Cloud Messaging → Web Push 憑證）。
   這是公開值不是密碼；空字串＝還沒設定，「通知我」按鈕會說明還在設定中。 */
window.FIREBASE_VAPID = "BG8TcKXYQCiiVIu5rAgef0DSGLMfb3G9U0wLGIWmmk8w4ffm_kYDXbQ92ACD-BVD4Mq5uEoaKybEs8ZC54UuTdU";

package tw.jdxs.life.web;

import android.content.Intent;
import android.net.Uri;

import androidx.browser.customtabs.CustomTabsCallback;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** 開網站：用 Chrome 的 Trusted Web Activity，登入與資料跟 Chrome 共用。從別的 App 分享進來就開待去清單。 */
public final class WebActivity extends LauncherActivity {
    static final String SITE = "https://jiangxinwenguan-collab.github.io/tw-life-tools/";
    private static final int MAX = 2000;   // 分享內容太長會讓網址開不起來

    @Override
    protected Uri getLaunchingUrl() {
        return urlFor(getIntent());
    }

    /** 預設的 QualityEnforcer 會在網頁讀不到（404、斷線、網域驗證沒過）時故意讓 App 當掉；換成什麼都不做的，留在 Chrome 的錯誤頁。 */
    @Override
    protected CustomTabsCallback getCustomTabsCallback() {
        return new CustomTabsCallback();
    }

    /** src=apk 讓網站知道是從 App 開的（更多頁才顯示「LINE 訊息」）。外面傳來的網址不採用，只會開自己的網站。 */
    static Uri urlFor(Intent i) {
        if (i != null && Intent.ACTION_SEND.equals(i.getAction())) {
            return Uri.parse(SITE + "wanted.html").buildUpon()
                    .appendQueryParameter("src", "apk")
                    .appendQueryParameter("title", cut(i.getCharSequenceExtra(Intent.EXTRA_SUBJECT)))
                    .appendQueryParameter("text", cut(i.getCharSequenceExtra(Intent.EXTRA_TEXT)))
                    .build();
        }
        String page = i == null ? null : i.getStringExtra("page");
        if (page == null || !page.matches("[a-z]{1,20}\\.html")) page = "index.html";
        return Uri.parse(SITE + page + "?src=apk");
    }

    private static String cut(CharSequence s) {
        if (s == null) return "";
        return s.length() > MAX ? s.subSequence(0, MAX).toString() : s.toString();
    }
}

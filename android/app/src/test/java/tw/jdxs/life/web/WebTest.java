package tw.jdxs.life.web;

import static org.junit.Assert.assertEquals;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.content.ComponentName;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.net.Uri;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.shadows.ShadowPackageManager;

@RunWith(RobolectricTestRunner.class)
public class WebTest {
    /** 裝一個假的 Chrome，真的把畫面跑起來，看交給瀏覽器的是哪個網址。 */
    private static Uri launch(Intent i) {
        Application app = RuntimeEnvironment.getApplication();
        ShadowPackageManager pm = shadowOf(app.getPackageManager());
        PackageInfo chrome = new PackageInfo();
        chrome.packageName = "com.android.chrome";
        chrome.versionName = "140.0";
        chrome.applicationInfo = new ApplicationInfo();
        chrome.applicationInfo.packageName = chrome.packageName;
        pm.installPackage(chrome);
        ComponentName tab = new ComponentName("com.android.chrome", "Tab");
        pm.addActivityIfNotPresent(tab);
        IntentFilter web = new IntentFilter(Intent.ACTION_VIEW);
        web.addCategory(Intent.CATEGORY_DEFAULT);
        web.addCategory(Intent.CATEGORY_BROWSABLE);
        web.addDataScheme("http");
        web.addDataScheme("https");
        try { pm.addIntentFilterForActivity(tab, web); } catch (Exception e) { throw new AssertionError(e); }
        i.setClass(app, WebActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // 用完要關：還開著時再點圖示，函式庫只會把它叫回前面、不重開
        Robolectric.buildActivity(WebActivity.class, i).setup().pause().stop().destroy();
        Intent out;
        while ((out = shadowOf(app).getNextStartedActivity()) != null) {
            if (out.getData() != null && "https".equals(out.getData().getScheme())) return out.getData();
        }
        return null;
    }

    @Test
    public void 點圖示真的會開網站() {
        assertEquals(WebActivity.SITE + "index.html?src=apk", String.valueOf(launch(new Intent(Intent.ACTION_MAIN))));
    }

    @Test
    public void 分享進來真的會開待去清單() {
        Uri u = launch(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "阜杭豆漿 https://maps.app.goo.gl/x"));
        assertEquals("阜杭豆漿 https://maps.app.goo.gl/x", u.getQueryParameter("text"));
    }

    @Test
    public void 平常開首頁() {
        assertEquals(WebActivity.SITE + "index.html?src=apk", WebActivity.urlFor(new Intent(Intent.ACTION_MAIN)).toString());
    }

    @Test
    public void 分享開待去清單_內容不走樣() {
        String text = "鼎泰豐 信義店\n106臺北市大安區信義路二段277號\nhttps://maps.app.goo.gl/abc?g_st=ac&x=1";
        Uri u = WebActivity.urlFor(new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_SUBJECT, "鼎泰豐 & 信義店").putExtra(Intent.EXTRA_TEXT, text));
        assertEquals("/tw-life-tools/wanted.html", u.getPath());
        assertEquals("鼎泰豐 & 信義店", u.getQueryParameter("title"));
        assertEquals(text, u.getQueryParameter("text"));
    }

    @Test
    public void 不會被騙去開別的網址() {
        assertEquals("jiangxinwenguan-collab.github.io", WebActivity.urlFor(new Intent(Intent.ACTION_VIEW, Uri.parse("https://evil.example/"))).getHost());
        assertEquals(WebActivity.SITE + "index.html?src=apk", WebActivity.urlFor(new Intent().putExtra("page", "../../x")).toString());
    }

    /** 真的手機：函式庫每次開啟都會去切換 ManageDataLauncherActivity，沒宣告就當掉（1.0 打不開的原因）；模擬環境不會當，所以直接查有沒有宣告。 */
    @Test
    public void 函式庫要用的畫面都有宣告() throws Exception {
        Application app = RuntimeEnvironment.getApplication();
        for (String name : new String[]{"ManageDataLauncherActivity", "FocusActivity", "NotificationPermissionRequestActivity"}) {
            app.getPackageManager().getActivityInfo(
                    new ComponentName(app, "com.google.androidbrowserhelper.trusted." + name), 0);
        }
    }
}

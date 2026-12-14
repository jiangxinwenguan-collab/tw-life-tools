package tw.jdxs.life.line;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.View;
import android.view.ViewGroup;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.io.FileOutputStream;
import java.util.List;

/** 用假的 LINE 通知測整條流程。真機上 LINE 的通知格式還沒確認，這裡涵蓋兩種可能的格式。 */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 35, qualifiers = "zh-rTW-w375dp-h812dp-xhdpi")
public class LineTest {
    private Application c;
    private NotificationManager nm;
    private long now;

    @Before
    public void setUp() {
        c = RuntimeEnvironment.getApplication();
        nm = LineNotifier.manager(c);
        LineStore.reset();
        LineNotifier.openers.clear();
        LineNotifier.avatars.clear();
        now = System.currentTimeMillis();
        Shadows.shadowOf(nm).setNotificationsEnabled(true);
    }

    @After
    public void tearDown() {
        LineStore.reset();
    }

    /** 舊式：標題＋內文 */
    private Notification plain(String title, String text, long when) {
        return new NotificationCompat.Builder(c, "x").setSmallIcon(android.R.drawable.ic_dialog_email)
                .setContentTitle(title).setContentText(text).setWhen(when).build();
    }

    private Notification posted(String conv) {
        return Shadows.shadowOf(nm).getNotification(conv, LineNotifier.ID);
    }

    private static List<NotificationCompat.MessagingStyle.Message> messages(Notification n) {
        return NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n).getMessages();
    }

    @Test
    public void samePersonMessagesAccumulate() {
        LineListener.handle(c, plain("小明", "在嗎", now - 3000), now);
        LineListener.handle(c, plain("小明", "晚上吃什麼", now - 2000), now);
        LineListener.handle(c, plain("小明", "火鍋？", now - 1000), now);
        Notification n = posted("n:小明");
        assertEquals(3, messages(n).size());
        assertEquals("在嗎", messages(n).get(0).getText().toString());
        assertEquals("火鍋？", messages(n).get(2).getText().toString());
        // 只讀標題與內文的手錶也要有東西
        assertEquals("小明", n.extras.getCharSequence(Notification.EXTRA_TITLE).toString());
        assertEquals("火鍋？", n.extras.getCharSequence(Notification.EXTRA_TEXT).toString());
    }

    @Test
    public void differentPeopleGetOwnNotificationPlusSummary() {
        LineListener.handle(c, plain("小明", "在嗎", now - 3000), now);
        assertNull(posted(LineNotifier.TAG_SUMMARY));
        LineListener.handle(c, plain("阿姨", "明天回來吃飯", now - 2000), now);
        assertNotNull(posted("n:小明"));
        assertNotNull(posted("n:阿姨"));
        Notification s = posted(LineNotifier.TAG_SUMMARY);
        assertTrue((s.flags & Notification.FLAG_GROUP_SUMMARY) != 0);
        assertEquals("2 個對話，2 則訊息", s.extras.getCharSequence(Notification.EXTRA_TITLE).toString());
    }

    @Test
    public void watchCanReceive() {
        LineListener.handle(c, plain("小明", "在嗎", now), now);
        Notification n = posted("n:小明");
        assertEquals("不能是只限本機", 0, n.flags & Notification.FLAG_LOCAL_ONLY);
        assertEquals(LineNotifier.GROUP, n.getGroup());
        assertEquals(NotificationManager.IMPORTANCE_HIGH, nm.getNotificationChannel(LineNotifier.CHANNEL).getImportance());
        assertEquals("鎖定畫面不露出內容", "LINE 有新訊息",
                n.publicVersion.extras.getCharSequence(Notification.EXTRA_TITLE).toString());
    }

    @Test
    public void repostedNotificationIsNotDuplicated() {
        LineListener.handle(c, plain("小明", "在嗎", now), now);
        LineListener.handle(c, plain("小明", "在嗎", now), now + 5000);
        assertEquals(1, messages(posted("n:小明")).size());
        LineListener.handle(c, plain("小明", "在嗎", now + 60), now + 6000);
        assertEquals("同一句話傳兩次要留兩則", 2, messages(posted("n:小明")).size());
    }

    @Test
    public void messagingStyleGroupKeepsSenders() {
        NotificationCompat.MessagingStyle st = new NotificationCompat.MessagingStyle(new Person.Builder().setName("我").build())
                .setConversationTitle("家人群").setGroupConversation(true)
                .addMessage("到家了", now - 2000, new Person.Builder().setName("爸").build())
                .addMessage("好", now - 1500, (Person) null)
                .addMessage("幫我買蛋", now - 1000, new Person.Builder().setName("媽").build());
        Notification src = new NotificationCompat.Builder(c, "x").setSmallIcon(android.R.drawable.ic_dialog_email).setStyle(st).build();
        LineListener.handle(c, src, now);
        Notification n = posted("n:家人群");
        assertEquals(2, messages(n).size());
        assertEquals("媽", messages(n).get(1).getPerson().getName().toString());
        assertEquals("幫我買蛋", n.extras.getCharSequence(Notification.EXTRA_TEXT).toString());
        String title = n.extras.getCharSequence(Notification.EXTRA_TITLE).toString();
        assertTrue("只讀標題的手錶也看得出群組和寄件人：" + title, title.contains("家人群") && title.contains("媽"));
    }

    @Test
    public void callsSummariesAndEmptyAreLeftAlone() {
        Notification call = plain("小明", "LINE 語音通話來電", now);
        call.category = Notification.CATEGORY_CALL;
        assertNull(LineListener.handle(c, call, now));
        Notification sum = plain("LINE", "2 則新訊息", now);
        sum.flags |= Notification.FLAG_GROUP_SUMMARY;
        assertNull(LineListener.handle(c, sum, now));
        assertNull(LineListener.handle(c, plain("小明", null, now), now));
        assertEquals(0, LineStore.get(c).conversations().size());
    }

    @Test
    public void originalIsKeptWhenWeCannotNotify() {
        assertTrue(LineListener.shouldHide(c));
        Shadows.shadowOf(nm).setNotificationsEnabled(false);
        assertFalse("自己發不出通知時不能收掉 LINE 的", LineListener.shouldHide(c));
        Shadows.shadowOf(nm).setNotificationsEnabled(true);
        LineStore.prefs(c).edit().putBoolean(LineListener.PREF_HIDE, false).commit();
        assertFalse(LineListener.shouldHide(c));
    }

    private void install(String pkg) {
        android.content.pm.PackageInfo i = new android.content.pm.PackageInfo();
        i.packageName = pkg;
        Shadows.shadowOf(c.getPackageManager()).installPackage(i);
    }

    private android.service.notification.StatusBarNotification only(String conv) {
        android.service.notification.StatusBarNotification hit = null;
        for (android.service.notification.StatusBarNotification s : nm.getActiveNotifications()) {
            if (!conv.equals(s.getTag())) continue;
            assertNull("同一個對話只能有一則", hit);
            hit = s;
        }
        return hit;
    }

    @Test
    public void xiaomiWatchTurnsOnCompatMode() {
        assertFalse(WatchApps.compat(c));
        install("com.google.android.wearable.app");
        assertFalse("Wear OS 用標準模式", WatchApps.compat(c));
        install("com.xiaomi.wearable");
        assertTrue(WatchApps.compat(c));
        LineStore.prefs(c).edit().putBoolean(WatchApps.PREF_COMPAT, false).commit();
        assertFalse("使用者自己選的優先", WatchApps.compat(c));
    }

    @Test
    public void compatModeRepostsEachMessageAsNew() {
        install("com.xiaomi.wearable");
        LineListener.handle(c, plain("小明", "第一句", now - 3000), now);
        android.service.notification.StatusBarNotification a = only("n:小明");
        LineListener.handle(c, plain("小明", "第二句", now - 2000), now);
        android.service.notification.StatusBarNotification b = only("n:小明");
        assertTrue("換新編號，手錶才當成新通知", a.getId() != b.getId());

        // 阿姨的訊息比較舊但比較晚到，時間仍要比上一則新，不然手錶軟體會丟掉
        LineListener.handle(c, plain("阿姨", "吃飯", now - 60000), now);
        Notification late = only("n:阿姨").getNotification();
        assertTrue(a.getNotification().when < b.getNotification().when);
        assertTrue(b.getNotification().when < late.when);

        Notification n = b.getNotification();
        assertEquals("第二句", n.extras.getCharSequence(Notification.EXTRA_TEXT).toString());
        assertEquals("第二句\n第一句", n.extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString());
        assertEquals(0, n.flags & (Notification.FLAG_LOCAL_ONLY | Notification.FLAG_GROUP_SUMMARY | Notification.FLAG_ONGOING_EVENT));
        assertNull("相容模式不發收合標題", only(LineNotifier.TAG_SUMMARY));

        new ActionReceiver().onReceive(c, new Intent(ActionReceiver.CLEAR).putExtra(LineNotifier.EXTRA_CONV, "n:小明"));
        assertNull(only("n:小明"));
        assertNotNull(only("n:阿姨"));
    }

    @Test
    public void testNotificationUsesSameModeAsRealOnes() {
        install("com.xiaomi.wearable");
        LineNotifier.test(c);
        assertNotNull(only(LineNotifier.TEST).getNotification().extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        assertEquals(0, LineStore.get(c).conversations().size());
    }

    @Test
    public void styleTestShowsOneAtATime() {
        for (int i = 0; i < StyleTest.COUNT; i++) {
            StyleTest.show(c, i);
            android.service.notification.StatusBarNotification s = only(StyleTest.TAG);
            assertEquals(i + 1, s.getId());
            assertEquals("樣式 " + (char) ('A' + i), s.getNotification().extras.getCharSequence(Notification.EXTRA_TITLE).toString());
            assertNotNull("頻道要先建好才發得出去", nm.getNotificationChannel(s.getNotification().getChannelId()));
        }
        // 自己排版的那種要真的畫得出來
        View v = StyleTest.build(c, 3).contentView.apply(c, null);
        assertNotNull(v);
    }

    @Test
    public void serviceHidesOnlyLineMessages() {
        LineListener s = Robolectric.buildService(LineListener.class).create().get();
        org.robolectric.shadows.ShadowNotificationListenerService sh = Shadows.shadowOf(s);
        sh.addActiveNotification(LineParser.LINE_PKG, 1, plain("小明", "在嗎", now));
        Notification call = plain("小明", "來電", now);
        call.category = Notification.CATEGORY_CALL;
        sh.addActiveNotification(LineParser.LINE_PKG, 2, call);
        sh.addActiveNotification("com.other.app", 3, plain("銀行", "刷卡 100 元", now));
        s.onListenerConnected();

        assertEquals("來電與其他 App 留著", 2, s.getActiveNotifications().length);
        for (android.service.notification.StatusBarNotification x : s.getActiveNotifications()) {
            assertTrue(x.getId() == 2 || x.getId() == 3);
        }
        assertEquals(1, LineStore.get(c).conversations().size());
        assertNotNull(posted("n:小明"));
    }

    @Test
    public void originalStaysWhileLockedAndGoesAfterUnlock() {
        org.robolectric.shadows.ShadowKeyguardManager lock = Shadows.shadowOf(c.getSystemService(android.app.KeyguardManager.class));
        lock.setKeyguardLocked(true);
        LineListener s = Robolectric.buildService(LineListener.class).create().get();
        org.robolectric.shadows.ShadowNotificationListenerService sh = Shadows.shadowOf(s);
        sh.addActiveNotification(LineParser.LINE_PKG, 1, plain("小明", "在嗎", now));
        Notification call = plain("小明", "來電", now);
        call.category = Notification.CATEGORY_CALL;
        sh.addActiveNotification(LineParser.LINE_PKG, 2, call);
        s.onListenerConnected();
        assertEquals("鎖定時 LINE 的要留著", 2, s.getActiveNotifications().length);
        assertNotNull("我們的照樣發，手錶才收得到", posted("n:小明"));

        c.sendBroadcast(new Intent(Intent.ACTION_SCREEN_ON));
        Shadows.shadowOf(android.os.Looper.getMainLooper()).idle();
        assertEquals("亮螢幕但還沒解鎖，不能收", 2, s.getActiveNotifications().length);

        lock.setKeyguardLocked(false);
        c.sendBroadcast(new Intent(Intent.ACTION_USER_PRESENT));
        Shadows.shadowOf(android.os.Looper.getMainLooper()).idle();
        assertEquals("解鎖後只留來電", 1, s.getActiveNotifications().length);
        assertEquals(2, s.getActiveNotifications()[0].getId());

        lock.setKeyguardLocked(true);
        assertFalse(LineListener.hideNow(c));
        LineStore.prefs(c).edit().putBoolean(LineListener.PREF_KEEP_LOCKED, false).commit();
        assertTrue("使用者關掉保留，就照舊馬上收", LineListener.hideNow(c));
    }

    @Test
    public void swipeKeepsPreviewButClearErases() {
        LineListener.handle(c, plain("小明", "第一句", now - 3000), now);
        new ActionReceiver().onReceive(c, new Intent(ActionReceiver.DISMISS).putExtra(LineNotifier.EXTRA_CONV, "n:小明"));
        assertNull(posted("n:小明"));
        LineListener.handle(c, plain("小明", "第二句", now - 1000), now);
        assertEquals("滑掉過的不再列在通知", 1, messages(posted("n:小明")).size());
        assertEquals("預覽頁兩則都在", 2, LineStore.get(c).messages("n:小明", false).size());

        new ActionReceiver().onReceive(c, new Intent(ActionReceiver.CLEAR).putExtra(LineNotifier.EXTRA_CONV, "n:小明"));
        assertNull(posted("n:小明"));
        assertEquals(0, LineStore.get(c).conversations().size());
        LineListener.handle(c, plain("小明", "第二句", now - 1000), now);
        assertEquals("清掉的不會因為系統重送又跑出來", 0, LineStore.get(c).conversations().size());
        try (android.database.Cursor q = LineStore.get(c).getReadableDatabase()
                .rawQuery("SELECT COUNT(*) FROM msg WHERE text<>'' OR name<>'' OR sender<>''", null)) {
            q.moveToFirst();
            assertEquals("清除後資料庫不留原文", 0, q.getInt(0));
        }
    }

    @Test
    public void messagesOlderThanSevenDaysAreDropped() {
        LineListener.handle(c, plain("小明", "很舊", now - LineStore.KEEP_MS - 1000), now);
        assertEquals(0, LineStore.get(c).conversations().size());
    }

    @Test
    public void diagnosticsContainNoContent() {
        LineListener.handle(c, plain("小明", "祕密內容", now), now);
        String d = LineStore.prefs(c).getString(LineListener.PREF_DIAG, "");
        assertFalse(d.contains("小明") || d.contains("祕密"));
        assertTrue(d.contains("android.title"));
    }

    @Test
    public void screens() throws Exception {
        shot("1-setup");
        Shadows.shadowOf(nm).setNotificationListenerAccessGranted(new ComponentName(c, LineListener.class), true);
        install("com.xiaomi.wearable");
        shot("2-empty");
        String[] t = {"在嗎", "晚上要不要一起吃飯", "我訂七點", "地點在你公司附近那間，走路五分鐘就到，我先過去排隊占位子喔", "到了跟我說"};
        for (int i = 0; i < t.length; i++) LineListener.handle(c, plain("小明", t[i], now - 600000 + i * 1000), now);
        NotificationCompat.MessagingStyle st = new NotificationCompat.MessagingStyle(new Person.Builder().setName("我").build())
                .setConversationTitle("週末爬山群組名稱取得非常非常長的那一種").setGroupConversation(true)
                .addMessage("集合時間改八點", now - 2000, new Person.Builder().setName("阿德").build())
                .addMessage("收到", now - 1000, new Person.Builder().setName("Amy").build());
        LineListener.handle(c, new NotificationCompat.Builder(c, "x").setSmallIcon(android.R.drawable.ic_dialog_email).setStyle(st).build(), now);
        shot("3-list");
    }

    private void shot(String name) throws Exception {
        LineActivity a = Robolectric.buildActivity(LineActivity.class).setup().get();
        View v = ((ViewGroup) a.findViewById(android.R.id.content)).getChildAt(0);
        View inner = ((ViewGroup) v).getChildAt(0);
        int w = 750;
        inner.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
        inner.layout(0, 0, w, inner.getMeasuredHeight());
        Bitmap b = Bitmap.createBitmap(w, Math.max(400, inner.getMeasuredHeight()), Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(b);
        k.drawColor(a.getColor(tw.jdxs.life.R.color.paper));
        inner.draw(k);
        File dir = new File("build/shots");
        dir.mkdirs();
        try (FileOutputStream o = new FileOutputStream(new File(dir, name + ".png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, o);
        }
        a.finish();
    }
}

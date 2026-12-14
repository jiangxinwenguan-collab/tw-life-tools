package tw.jdxs.life.line;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

import tw.jdxs.life.R;

/**
 * 在鎖定畫面輪流試四種通知樣式，找出這支手機會用正常大小顯示的那種（小米鎖屏把我們的通知縮成小條）。
 * 一次只留一則，才不會被系統收成一疊。找到之後這個檔案和 notify_lines.xml 就可以拿掉。
 */
final class StyleTest {
    static final String TAG = "style";
    static final String CHANNEL = "style_test";
    static final int COUNT = 4;
    private static final int FIRST_MS = 10_000;
    private static final int GAP_MS = 10_000;

    private StyleTest() {}

    static void start(Context app) {
        schedule(app, 0, FIRST_MS);
    }

    /** 用鬧鐘一則接一則，手機睡著也會跳。 */
    private static void schedule(Context app, int i, int delay) {
        app.getSystemService(AlarmManager.class).setExact(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + delay,
                "line-style", () -> {
                    show(app, i);
                    if (i + 1 < COUNT) schedule(app, i + 1, GAP_MS);
                }, null);
    }

    static void show(Context c, int i) {
        NotificationManager nm = LineNotifier.manager(c);
        for (int k = 0; k < COUNT; k++) if (k != i) nm.cancel(TAG, k + 1);
        nm.notify(TAG, i + 1, build(c, i));
    }

    static Notification build(Context c, int i) {
        LineNotifier.ensureChannel(c);
        String title = "樣式 " + (char) ('A' + i);
        String last = "第三則測試訊息";
        String all = "第三則測試訊息\n第二則測試訊息\n第一則測試訊息";
        long now = System.currentTimeMillis();
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, LineNotifier.CHANNEL)
                .setSmallIcon(R.drawable.ic_chat)
                .setContentTitle(title)
                .setContentText(last)
                .setWhen(now)
                .setShowWhen(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        switch (i) {
            case 0:   // 最單純：只有標題和內文，不說自己是訊息類
                break;
            case 1:   // 安卓標準的對話格式
                Person who = new Person.Builder().setName(title).setKey(title).build();
                b.setCategory(NotificationCompat.CATEGORY_MESSAGE).setStyle(
                        new NotificationCompat.MessagingStyle(new Person.Builder().setName("我").build())
                                .addMessage("第一則測試訊息", now - 2000, who)
                                .addMessage("第二則測試訊息", now - 1000, who)
                                .addMessage(last, now, who));
                break;
            case 2:   // 一般重要性的頻道：不會用懸浮的方式跳
                nm(c).createNotificationChannel(new NotificationChannel(CHANNEL, "通知樣式測試", NotificationManager.IMPORTANCE_DEFAULT));
                b.setChannelId(CHANNEL).setPriority(NotificationCompat.PRIORITY_DEFAULT)
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(all));
                break;
            default:  // 自己排版
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.notify_lines);
                v.setTextViewText(R.id.line1, title);
                v.setTextViewText(R.id.line2, all);
                b.setStyle(new NotificationCompat.DecoratedCustomViewStyle()).setCustomContentView(v).setCustomBigContentView(v);
        }
        return b.build();
    }

    private static NotificationManager nm(Context c) {
        return LineNotifier.manager(c);
    }
}

package tw.jdxs.life.line;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.service.notification.StatusBarNotification;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import tw.jdxs.life.R;

/**
 * 重新發通知：一個對話一則，展開看得到最近幾則。
 * 不設 localOnly，手錶才收得到（Wear OS 預設會同步手機 App 的通知）。
 */
final class LineNotifier {
    static final String CHANNEL = "line_messages";
    static final String GROUP = "line";
    static final String TAG_SUMMARY = "summary";
    static final int ID = 1;
    static final String TEST = "test";
    static final int SHOWN = 8;
    static final String EXTRA_CONV = "conv";

    /** LINE 原通知的跳轉與頭像，只放記憶體；App 重啟後沒有就退回「開啟 LINE 首頁」。 */
    static final Map<String, PendingIntent> openers = new HashMap<>();
    static final Map<String, Icon> avatars = new HashMap<>();

    /** 相容模式下各對話目前用的通知編號。 */
    private static final Map<String, Integer> ids = new HashMap<>();

    private LineNotifier() {}

    static NotificationManager manager(Context c) {
        return c.getSystemService(NotificationManager.class);
    }

    static void ensureChannel(Context c) {
        NotificationChannel ch = new NotificationChannel(CHANNEL, "LINE 訊息", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("整合後的 LINE 訊息通知");
        ch.enableVibration(true);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager(c).createNotificationChannel(ch);
    }

    /** 我們自己的通知發得出去嗎？發不出去就不能把 LINE 原本的通知收掉，不然訊息會整個不見。 */
    static boolean canNotify(Context c) {
        ensureChannel(c);
        NotificationChannel ch = manager(c).getNotificationChannel(CHANNEL);
        return manager(c).areNotificationsEnabled()
                && ch != null && ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    /** 發出或更新一個對話的通知。alert=false 時不響不震。 */
    static void show(Context c, String conv, boolean alert) {
        List<LineMsg> all = LineStore.get(c).messages(conv, true);
        if (all.isEmpty()) cancel(c, conv);
        else post(c, conv, all, alert);
        summary(c);
    }

    /**
     * 標準：同一則通知更新內容，並跟其他對話收成一組（Wear OS）。
     * 相容：每次有新訊息就收掉舊的、換新編號重發，也不分組。很多手錶 App 不理會「更新」，也不轉送分組標題。
     */
    private static void post(Context c, String conv, List<LineMsg> all, boolean alert) {
        ensureChannel(c);
        boolean compat = WatchApps.compat(c);
        int id = ID;
        if (compat) {
            Integer old = ids.get(conv);
            if (alert || old == null) {
                cancel(c, conv);
                id = (int) (stamp(c) % 1_000_000_000L) + 2;
                ids.put(conv, id);
            } else {
                id = old;
            }
        }
        manager(c).notify(conv, id, build(c, conv, all, alert, compat));
    }

    /** 收掉一個對話的通知，不管它用哪個編號發的。 */
    private static void cancel(Context c, String conv) {
        Integer old = ids.remove(conv);
        if (old != null) manager(c).cancel(conv, old);
        for (StatusBarNotification s : manager(c).getActiveNotifications()) {
            if (conv.equals(s.getTag())) manager(c).cancel(conv, s.getId());
        }
    }

    /** 一定比上一次大的時間：有些手錶軟體（例如 Gadgetbridge）會丟掉時間沒有比上一則新的通知。 */
    private static long stamp(Context c) {
        long t = Math.max(System.currentTimeMillis(), LineStore.prefs(c).getLong("last_when", 0) + 1);
        LineStore.prefs(c).edit().putLong("last_when", t).apply();
        return t;
    }

    private static Notification build(Context c, String conv, List<LineMsg> all, boolean alert, boolean compat) {
        LineMsg last = all.get(all.size() - 1);
        boolean group = false;
        for (LineMsg m : all) if (!m.sender.equals(last.name)) group = true;
        List<LineMsg> recent = all.subList(Math.max(0, all.size() - SHOWN), all.size());

        NotificationCompat.Builder b = base(c)
                .setContentTitle(last.name)
                .setWhen(alert ? stamp(c) : last.time)
                .setShowWhen(true)
                .setSilent(!alert)
                .setContentIntent(preview(c, conv))
                .setDeleteIntent(action(c, ActionReceiver.DISMISS, conv))
                .addAction(0, "開 LINE", open(c, conv))
                .addAction(0, "清除", action(c, ActionReceiver.CLEAR, conv));
        if (compat) {
            // 內文放最新一則；展開的內容最新排最上面，手錶字數不夠時被切掉的才會是舊訊息
            StringBuilder big = new StringBuilder();
            for (int i = recent.size() - 1; i >= 0; i--) {
                if (big.length() > 0) big.append('\n');
                big.append(line(recent.get(i), group));
            }
            b.setGroup(null)
                    .setContentText(line(last, group))
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(big));
        } else {
            NotificationCompat.MessagingStyle style =
                    new NotificationCompat.MessagingStyle(new Person.Builder().setName("我").build());
            if (group) style.setConversationTitle(last.name).setGroupConversation(true);
            for (LineMsg m : recent) {
                style.addMessage(m.text, m.time, new Person.Builder().setName(m.sender).setKey(m.sender).build());
            }
            b.setStyle(style).setContentText(last.text);   // 群組的寄件人由系統的 MessagingStyle 補進標題
        }
        if (all.size() > 1) b.setSubText("共 " + all.size() + " 則").setNumber(all.size());
        Icon avatar = avatars.get(conv);
        if (avatar != null) b.setLargeIcon(avatar);
        return b.build();
    }

    private static String line(LineMsg m, boolean group) {
        return group ? m.sender + "：" + m.text : m.text;
    }

    /** 多個對話時的收合標題。 */
    private static void summary(Context c) {
        NotificationCompat.InboxStyle inbox = new NotificationCompat.InboxStyle();
        int convs = 0;
        int total = 0;
        for (LineStore.Conv v : LineStore.get(c).conversations()) {
            List<LineMsg> m = LineStore.get(c).messages(v.id, true);
            if (m.isEmpty()) continue;
            convs++;
            total += m.size();
            if (convs <= 6) inbox.addLine(v.name + "　" + m.get(m.size() - 1).text);
        }
        if (convs < 2 || WatchApps.compat(c)) {
            manager(c).cancel(TAG_SUMMARY, ID);
            return;
        }
        String title = convs + " 個對話，" + total + " 則訊息";
        manager(c).notify(TAG_SUMMARY, ID, base(c)
                .setGroupSummary(true)
                .setStyle(inbox.setBigContentTitle(title))
                .setContentTitle(title)
                .setContentText("LINE")
                .setSilent(true)
                .setContentIntent(preview(c, null))
                .setDeleteIntent(action(c, ActionReceiver.DISMISS, null))
                .build());
    }

    private static NotificationCompat.Builder base(Context c) {
        Notification hidden = new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_chat)
                .setContentTitle("LINE 有新訊息")
                .build();
        return new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_chat)
                .setColor(c.getColor(R.color.ink))
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(hidden)
                .setGroup(GROUP)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
                .setAutoCancel(false);
    }

    /** 測試通知：跟真的訊息走同一條路，確認手機與手錶都收得到。不寫進訊息資料庫。 */
    static void test(Context c) {
        long now = System.currentTimeMillis();
        List<LineMsg> m = new ArrayList<>();
        m.add(new LineMsg("", TEST, "測試", "測試", "第一則測試訊息", now - 2000));
        m.add(new LineMsg("", TEST, "測試", "測試", "第二則，展開看得到全部", now - 1000));
        m.add(new LineMsg("", TEST, "測試", "測試", "手錶也出現這則就設定好了", now));
        post(c, TEST, m, true);
    }

    /** 10 秒後傳測試通知，留時間關螢幕。用鬧鐘，手機睡著也會準時。 */
    static void testLater(Context app) {
        app.getSystemService(AlarmManager.class).setExact(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 10_000,
                "line-test", () -> test(app), null);
    }

    static void cancelAll(Context c) {
        ids.clear();
        manager(c).cancelAll();
    }

    // data 帶上對話代號，不同對話的 PendingIntent 才不會互相蓋掉
    private static Uri uri(String conv) {
        return Uri.fromParts("jdxs-line", conv == null ? "all" : conv, null);
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static PendingIntent preview(Context c, String conv) {
        Intent i = new Intent(c, LineActivity.class).setData(uri(conv)).putExtra(EXTRA_CONV, conv)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, 0, i, FLAGS);
    }

    private static PendingIntent open(Context c, String conv) {
        Intent i = new Intent(c, OpenLineActivity.class).setData(uri(conv)).putExtra(EXTRA_CONV, conv)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, FLAGS);
    }

    private static PendingIntent action(Context c, String action, String conv) {
        Intent i = new Intent(c, ActionReceiver.class).setAction(action).setData(uri(conv)).putExtra(EXTRA_CONV, conv);
        return PendingIntent.getBroadcast(c, 0, i, FLAGS);
    }
}

package tw.jdxs.life.line;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.net.Uri;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import tw.jdxs.life.R;

/**
 * 重新發通知：一個對話一則，展開看得到最近幾則；多個對話收成一組。
 * 不設 localOnly，手錶才收得到（Wear OS 預設會同步手機 App 的通知）。
 */
final class LineNotifier {
    static final String CHANNEL = "line_messages";
    static final String GROUP = "line";
    static final String TAG_SUMMARY = "summary";
    static final int ID = 1;
    static final int SHOWN = 8;
    static final String EXTRA_CONV = "conv";

    /** LINE 原通知的跳轉與頭像，只放記憶體；App 重啟後沒有就退回「開啟 LINE 首頁」。 */
    static final Map<String, PendingIntent> openers = new HashMap<>();
    static final Map<String, Icon> avatars = new HashMap<>();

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
        ensureChannel(c);
        List<LineMsg> all = LineStore.get(c).messages(conv, true);
        if (all.isEmpty()) {
            manager(c).cancel(conv, ID);
            summary(c);
            return;
        }
        manager(c).notify(conv, ID, build(c, conv, all, alert));
        summary(c);
    }

    private static Notification build(Context c, String conv, List<LineMsg> all, boolean alert) {
        LineMsg last = all.get(all.size() - 1);
        boolean group = false;
        for (LineMsg m : all) if (!m.sender.equals(last.name)) group = true;

        NotificationCompat.MessagingStyle style =
                new NotificationCompat.MessagingStyle(new Person.Builder().setName("我").build());
        if (group) style.setConversationTitle(last.name).setGroupConversation(true);
        for (LineMsg m : all.subList(Math.max(0, all.size() - SHOWN), all.size())) {
            style.addMessage(m.text, m.time, new Person.Builder().setName(m.sender).setKey(m.sender).build());
        }

        NotificationCompat.Builder b = base(c)
                .setStyle(style)
                .setContentTitle(last.name)
                .setContentText(last.text)   // 群組的寄件人由系統的 MessagingStyle 補進標題
                .setWhen(last.time)
                .setShowWhen(true)
                .setSilent(!alert)
                .setContentIntent(preview(c, conv))
                .setDeleteIntent(action(c, ActionReceiver.DISMISS, conv))
                .addAction(0, "開 LINE", open(c, conv))
                .addAction(0, "清除", action(c, ActionReceiver.CLEAR, conv));
        if (all.size() > 1) b.setSubText("共 " + all.size() + " 則").setNumber(all.size());
        Icon avatar = avatars.get(conv);
        if (avatar != null) b.setLargeIcon(avatar);
        return b.build();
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
        if (convs < 2) {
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

    /** 測試通知：讓使用者確認手機與手錶都收得到。不寫進訊息資料庫。 */
    static void test(Context c) {
        ensureChannel(c);
        long now = System.currentTimeMillis();
        Person p = new Person.Builder().setName("測試").build();
        manager(c).notify("test", ID, base(c)
                .setGroup(null)
                .setStyle(new NotificationCompat.MessagingStyle(new Person.Builder().setName("我").build())
                        .addMessage("第一則測試訊息", now - 2000, p)
                        .addMessage("第二則，展開看得到兩則", now - 1000, p)
                        .addMessage("手錶也出現這則就設定好了", now, p))
                .setContentTitle("測試")
                .setContentText("手錶也出現這則就設定好了")
                .setContentIntent(preview(c, null))
                .setAutoCancel(true)
                .build());
    }

    static void cancelAll(Context c) {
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

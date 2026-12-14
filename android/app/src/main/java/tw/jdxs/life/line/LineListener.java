package tw.jdxs.life.line;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 只讀 LINE 的通知，其他 App 一律不看。
 * 讀通知不會打開 LINE 的聊天室，所以不會已讀。
 */
public final class LineListener extends NotificationListenerService {
    static final String PREF_HIDE = "hide_original";
    static final String PREF_DIAG = "diag";

    private final Map<String, String> convOfKey = new HashMap<>();
    private final Handler handler = new Handler(Looper.getMainLooper());

    @Override
    public void onListenerConnected() {
        StatusBarNotification[] now = getActiveNotifications();
        if (now == null) return;
        for (StatusBarNotification s : now) onNotificationPosted(s);
    }

    @Override
    public void onListenerDisconnected() {
        requestRebind(new ComponentName(this, LineListener.class));
    }

    @Override
    public void onNotificationPosted(StatusBarNotification s) {
        if (!LineParser.LINE_PKG.equals(s.getPackageName())) return;
        String conv = handle(this, s.getNotification(), s.getPostTime());
        if (conv != null) {
            convOfKey.put(s.getKey(), conv);
            if (shouldHide(this)) cancelNotification(s.getKey());
        }
        if (shouldHide(this)) handler.postDelayed(this::dropOrphanSummary, 1500);
    }

    /** 存訊息、發整合通知。回傳對話代號；讀不出訊息回傳 null（原通知要留著）。 */
    static String handle(Context c, Notification n, long postTime) {
        if ((n.flags & Notification.FLAG_GROUP_SUMMARY) == 0) {
            LineStore.prefs(c).edit().putString(PREF_DIAG, LineParser.describe(n)).apply();
        }
        List<LineMsg> msgs = LineParser.parse(n, postTime);
        if (msgs.isEmpty()) return null;
        String conv = msgs.get(msgs.size() - 1).conv;
        if (n.contentIntent != null) LineNotifier.openers.put(conv, n.contentIntent);
        if (n.getLargeIcon() != null) LineNotifier.avatars.put(conv, n.getLargeIcon());
        if (LineStore.get(c).add(msgs) > 0) LineNotifier.show(c, conv, true);
        return conv;
    }

    static boolean shouldHide(Context c) {
        return LineStore.prefs(c).getBoolean(PREF_HIDE, true) && LineNotifier.canNotify(c);
    }

    /** 訊息都收走後，LINE 的空摘要會留在通知列；確定沒有其他 LINE 通知才收掉它。 */
    private void dropOrphanSummary() {
        StatusBarNotification[] now = getActiveNotifications();
        if (now == null) return;
        String summary = null;
        for (StatusBarNotification s : now) {
            if (!LineParser.LINE_PKG.equals(s.getPackageName())) continue;
            if ((s.getNotification().flags & Notification.FLAG_GROUP_SUMMARY) == 0) return;
            summary = s.getKey();
        }
        if (summary != null) cancelNotification(summary);
    }

    /** 沒有隱藏原通知時：使用者在 LINE 看過（LINE 自己收掉或被點開），這邊也跟著清。 */
    @Override
    public void onNotificationRemoved(StatusBarNotification s, RankingMap rank, int reason) {
        if (!LineParser.LINE_PKG.equals(s.getPackageName())) return;
        String conv = convOfKey.remove(s.getKey());
        if (conv == null || (reason != REASON_APP_CANCEL && reason != REASON_APP_CANCEL_ALL && reason != REASON_CLICK)) return;
        if (shouldHide(this)) return;
        LineStore.get(this).clear(conv);
        LineNotifier.show(this, conv, false);
    }
}

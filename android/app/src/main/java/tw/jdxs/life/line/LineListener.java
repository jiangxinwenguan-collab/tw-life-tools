package tw.jdxs.life.line;

import android.app.Notification;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import androidx.core.content.ContextCompat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 只讀 LINE 的通知，其他 App 一律不看。
 * 讀通知不會打開 LINE 的聊天室，所以不會已讀。
 */
public final class LineListener extends NotificationListenerService {
    static final String PREF_HIDE = "hide_original";
    static final String PREF_KEEP_LOCKED = "keep_when_locked";
    static final String PREF_DIAG = "diag";

    private final Map<String, String> convOfKey = new HashMap<>();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final BroadcastReceiver unlock = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            sweep();
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        IntentFilter f = new IntentFilter(Intent.ACTION_USER_PRESENT);
        f.addAction(Intent.ACTION_SCREEN_ON);   // 沒設鎖定、或關螢幕後還沒上鎖就打開，不會有 USER_PRESENT
        ContextCompat.registerReceiver(this, unlock, f, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    public void onDestroy() {
        unregisterReceiver(unlock);
        super.onDestroy();
    }

    /** 解鎖後，把鎖定時留著的 LINE 原通知收掉；讀不出內容的和來電照樣留著。 */
    private void sweep() {
        if (!hideNow(this)) return;
        StatusBarNotification[] now = getActiveNotifications();
        if (now == null) return;
        for (StatusBarNotification s : now) {
            if (LineParser.LINE_PKG.equals(s.getPackageName()) && convOfKey.containsKey(s.getKey())) cancelNotification(s.getKey());
        }
        handler.postDelayed(this::dropOrphanSummary, 1500);
    }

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
            if (hideNow(this)) cancelNotification(s.getKey());
        }
        if (hideNow(this)) handler.postDelayed(this::dropOrphanSummary, 1500);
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

    /** 現在就收嗎？鎖定時先留著：有些手機（小米）預設不讓新裝的 App 在鎖定畫面顯示，收掉 LINE 的就什麼都看不到。 */
    static boolean hideNow(Context c) {
        if (!shouldHide(c)) return false;
        if (!LineStore.prefs(c).getBoolean(PREF_KEEP_LOCKED, true)) return true;
        return c.getSystemService(PowerManager.class).isInteractive()
                && !c.getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    /** 訊息都收走後，LINE 的空摘要會留在通知列；確定沒有其他 LINE 通知才收掉它。 */
    private void dropOrphanSummary() {
        if (!hideNow(this)) return;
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

    /** 原通知還在時：使用者點開它，這邊跟著清；沒有隱藏原通知時，LINE 自己收掉（看過了）也清。 */
    @Override
    public void onNotificationRemoved(StatusBarNotification s, RankingMap rank, int reason) {
        if (!LineParser.LINE_PKG.equals(s.getPackageName())) return;
        String conv = convOfKey.remove(s.getKey());
        if (conv == null || (reason != REASON_APP_CANCEL && reason != REASON_APP_CANCEL_ALL && reason != REASON_CLICK)) return;
        if (shouldHide(this) && reason != REASON_CLICK) return;
        LineStore.get(this).clear(conv);
        LineNotifier.show(this, conv, false);
    }
}

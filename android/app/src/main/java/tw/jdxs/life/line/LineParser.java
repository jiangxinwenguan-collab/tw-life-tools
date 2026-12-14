package tw.jdxs.life.line;

import android.app.Notification;
import android.content.res.Resources;
import android.os.Bundle;
import android.text.TextUtils;

import androidx.core.app.NotificationCompat;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;
import java.util.TreeSet;

/**
 * 把 LINE 的通知拆成訊息。
 * LINE 沒有公開通知格式：先用安卓標準的 MessagingStyle，沒有才用標題＋內文。
 * line.chat.id / line.message.id 是網路上看到的欄位名，沒在真機確認過，所以只當「有就用」。
 */
final class LineParser {
    static final String LINE_PKG = "jp.naver.line.android";

    private LineParser() {}

    /** 讀不出訊息（來電、進行中、群組摘要、內容被系統遮住、沒有文字）時回傳空清單，呼叫端要保留 LINE 原本的通知。 */
    static List<LineMsg> parse(Notification n, long postTime) {
        List<LineMsg> out = new ArrayList<>();
        if ((n.flags & (Notification.FLAG_GROUP_SUMMARY | Notification.FLAG_ONGOING_EVENT)) != 0) return out;
        if (Notification.CATEGORY_CALL.equals(n.category) || "missed_call".equals(n.category)) return out;

        Bundle x = n.extras;
        String title = str(x.getCharSequence(Notification.EXTRA_TITLE));
        String chatId = any(x, "line.chat.id");
        String msgId = any(x, "line.message.id");

        NotificationCompat.MessagingStyle style =
                NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n);
        if (style != null && !style.getMessages().isEmpty()) {
            String name = first(str(style.getConversationTitle()), title);
            List<NotificationCompat.MessagingStyle.Message> all = style.getMessages();
            for (int i = 0; i < all.size(); i++) {
                NotificationCompat.MessagingStyle.Message m = all.get(i);
                if (m.getPerson() == null) continue;   // 沒有寄件人＝自己回的
                String sender = str(m.getPerson().getName());
                String conv = first(name, sender);
                String id = i == all.size() - 1 && all.size() == 1 ? msgId : "";
                add(out, n, chatId, id, conv, first(sender, conv), str(m.getText()),
                        m.getTimestamp() > 0 ? m.getTimestamp() : postTime);
            }
            return out;
        }

        String text = first(str(x.getCharSequence(Notification.EXTRA_BIG_TEXT)),
                str(x.getCharSequence(Notification.EXTRA_TEXT)));
        String name = first(str(x.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)), title);
        add(out, n, chatId, msgId, name, first(title, name), text, n.when > 0 ? n.when : postTime);
        return out;
    }

    private static void add(List<LineMsg> out, Notification n, String chatId, String msgId,
                            String name, String sender, String text, long time) {
        if (name.isEmpty() || text.isEmpty() || isRedacted(text)) return;
        String shortcut = n.getShortcutId() == null ? "" : n.getShortcutId();
        String conv = !chatId.isEmpty() ? "c:" + chatId : !shortcut.isEmpty() ? "s:" + shortcut : "n:" + name;
        String uid = hash(msgId.isEmpty() ? conv + "\n" + sender + "\n" + text + "\n" + time : "m:" + msgId);
        out.add(new LineMsg(uid, conv, name, sender, text, time));
    }

    /** Android 15 起系統會遮住含驗證碼的通知；遮住時不要當成訊息存起來。 */
    private static boolean isRedacted(String text) {
        Resources r = Resources.getSystem();
        int id = r.getIdentifier("redacted_notification_message", "string", "android");
        return id != 0 && text.equals(r.getString(id));
    }

    /** 診斷用：只列通知的「結構」，不含名字與訊息內容。 */
    static String describe(Notification n) {
        return "category=" + n.category
                + "\nchannel=" + n.getChannelId()
                + "\nflags=" + Integer.toHexString(n.flags)
                + "\ngroup=" + (n.getGroup() != null)
                + "\nshortcut=" + (n.getShortcutId() != null)
                + "\ntemplate=" + n.extras.getString(Notification.EXTRA_TEMPLATE)
                + "\nactions=" + (n.actions == null ? 0 : n.actions.length)
                + "\nkeys=" + TextUtils.join(",", new TreeSet<>(n.extras.keySet()));
    }

    private static String any(Bundle b, String key) {
        Object o = b.get(key);
        return o == null ? "" : o.toString();
    }

    private static String str(CharSequence c) {
        return c == null ? "" : c.toString().trim();
    }

    private static String first(String a, String b) {
        return a.isEmpty() ? b : a;
    }

    private static String hash(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}

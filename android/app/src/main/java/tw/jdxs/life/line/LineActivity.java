package tw.jdxs.life.line;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import tw.jdxs.life.R;

/** LINE 訊息預覽頁：每個對話一張卡，看得到多則訊息；在這裡看不會已讀。 */
public final class LineActivity extends Activity {
    private static final int COLLAPSED = 3;
    private final Set<String> expanded = new HashSet<>();
    private LinearLayout root;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        LineNotifier.ensureChannel(this);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        root = column();
        root.setPadding(dp(16), dp(16), dp(16), dp(32));
        scroll.addView(root);
        // Android 15 起畫面會延伸到狀態列底下，自己讓出來
        scroll.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(b.left, b.top, b.right, b.bottom);
            } else {
                v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
                        in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            }
            return in;
        });
        setContentView(scroll);
        openFrom(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        openFrom(i);
    }

    private void openFrom(Intent i) {
        String conv = i.getStringExtra(LineNotifier.EXTRA_CONV);
        if (conv == null) return;
        expanded.add(conv);
        // 點通知進來＝看過了：通知收掉，內容留在這頁
        LineStore.get(this).dismiss(conv);
        LineNotifier.show(this, conv, false);
    }

    @Override
    protected void onResume() {
        super.onResume();
        LineStore.onChange = () -> runOnUiThread(this::draw);
        draw();
    }

    @Override
    protected void onPause() {
        LineStore.onChange = null;
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        draw();
    }

    private void draw() {
        root.removeAllViews();
        List<LineStore.Conv> convs = LineStore.get(this).conversations();

        root.addView(text("LINE 訊息", 26, R.color.ink, true));
        root.addView(text("在這裡看不會已讀，按「開 LINE」才會。", 15, R.color.muted, false));

        boolean access = hasAccess();
        boolean notify = LineNotifier.canNotify(this);
        if (!access || !notify) setup(access, notify);

        if (convs.isEmpty()) {
            if (access) root.addView(top(text("目前沒有訊息。LINE 有新通知時會出現在這裡。", 16, R.color.ink, false), 24));
        } else {
            for (LineStore.Conv v : convs) root.addView(top(card(v), 12));
            root.addView(top(button("全部清除", false, x -> confirmClearAll()), 12));
        }
        if (access) settings();
    }

    // ── 還沒設定好的步驟（設定好就不顯示） ──
    private void setup(boolean access, boolean notify) {
        LinearLayout c = cardBox();
        if (!access) {
            c.addView(text("先允許讀取 LINE 通知", 18, R.color.ink, true));
            c.addView(text("在下一頁打開「生活小幫手」。只會讀 LINE，其他 App 的通知不看；訊息只存在這支手機，7 天後自動刪除。",
                    15, R.color.ink, false));
            c.addView(top(button("去允許", true, v -> openAccess()), 12));
            c.addView(top(text("開關是灰色的？到手機「設定 → 應用程式 → 生活小幫手」，右上角選單按「允許受限制的設定」，再回來開。",
                    14, R.color.muted, false), 12));
        } else {
            c.addView(text("還要允許顯示通知", 18, R.color.ink, true));
            c.addView(text("沒開的話，手機和手錶都收不到整合後的通知。現在先保留 LINE 原本的通知。", 15, R.color.ink, false));
            c.addView(top(button("允許通知", true, v -> askNotify()), 12));
        }
        root.addView(top(c, 16));
    }

    // ── 一個對話 ──
    private View card(LineStore.Conv v) {
        LinearLayout c = cardBox();
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView name = text(v.name, 18, R.color.ink, true);
        head.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        head.addView(text(v.msgs.size() + " 則", 14, R.color.muted, false));
        c.addView(head);

        boolean open = expanded.contains(v.id);
        int from = open ? 0 : Math.max(0, v.msgs.size() - COLLAPSED);
        if (v.msgs.size() > COLLAPSED) {
            c.addView(button(open ? "收合" : "看前面 " + from + " 則", false, x -> {
                if (!expanded.remove(v.id)) expanded.add(v.id);
                draw();
            }));
        }
        for (LineMsg m : v.msgs.subList(from, v.msgs.size())) c.addView(top(message(m), 8));

        LinearLayout acts = new LinearLayout(this);
        acts.addView(button("開 LINE", false, x -> {
            if (OpenLineActivity.open(this, v.id)) clear(v.id);
        }));
        acts.addView(button("清除", false, x -> clear(v.id)));
        c.addView(top(acts, 8));
        return c;
    }

    private View message(LineMsg m) {
        LinearLayout row = new LinearLayout(this);
        SpannableStringBuilder s = new SpannableStringBuilder();
        if (!m.sender.equals(m.name)) {
            s.append(m.sender).append("　");
            s.setSpan(new StyleSpan(Typeface.BOLD), 0, m.sender.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        s.append(m.text);
        TextView t = text(s, 16, R.color.ink, false);
        t.setTextIsSelectable(true);
        row.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView when = text(time(m.time), 13, R.color.muted, false);
        when.setPadding(dp(12), dp(2), 0, 0);
        row.addView(when);
        return row;
    }

    private static String time(long ts) {
        SimpleDateFormat day = new SimpleDateFormat("yyyyMMdd", Locale.TAIWAN);
        boolean today = day.format(new Date(ts)).equals(day.format(new Date()));
        return new SimpleDateFormat(today ? "HH:mm" : "M/d HH:mm", Locale.TAIWAN).format(new Date(ts));
    }

    private void clear(String conv) {
        LineStore.get(this).clear(conv);
        LineNotifier.show(this, conv, false);
    }

    private void confirmClearAll() {
        new AlertDialog.Builder(this)
                .setTitle("清除全部預覽？")
                .setMessage("清除後無法復原。LINE 裡的訊息不受影響，也不會變已讀。")
                .setPositiveButton("全部清除", (d, w) -> {
                    LineStore.get(this).clear(null);
                    LineNotifier.cancelAll(this);
                })
                .setNegativeButton("取消", null)
                .show();
    }

    // ── 設定 ──
    private void settings() {
        root.addView(top(text("鎖定畫面", 18, R.color.ink, true), 32));
        root.addView(note("鎖定時沒跳通知：在手機的通知設定裡，打開「生活小幫手」的鎖定螢幕通知和懸浮通知。"));
        LinearLayout lock = new LinearLayout(this);
        lock.addView(button("通知設定", false, v -> openNotifySettings()));
        lock.addView(button("關螢幕測試", false, v -> {
            if (!LineNotifier.canNotify(this)) { askNotify(); return; }
            LineNotifier.testLater(getApplicationContext());
            Toast.makeText(this, "10 秒後傳，現在關掉螢幕", Toast.LENGTH_LONG).show();
        }));
        root.addView(lock);
        root.addView(button("試 4 種樣式", false, v -> {
            if (!LineNotifier.canNotify(this)) { askNotify(); return; }
            StyleTest.start(getApplicationContext());
            Toast.makeText(this, "現在關掉螢幕，每 10 秒換一種", Toast.LENGTH_LONG).show();
        }));
        root.addView(note("鎖定時通知很小：記下樣式 A、B、C、D 哪一個大小正常。"));
        root.addView(toggle("鎖定時保留 LINE 原本的通知", LineStore.prefs(this).getBoolean(LineListener.PREF_KEEP_LOCKED, true),
                LineListener.PREF_KEEP_LOCKED), full());
        root.addView(note("解鎖後自動收掉。測試通知在鎖定時看得到，就可以關掉這個，才不會跳兩則。"));

        root.addView(top(text("手錶", 18, R.color.ink, true), 32));
        Map<String, String> apps = WatchApps.installed(this);
        if (apps.isEmpty()) {
            root.addView(note("沒找到認得的手錶 App。在手錶 App 的通知設定裡打開「生活小幫手」也可以用。"));
        }
        for (Map.Entry<String, String> e : apps.entrySet()) {
            root.addView(note("在「" + e.getValue() + "」的通知設定裡，打開「生活小幫手」、關掉 LINE，手錶才不會震兩次。LINE 來電也想在手錶上看到，就不要關 LINE。"));
            root.addView(button("打開 " + e.getValue(), false, v -> {
                Intent i = getPackageManager().getLaunchIntentForPackage(e.getKey());
                if (i != null) startActivity(i);
            }));
        }
        root.addView(toggle("手錶相容模式", WatchApps.compat(this), WatchApps.PREF_COMPAT), full());
        root.addView(note("小米、Garmin、華為、Amazfit、Fitbit 等手錶請打開；三星和 Wear OS 手錶關掉。"));
        root.addView(top(button("傳測試通知", false, v -> {
            if (LineNotifier.canNotify(this)) LineNotifier.test(this);
            else askNotify();
        }), 12));
        root.addView(note("手錶沒跳出來：確認藍牙有連上，手錶沒開勿擾或睡眠模式。"));
        root.addView(top(note("過一陣子就收不到：在手機設定裡，把「生活小幫手」和手錶 App 的省電限制關掉；小米手機還要允許自動啟動。"), 8));

        root.addView(top(text("LINE 通知", 18, R.color.ink, true), 32));
        root.addView(toggle("收掉 LINE 原本的通知", LineStore.prefs(this).getBoolean(LineListener.PREF_HIDE, true),
                LineListener.PREF_HIDE), full());
        root.addView(note("關掉的話，手機上每則訊息會出現兩次。來電通知不會收掉。"));
        root.addView(top(note("手機響兩次：把 LINE 的通知改成靜音，但不要關掉，關了這裡也讀不到。"), 8));
        root.addView(top(note("只看到「您有新訊息」：到 LINE 的通知設定，打開顯示訊息內容。"), 8));

        String diag = LineStore.prefs(this).getString(LineListener.PREF_DIAG, "");
        if (!diag.isEmpty()) {
            root.addView(top(button("複製診斷資料（不含訊息）", false, v -> {
                getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("LINE 通知格式",
                        "Android " + Build.VERSION.SDK_INT + " " + Build.MANUFACTURER
                                + "\nwatch=" + WatchApps.installed(this).keySet() + " compat=" + WatchApps.compat(this)
                                + "\n" + diag));
                Toast.makeText(this, "已複製", Toast.LENGTH_SHORT).show();
            }), 16));
        }
    }

    private Switch toggle(String label, boolean on, String pref) {
        Switch s = new Switch(this);
        s.setText(label);
        s.setTextSize(16);
        s.setTextColor(getColor(R.color.ink));
        s.setMinHeight(dp(48));
        s.setChecked(on);
        s.setOnCheckedChangeListener((b, v) -> LineStore.prefs(this).edit().putBoolean(pref, v).apply());
        return s;
    }

    private TextView note(String s) {
        return text(s, 14, R.color.muted, false);
    }

    private boolean hasAccess() {
        return LineNotifier.manager(this).isNotificationListenerAccessGranted(new ComponentName(this, LineListener.class));
    }

    private void openAccess() {
        Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        if (Build.VERSION.SDK_INT >= 30) {
            Intent detail = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                    .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                            new ComponentName(this, LineListener.class).flattenToString());
            if (detail.resolveActivity(getPackageManager()) != null) i = detail;
        }
        startActivity(i);
    }

    private void askNotify() {
        boolean first = !LineStore.prefs(this).getBoolean("asked_notify", false);
        if (Build.VERSION.SDK_INT >= 33 && (first || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            LineStore.prefs(this).edit().putBoolean("asked_notify", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else {
            openNotifySettings();
        }
    }

    private void openNotifySettings() {
        startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
    }

    // ── 小元件 ──
    private LinearLayout column() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    private LinearLayout cardBox() {
        LinearLayout l = column();
        l.setPadding(dp(16), dp(14), dp(16), dp(8));
        l.setBackground(shape(R.color.card, true));
        return l;
    }

    private GradientDrawable shape(int color, boolean line) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(getColor(color));
        g.setCornerRadius(dp(10));
        if (line) g.setStroke(dp(1), getColor(R.color.line));
        return g;
    }

    private TextView text(CharSequence s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(getColor(color));
        t.setLineSpacing(0, 1.2f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    /** primary＝黃底（一個畫面最多一個）；其他是有框的次要按鈕。 */
    private TextView button(String s, boolean primary, View.OnClickListener on) {
        TextView t = text(s, 16, R.color.ink, true);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(48));
        t.setPadding(dp(16), 0, dp(16), 0);
        t.setBackground(new RippleDrawable(ColorStateList.valueOf(0x22242634),
                shape(primary ? R.color.accent : R.color.card, !primary), null));
        t.setOnClickListener(on);
        t.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override
            public void onInitializeAccessibilityNodeInfo(View host, android.view.accessibility.AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setClassName("android.widget.Button");
            }
        });
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.setMarginEnd(dp(8));
        p.topMargin = dp(6);
        p.bottomMargin = dp(6);
        t.setLayoutParams(p);
        return t;
    }

    private LinearLayout.LayoutParams full() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private View top(View v, int margin) {
        ViewGroup.LayoutParams old = v.getLayoutParams();
        LinearLayout.LayoutParams p = old instanceof LinearLayout.LayoutParams ? (LinearLayout.LayoutParams) old : full();
        p.topMargin = dp(margin);
        v.setLayoutParams(p);
        return v;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}

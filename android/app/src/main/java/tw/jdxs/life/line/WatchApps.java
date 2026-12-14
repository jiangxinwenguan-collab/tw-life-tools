package tw.jdxs.life.line;

import android.content.Context;
import android.content.pm.PackageManager;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 看手機裝了哪個手錶 App，決定通知怎麼發。新增牌子：這裡加一行，AndroidManifest 的 queries 也要加。
 * 套件名 2026-12-14 用 Google Play 頁面核對；huawei、mi.health 不在 Play 上架，沒核對到。
 */
final class WatchApps {
    static final String PREF_COMPAT = "watch_compat";

    /** 會自己同步通知、看得懂對話格式的（Wear OS 系）。 */
    private static final Map<String, String> WEAR = new LinkedHashMap<>();
    /** 自己抄通知列內容到手錶的。 */
    private static final Map<String, String> OTHER = new LinkedHashMap<>();

    static {
        OTHER.put("com.xiaomi.wearable", "小米運動健康");
        OTHER.put("com.mi.health", "小米運動健康");
        OTHER.put("com.xiaomi.hm.health", "Zepp Life");
        OTHER.put("com.huami.watch.hmwatchmanager", "Zepp");
        OTHER.put("com.garmin.android.apps.connectmobile", "Garmin Connect");
        OTHER.put("com.huawei.health", "華為運動健康");
        OTHER.put("com.fitbit.FitbitMobile", "Fitbit");
        OTHER.put("com.heytap.health.international", "OHealth");
        OTHER.put("com.withings.wiscale2", "Withings");
        OTHER.put("com.stt.android.suunto", "Suunto");
        OTHER.put("com.watch.life", "VeryFit");
        OTHER.put("nodomain.freeyourgadget.gadgetbridge", "Gadgetbridge");
        WEAR.put("com.samsung.android.app.watchmanager", "Galaxy Wearable");
        WEAR.put("com.google.android.apps.wear.companion", "Google Pixel Watch");
        WEAR.put("com.google.android.wearable.app", "Wear OS");
    }

    private WatchApps() {}

    /** 裝著的手錶 App（套件名 → 名稱），其他牌子排前面。 */
    static Map<String, String> installed(Context c) {
        Map<String, String> out = new LinkedHashMap<>();
        find(c, OTHER, out);
        find(c, WEAR, out);
        return out;
    }

    /** 相容模式：使用者沒動過開關時自動判斷，有裝非 Wear OS 的手錶 App 就開。 */
    static boolean compat(Context c) {
        if (LineStore.prefs(c).contains(PREF_COMPAT)) return LineStore.prefs(c).getBoolean(PREF_COMPAT, false);
        Map<String, String> found = new LinkedHashMap<>();
        find(c, OTHER, found);
        return !found.isEmpty();
    }

    private static void find(Context c, Map<String, String> from, Map<String, String> to) {
        for (Map.Entry<String, String> e : from.entrySet()) {
            try {
                c.getPackageManager().getPackageInfo(e.getKey(), 0);
                to.put(e.getKey(), e.getValue());
            } catch (PackageManager.NameNotFoundException ignored) {
                // 沒裝
            }
        }
    }
}

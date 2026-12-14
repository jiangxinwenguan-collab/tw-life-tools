package tw.jdxs.life.line;

import android.app.Activity;
import android.app.ActivityOptions;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.widget.Toast;

/** 開 LINE 的對話（這一步 LINE 會標已讀），並清掉這邊的預覽。 */
public final class OpenLineActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String conv = getIntent().getStringExtra(LineNotifier.EXTRA_CONV);
        if (open(this, conv) && conv != null) {
            LineStore.get(this).clear(conv);
            LineNotifier.show(this, conv, false);
        }
        finish();
    }

    static boolean open(Activity a, String conv) {
        PendingIntent p = LineNotifier.openers.get(conv);
        if (p != null) {
            try {
                Bundle opts = null;
                if (Build.VERSION.SDK_INT >= 34) {
                    opts = ActivityOptions.makeBasic().setPendingIntentBackgroundActivityStartMode(
                            ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED).toBundle();
                }
                p.send(a, 0, null, null, null, null, opts);
                return true;
            } catch (PendingIntent.CanceledException e) {
                LineNotifier.openers.remove(conv);   // LINE 收回了跳轉，改開首頁
            }
        }
        Intent home = a.getPackageManager().getLaunchIntentForPackage(LineParser.LINE_PKG);
        if (home == null) {
            Toast.makeText(a, "這支手機沒有安裝 LINE", Toast.LENGTH_LONG).show();
            return false;
        }
        a.startActivity(home);
        return true;
    }
}

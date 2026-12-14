package tw.jdxs.life.line;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 通知上的「清除」與滑掉（手機或手錶都會走到這裡）。 */
public final class ActionReceiver extends BroadcastReceiver {
    static final String CLEAR = "tw.jdxs.life.line.CLEAR";
    static final String DISMISS = "tw.jdxs.life.line.DISMISS";

    @Override
    public void onReceive(Context c, Intent i) {
        String conv = i.getStringExtra(LineNotifier.EXTRA_CONV);
        if (CLEAR.equals(i.getAction()) && conv != null) {
            LineStore.get(c).clear(conv);
            LineNotifier.show(c, conv, false);
        } else if (DISMISS.equals(i.getAction())) {
            LineStore.get(c).dismiss(conv);
            if (conv == null) LineNotifier.cancelAll(c);
            else LineNotifier.show(c, conv, false);
        }
    }
}

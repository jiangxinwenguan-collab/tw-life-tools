package tw.jdxs.life.line;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * 訊息存在 App 自己的資料庫，留 7 天。
 * 清除時把名字與內容抹掉、只留去重碼，避免系統重送同一則通知時又跑出來。
 */
final class LineStore extends SQLiteOpenHelper {
    static final long KEEP_MS = 7L * 24 * 3600 * 1000;
    private static LineStore instance;

    /** 資料有變動時通知畫面重畫（畫面沒開就是 null）。 */
    static Runnable onChange;

    static synchronized LineStore get(Context c) {
        if (instance == null) instance = new LineStore(c.getApplicationContext());
        return instance;
    }

    /** 測試用 */
    static synchronized void reset() {
        if (instance != null) instance.close();
        instance = null;
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("line", Context.MODE_PRIVATE);
    }

    private LineStore(Context c) {
        super(c, "line.db", null, 1);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE msg(uid TEXT PRIMARY KEY, conv TEXT, name TEXT, sender TEXT, text TEXT,"
                + " ts INTEGER, dismissed INTEGER DEFAULT 0, cleared INTEGER DEFAULT 0)");
        db.execSQL("CREATE INDEX msg_conv ON msg(conv, cleared, ts)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {}

    @Override
    public void onConfigure(SQLiteDatabase db) {
        // 這個 PRAGMA 會回傳一列，用 execSQL 會丟例外
        try (Cursor c = db.rawQuery("PRAGMA secure_delete=ON", null)) {
            c.moveToFirst();
        }
    }

    /** 回傳真的是新訊息的數量（重複的不算）。 */
    int add(List<LineMsg> list) {
        SQLiteDatabase db = getWritableDatabase();
        int added = 0;
        long oldest = System.currentTimeMillis() - KEEP_MS;
        db.delete("msg", "ts < ?", new String[]{String.valueOf(oldest)});
        for (LineMsg m : list) {
            if (m.time < oldest) continue;
            ContentValues v = new ContentValues();
            v.put("uid", m.uid);
            v.put("conv", m.conv);
            v.put("name", m.name);
            v.put("sender", m.sender);
            v.put("text", m.text);
            v.put("ts", m.time);
            if (db.insertWithOnConflict("msg", null, v, SQLiteDatabase.CONFLICT_IGNORE) != -1) added++;
        }
        if (added > 0) changed();
        return added;
    }

    static final class Conv {
        String id;
        String name;
        List<LineMsg> msgs;   // 舊到新
    }

    /** 所有還沒清除的對話，最近有訊息的排前面。 */
    List<Conv> conversations() {
        List<Conv> out = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery(
                "SELECT conv FROM msg WHERE cleared=0 AND ts>=? GROUP BY conv ORDER BY MAX(ts) DESC",
                new String[]{String.valueOf(System.currentTimeMillis() - KEEP_MS)})) {
            while (c.moveToNext()) {
                Conv v = new Conv();
                v.id = c.getString(0);
                v.msgs = messages(v.id, false);
                v.name = v.msgs.get(v.msgs.size() - 1).name;
                out.add(v);
            }
        }
        return out;
    }

    /** 一個對話的訊息，舊到新。forNotification＝排除使用者已經從通知列滑掉的。 */
    List<LineMsg> messages(String conv, boolean forNotification) {
        List<LineMsg> out = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery(
                "SELECT uid,conv,name,sender,text,ts FROM msg WHERE conv=? AND cleared=0"
                        + (forNotification ? " AND dismissed=0" : "") + " ORDER BY ts DESC, rowid DESC LIMIT 200",
                new String[]{conv})) {
            while (c.moveToNext()) {
                out.add(new LineMsg(c.getString(0), c.getString(1), c.getString(2), c.getString(3),
                        c.getString(4), c.getLong(5)));
            }
        }
        Collections.reverse(out);
        return out;
    }

    /** 從通知列滑掉：預覽頁還看得到，下一則通知不再重複列出。conv=null 表示全部。 */
    void dismiss(String conv) {
        ContentValues v = new ContentValues();
        v.put("dismissed", 1);
        update(v, conv);
    }

    /** 清除：抹掉內容。conv=null 表示全部。 */
    void clear(String conv) {
        ContentValues v = new ContentValues();
        v.put("cleared", 1);
        v.put("name", "");
        v.put("sender", "");
        v.put("text", "");
        update(v, conv);
        changed();
    }

    private void update(ContentValues v, String conv) {
        getWritableDatabase().update("msg", v, conv == null ? null : "conv=?",
                conv == null ? null : new String[]{conv});
    }

    private static void changed() {
        if (onChange != null) onChange.run();
    }
}

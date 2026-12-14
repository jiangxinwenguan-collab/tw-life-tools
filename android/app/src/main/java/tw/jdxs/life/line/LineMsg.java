package tw.jdxs.life.line;

/** 一則從 LINE 通知讀到的訊息。 */
final class LineMsg {
    final String uid;     // 去重用，不含訊息原文
    final String conv;    // 對話識別
    final String name;    // 對話名稱（人名或群組名）
    final String sender;
    final String text;
    final long time;

    LineMsg(String uid, String conv, String name, String sender, String text, long time) {
        this.uid = uid;
        this.conv = conv;
        this.name = name;
        this.sender = sender;
        this.text = text;
        this.time = time;
    }
}

/* 精打細算｜雲端備份後端（Google Apps Script）
 * 部署成網頁應用程式後，網站的「雲端備份」頁就能把使用者的備份 JSON 與照片
 * 存進「你」的 Google 雲端硬碟（資料夾：精打細算備份/<使用者名字>/）。
 *
 * 安全設計：
 * - 一定要帶對「通行碼」才收（通行碼存在指令碼屬性 TOKEN，不寫在程式碼、不放網站）。
 * - 單檔上限 20MB、每天總量上限 500MB（超過回錯誤，防止被塞爆）。
 * - 只會動它自己建立的「精打細算備份」資料夾，不碰你雲端裡其他東西。
 *
 * 部署步驟見 文件/雲端備份設定.md。
 */

var ROOT_NAME = "精打細算備份";
var MAX_FILE = 20 * 1024 * 1024;      // 單檔 20MB
var MAX_DAY = 500 * 1024 * 1024;      // 每天 500MB

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var props = PropertiesService.getScriptProperties();
    var token = props.getProperty("TOKEN");
    if (!token) return out({ ok: false, error: "後端還沒設通行碼：指令碼屬性加 TOKEN" });
    if (body.token !== token) return out({ ok: false, error: "通行碼不對" });

    var user = String(body.user || "").replace(/[\\/:*?"<>|.]/g, "").slice(0, 20);
    if (!user) return out({ ok: false, error: "沒有填名字" });

    if (body.action === "list") return out({ ok: true, files: listFiles(user) });
    if (body.action === "get") return out(getFile(user, String(body.name || "")));

    // 上傳（備份 JSON 或照片）
    var data = Utilities.base64Decode(String(body.data || ""));
    if (!data.length) return out({ ok: false, error: "沒有內容" });
    if (data.length > MAX_FILE) return out({ ok: false, error: "單檔超過 20MB" });
    var used = dayUsed(props);
    if (used + data.length > MAX_DAY) return out({ ok: false, error: "今天上傳總量已滿（500MB），明天再傳" });

    var name = String(body.name || "未命名").replace(/[\\/:*?"<>|]/g, "").slice(0, 80);
    var mime = /^[-\w.+]+\/[-\w.+]+$/.test(String(body.mime)) ? body.mime : "application/octet-stream";
    var folder = subFolder(user, body.kind === "photo" ? "照片" : "備份");
    // 備份 JSON 同名覆蓋（保留最新一份）；照片同名加時間
    if (body.kind !== "photo") {
      var olds = folder.getFilesByName(name);
      while (olds.hasNext()) olds.next().setTrashed(true);
    } else if (folder.getFilesByName(name).hasNext()) {
      name = Utilities.formatDate(new Date(), "Asia/Taipei", "HHmmss-") + name;
    }
    folder.createFile(Utilities.newBlob(data, mime, name));
    addDayUsed(props, data.length);
    return out({ ok: true, saved: name });
  } catch (err) {
    return out({ ok: false, error: "後端錯誤：" + err.message });
  }
}

function subFolder(user, kind) {
  var root = getOrMake(DriveApp.getRootFolder(), ROOT_NAME);
  return getOrMake(getOrMake(root, user), kind);
}
function getOrMake(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function listFiles(user) {
  var names = [];
  ["備份", "照片"].forEach(function (kind) {
    var it = subFolder(user, kind).getFiles();
    while (it.hasNext()) {
      var f = it.next();
      names.push({ kind: kind, name: f.getName(), size: f.getSize(), updated: f.getLastUpdated() });
    }
  });
  return names;
}
function getFile(user, name) {
  var it = subFolder(user, "備份").getFilesByName(name);
  if (!it.hasNext()) return { ok: false, error: "雲端上沒有這個備份檔" };
  return { ok: true, name: name, data: Utilities.base64Encode(it.next().getBlob().getBytes()) };
}
function dayUsed(props) {
  var today = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyyMMdd");
  var rec = (props.getProperty("DAY") || "").split(":");
  return rec[0] === today ? Number(rec[1]) || 0 : 0;
}
function addDayUsed(props, n) {
  var today = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyyMMdd");
  props.setProperty("DAY", today + ":" + (dayUsed(props) + n));
}
function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

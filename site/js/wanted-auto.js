/* 待去清單的自動分類：從 Google 地圖分享來的文字、地址、店名，猜出店名、地區、類型。
   都是猜的，wanted.js 只填空欄位並告訴使用者填了什麼。wanted-filter.js 之後、wanted.js 之前載入。 */
(function () {
  "use strict";
  const F = window.jdxsFilter;

  // ── 類型：店名關鍵字。前面的先比，一家最多兩種；第三欄是「有這些字就不算」 ──
  const RULES = [
    ["火鍋", /火鍋|鍋物|涮|麻辣鍋|鴛鴦鍋|石頭鍋|蒙古鍋|壽喜|羊肉爐|薑母鴨|沙茶爐|酸菜白肉|一品鍋|豬肚雞|鐵鍋燉|砂鍋|しゃぶ|すき焼|すきやき|shabu|hot ?pot/i, /砂鍋(菜|雞)/],
    ["吃到飽", /吃到飽|放題|百匯|饗宴|自助餐廳|buffet/i],
    ["牛肉麵", /牛肉.{0,2}麵|beef noodle/i],
    ["拉麵", /拉麵|らーめん|ラーメン|らぁ麺|らぁ麵|中華蕎麦|麵屋|麺屋|ramen|家系/i, /蘭州|羊肉拉麵/],
    ["居酒屋", /居酒|酒食|酒場|串燒|串焼|小料理|izakaya/i],
    ["燒肉燒烤", /燒肉|焼肉|燒烤|串燒|烤肉|碳烤屋|炭烤屋|BBQ|煙燻|火烤|燻烤|yakiniku|barbecue|smok/i, /鍋物/],
    ["韓式", /韓式|韓國|飯捲|泡菜鍋|部隊鍋|[가-힯]|korea/i],
    ["港式", /港式|港茶|冰室|冰廳|氷廳|茶餐廳|燒臘|煲仔|點心專門|飲茶|澳門|香港/],
    ["泰越南洋", /泰式|泰國(?!蝦)|泰[椰蝦]?料理|越南|越式|河粉|南洋|星馬|新加坡|馬來|印尼|海南雞|冬蔭|thai|vietnam|pho\b/i],
    ["印度中東", /印度|土耳其|中東|波斯|halal|kebab|turkish|indian|一千零一夜/i, /牛肉麵|羊肉拉麵|餃子/],
    ["咖哩", /咖哩|咖喱|curry|カレー/i],
    ["日式料理", /日式|日本|寿司|壽司|鮓|丼|生魚片|豬排|蕎麥|蕎麦|烏龍麵|うどん|定食|和食|割烹|無菜單日|懷石|天婦羅|食事|食堂(?=$|\W)|sushi|udon|台所/i, /飯桌|燒肉|大陸/],
    ["義式披薩", /披薩|比薩|義式|義大利|pizz|pasta|trattoria|燉飯|italian|spaghetti/i],
    ["美式漢堡", /漢堡|burger|美式|diner|炸魚薯條|BBQ|american/i, /牛排/],
    ["牛排西餐", /牛排|西餐|steak|法式|德式|法國|french|bistro français|排餐/i],
    ["餐酒館", /餐酒|bistro|\bbar\b|酒吧|小酒館|調酒|cocktail|tavern|バル/i],
    ["早餐早午餐", /早餐|早午餐|早安|brunch|豆漿|蛋餅|breakfast/i],
    ["咖啡甜點", /咖啡|coffee|caf[eé]|甜點|甜品|蛋糕|烘焙|麵包|冰店|冰果|冰品|剉冰|豆花|汽水|麻糬|鬆餅|butter|dessert|bakery|gelato|冰淇淋/i],
    ["水餃餅類", /水餃|餃子|煎餃|鍋貼|餃製|餛飩|抓餅|烤餅|餡餅|酥餅|燒賣|扁食|小籠|包子|蚵仔包|煎包|dumpling/i],
    ["牛羊肉湯", /牛肉湯|羊肉(?!拉麵|麵)|牛雜湯|溫體牛(?!肉火鍋)|牛肉亮/],
    ["炸雞鹽酥雞", /炸雞|鹽酥雞|鹹酥雞|塩酥雞|雞排|香雞|fried chicken|popeyes|炸記/i],
    ["海鮮", /海鮮|海產(?!粥)|水產|生蠔|帝王蟹|泰國蝦|泰蝦|蝦蝦|鮮蚵|烤蚵|鮮魚|oyster|seafood|海味/i],
    ["飯類便當", /便當|飯桌|滷肉飯|肉燥飯|雞肉飯|雞魯飯|腿庫飯|豬頭飯|炒飯|蓋飯|煲仔飯|盒餐|米糕|雞飯|丼|米飯|[^煲]飯$/, /大飯店|燉飯|飯店/],
    ["台式小吃", /小吃|臭豆腐|蚵仔煎|魚羹|魚焿|魚羮|肉圓|碗粿|麵線|滷味|滷豆干|香腸|大腸|黑輪|鹹粥|海產粥|海鮮粥|虱目魚|豬血湯|豬心|鱔魚|冬菜鴨|鴨肉|鵝肉|雞爪|烤雞|麻油雞|肉粽|潤餅|筒仔|關東煮/],
    ["中式熱炒", /熱炒|快炒|現炒|土雞城|川菜|滬菜|台菜|臺菜|客家|無菜單|合菜|小炒|小館|飯店$|烤鴨|烤乳豬|原住民|鐵鍋燉|砂鍋菜|私房菜|中餐/, /韓|麵館/],
    ["素食", /素食|蔬食|vegan|vegetarian|全素/i],
    ["麵食", /麵|粄條|米粉|嗦粉|noodle|冬粉|粿仔/i, /麵包|拉麵|らぁ|牛肉.{0,2}麵|義大利麵|麵線|麵屋|烏龍麵|麵衣/],
  ];
  function types(name) {
    const out = [];
    for (const [t, yes, no] of RULES) {
      if (out.length < 2 && yes.test(name) && !(no && no.test(name))) out.push(t);
    }
    return out;
  }

  // OpenStreetMap 的菜系標籤 → 類型（店名看不出來時才用）
  const CUISINE = { hotpot: "火鍋", hot_pot: "火鍋", ramen: "拉麵", beef_noodle: "牛肉麵", noodle: "麵食", noodles: "麵食", japanese: "日式料理", sushi: "日式料理", izakaya: "居酒屋",
    barbecue: "燒肉燒烤", bbq: "燒肉燒烤", korean: "韓式", thai: "泰越南洋", vietnamese: "泰越南洋", indonesian: "泰越南洋", malaysian: "泰越南洋", indian: "印度中東", turkish: "印度中東",
    pizza: "義式披薩", italian: "義式披薩", pasta: "義式披薩", burger: "美式漢堡", american: "美式漢堡", steak_house: "牛排西餐", french: "牛排西餐", breakfast: "早餐早午餐", brunch: "早餐早午餐",
    coffee_shop: "咖啡甜點", ice_cream: "咖啡甜點", dessert: "咖啡甜點", cake: "咖啡甜點", dumpling: "水餃餅類", dumplings: "水餃餅類", seafood: "海鮮", fried_chicken: "炸雞鹽酥雞", curry: "咖哩", vegetarian: "素食" };
  const cuisines = s => [...new Set(String(s || "").split(";").map(x => CUISINE[x.trim()]).filter(Boolean))].slice(0, 2);

  // ── 地址 → 縣市、分區（正著寫和英文介面倒著寫的都吃） ──
  const D3 = "(?:前鎮|平鎮|左鎮|新市)區|[^\\d\\s,，]{1,3}?[區鄉鎮市]";
  function region(text) {
    const s = String(text || "").replace(/臺/g, "台");
    const at = F.CITIES.map(c => [s.indexOf(c), c]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0])[0];
    if (!at) return null;
    const ci = at[1];
    const m = s.slice(at[0] + ci.length).match(new RegExp("^\\s*(" + D3 + ")"));
    if (m) return { co: "台灣", ci, di: m[1] };
    const head = s.slice(0, at[0]).trimEnd();
    const back = head.match(/(中西區|那瑪夏區|阿里山鄉|三地門鄉|太麻里鄉|[東西南北中]區)$/) || head.match(/([^\d\s,，路街巷弄號段道]{2}[區鄉鎮市])$/);
    // 「公園路北區」是北區、「雨農路竹北市」是竹北市：方位字前面要是路名結尾或空白才算單字區
    if (back && back[1].length === 2 && !/(^|[\d\s,，路街巷弄號段道里村])$/.test(head.slice(0, -2))) {
      const two = head.match(/([^\d\s,，]{2}區)$/);
      return { co: "台灣", ci, di: two ? two[1] : back[1] };
    }
    return { co: "台灣", ci, di: back ? back[1] : "" };
  }

  // ── Google 地圖分享來的東西 ──
  // 解析網址後比對主機：maps.app.goo.gl、goo.gl/maps、maps.google.*、(www.)google.*/maps（* 為 Google 各國網域）
  function isMaps(u) {
    if (typeof u !== "string" || !/^https?:\/\//i.test(u)) return false;
    let p;
    try { p = new URL(u); } catch (e) { return false; }
    const h = p.hostname.toLowerCase(), atMaps = /^\/maps(\/|$)/.test(p.pathname);
    if (h === "maps.app.goo.gl") return true;
    if (h === "goo.gl") return atMaps;
    const g = h.match(/^(www\.|maps\.)?google\.(com|com\.[a-z]{2}|co\.[a-z]{2}|[a-z]{2})$/);
    return !!g && (g[1] === "maps." || atMaps);
  }
  /** 完整的 Google 地圖網址裡就有店名和座標；短網址沒有。 */
  function fromUrl(u) {
    const out = {};
    if (!isMaps(u)) return out;
    const n = u.match(/\/maps\/place\/([^/@?]+)/);
    if (n) { try { out.name = decodeURIComponent(n[1].replace(/\+/g, " ")); } catch (e) { /* 網址壞掉就不管 */ } }
    const p = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (p) { out.lat = Number(p[1]); out.lon = Number(p[2]); }
    const c = u.match(/[?&]cid=(\d+)/);
    if (c) out.g = c[1];
    return out;
  }
  const looksAddr = s => !!region(s) && /[路街道巷弄號村里段]|\d/.test(s) || /\d.*,.*[A-Za-z]{3}/.test(s);
  const isPhone = s => /^[+\d][\d\s()-]{6,}$/.test(s);
  /** 分享的標題和內文 → { name, addr }；各版本 Google 地圖寫法不同，一行一行認。 */
  function fromShare(title, text) {
    const lines = String(text || "").replace(/https?:\/\/\S+/g, "\n").split(/\r?\n/).map(s => s.trim()).filter(s => s && !isPhone(s));
    let addr = lines.find(looksAddr) || "";
    const rest = lines.filter(s => s !== addr);
    let name = String(title || "").trim();
    if (!name || /^https?:/.test(name) || /Google (地圖|Maps)/i.test(name)) name = rest[0] || "";
    if (!name && addr) {   // 名字和地址黏成一行：「店名, 701台南市東區…」
      const m = addr.match(/^(.{1,40}?)[,，、\s]+(?=\d{3,6}\s*[^\d\s]{2}[市縣]|[^\d\s]{2}[市縣])/);
      if (m) { name = m[1]; addr = addr.slice(m[0].length); }
    }
    name = name.replace(/\s*[-–·]\s*Google (地圖|Maps)$/i, "").trim();
    // 店家常把關鍵字塞進店名；類型用完整的猜，存的只留前面那段
    const short = name.split(/\s*[｜|]\s*/)[0].replace(/^(.{2,}?)\s*[（(【《「].*$/, "$1").trim() || name;
    return { full: name, name: short.slice(0, 40), addr: addr.replace(/^\d{3,6}\s*(?=[^\d\s]{2}[市縣])/, "").slice(0, 120) };
  }

  // ── 沒有地址時，用店名或座標問 OpenStreetMap ──
  const norm = s => String(s || "").toLowerCase().replace(/臺/g, "台").replace(/[^\p{L}\p{N}]+/gu, "");
  /** 店名像不像：避免查到別的店就照填。 */
  function alike(a, b) {
    a = norm(a); b = norm(b);
    if (a.length < 2 || b.length < 2) return false;
    if (a.includes(b) || b.includes(a)) return Math.min(a.length, b.length) >= 3 || a === b;
    const g = new Set(); for (let i = 0; i < b.length - 1; i++) g.add(b.slice(i, i + 2));
    let n = 0; g.forEach(x => { if (a.includes(x)) n++; });
    return n / g.size >= 0.6;
  }
  const OSM_DAY = { Mo: "週一", Tu: "週二", We: "週三", Th: "週四", Fr: "週五", Sa: "週六", Su: "週日" };
  function osmHours(s) {
    if (!s || /week|sunrise|sunset|[A-Z][a-z]{2} \d/.test(s)) return "";
    return F.normal(s.split(";").filter(x => !/PH|SH/.test(x)).join(";").replace(/24\/7/g, "24 小時").replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/g, m => OSM_DAY[m]).replace(/\b(off|closed)\b/g, "休").replace(/\+/g, ""));
  }
  function fromOsm(r) {
    const a = r.address || {}, out = { lat: Number(r.lat), lon: Number(r.lon) };
    const tw = a.country_code === "tw";
    out.co = tw ? "台灣" : String(a.country || "").split(/[;/]/)[0].trim();
    out.ci = String((tw ? a.city || a.county : a.city || a.state || a.province || a.county) || "").replace(/臺/g, "台").split(/[;/]/)[0].trim();
    const ds = [a.suburb, a.town, a.city_district, a.township, a.borough, a.village].filter(Boolean);
    out.di = (tw ? ds.find(x => /[區鄉鎮市]$/.test(x)) : ds[0]) || "";
    const hr = osmHours((r.extratags || {}).opening_hours);
    if (hr) out.hr = hr;
    const ty = cuisines((r.extratags || {}).cuisine);
    if (ty.length) out.ty = ty;
    return out;
  }
  const API = "https://nominatim.openstreetmap.org/";
  let last = 0;
  async function ask(path) {
    const wait = last + 1100 - Date.now();   // 對方規定每秒最多一次
    last = Math.max(Date.now(), last + 1100);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    const res = await fetch(API + path, { headers: { "Accept-Language": "zh-TW" } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }
  /** 有座標就反查地區；沒座標就用店名找，店名像才算數，同名有好幾家也不猜。找不到回 null。 */
  async function lookup(it) {
    const opt = "format=jsonv2&addressdetails=1&extratags=1";
    if (it.lat != null) {
      const r = await ask("reverse?" + opt + "&zoom=14&lat=" + it.lat + "&lon=" + it.lon);
      if (!r || !r.address) return null;
      const o = fromOsm(r);
      return { co: o.co, ci: o.ci, di: o.di };
    }
    const r = (await ask("search?" + opt + "&limit=5&q=" + encodeURIComponent(it.name))).filter(x => alike(it.name, x.name));
    const hit = it.ci ? r.filter(x => { const o = fromOsm(x); return o.ci === it.ci && (!it.di || !o.di || o.di === it.di); }) : r;
    if (!hit.length) return null;
    const o = hit.map(fromOsm);
    return o.every(x => x.ci === o[0].ci && x.di === o[0].di) ? o[0] : null;
  }
  window.jdxsAuto = { types, region, isMaps, fromUrl, fromShare, alike, osmHours, lookup };
})();

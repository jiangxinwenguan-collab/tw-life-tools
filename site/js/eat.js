/* 吃什麼決定器：常見美食＋（可選）待去清單裡 tag=美食、狀態想去的店，隨機抽一個。 */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);

  const PRESET = [
    "滷肉飯", "牛肉麵", "水餃", "便當", "火鍋", "小火鍋", "拉麵", "咖哩飯",
    "鹹酥雞", "披薩", "義大利麵", "壽司", "速食", "早午餐", "自助餐", "粥",
    "越南河粉", "泰式料理", "韓式料理", "牛排", "蛋包飯", "麵線", "炒飯", "鐵板燒",
  ];

  function wantedFoods() {
    try {
      const s = JSON.parse(localStorage.getItem("jdxs_wanted_v1")) || {};
      return (Array.isArray(s.items) ? s.items : [])
        .filter(it => it.tag === "food" && it.status === "want" && it.name && it.shut !== "永久歇業")
        .map(it => String(it.name));
    } catch (e) { return []; }
  }

  function pool() {
    const p = [];
    if ($("#eat-preset").checked) p.push(...PRESET);
    if ($("#eat-wanted").checked) p.push(...wantedFoods());
    return p;
  }

  function updatePool() {
    const n = pool().length;
    const w = wantedFoods().length;
    $("#eat-pool").textContent = `目前抽選池 ${n} 個` + ($("#eat-wanted").checked ? `（含待去 ${w} 家）` : w ? `（待去清單還有 ${w} 家美食可勾進來）` : "");
  }
  document.addEventListener("change", updatePool);
  updatePool();

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let spinning = false;
  let lastPick = "";

  function settle(pick) {
    $("#eat-result").textContent = pick;
    $("#eat-actions").hidden = false;
    $("#eat-map").href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("附近 " + pick);
    spinning = false;
    $("#eat-go").disabled = false;
  }

  function spin() {
    const p = pool();
    if (!p.length) { $("#eat-result").textContent = "先勾一個來源"; $("#eat-actions").hidden = true; return; }
    const cand = p.length > 1 ? p.filter(x => x !== lastPick) : p;   // 池子不只一筆時，不連抽到跟上次一樣
    const pick = (cand.length ? cand : p)[Math.floor(Math.random() * (cand.length ? cand : p).length)];
    lastPick = pick;
    if (reduced || spinning) { settle(pick); return; }
    spinning = true;
    $("#eat-go").disabled = true;
    $("#eat-actions").hidden = true;
    let i = 0;
    const total = 14;
    (function tick() {
      $("#eat-result").textContent = p[Math.floor(Math.random() * p.length)];
      i++;
      if (i < total) setTimeout(tick, 40 + i * 14);   // 越轉越慢
      else settle(pick);
    })();
  }

  $("#eat-go").addEventListener("click", spin);
  $("#eat-again").addEventListener("click", spin);
})();

/* 安卓 App 才有的功能 */
(function () {
  "use strict";
  var box = document.getElementById("apk-only");
  try { if (box && localStorage.getItem("jdxs_apk")) box.hidden = false; } catch (e) {}
})();
/* 更多頁：釘選工具到底部分頁列（中間三格，存 jdxs_tabs_v1）。 */
(function () {
  "use strict";
  var T = window.JDXS_TABS;
  if (!T) return;
  var pins = T.pins.slice();
  var note = document.getElementById("pin-note");

  function save() {
    try { localStorage.setItem(T.KEY, JSON.stringify(pins)); } catch (e) {}
  }
  function redrawTabbar() {
    var here = "more.html";
    var tabs = [["index.html", "首頁", T.IC.home]]
      .concat(pins.map(function (k) { return [T.PAGES[k][0], T.PAGES[k][1], T.IC[k]]; }))
      .concat([["more.html", "更多", T.IC.more]]);
    T.el.innerHTML = tabs.map(function (t) {
      return '<a href="' + t[0] + '"' + (t[0] === here ? ' aria-current="page"' : "") +
        '><span class="tabbar__ic">' + t[2] + "</span><span>" + t[1] + "</span></a>";
    }).join("");
  }
  function redrawPins() {
    document.querySelectorAll("[data-pin]").forEach(function (b) {
      var on = pins.indexOf(b.dataset.pin) !== -1;
      b.textContent = on ? "已釘選" : "釘選";
      var lab = b.parentNode && b.parentNode.querySelector(".cell__label");
      b.setAttribute("aria-label", b.textContent + " " + (lab ? lab.textContent : b.dataset.pin));
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    note.textContent = "已釘 " + pins.length + "／3 格。";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pin]");
    if (!b) return;
    var k = b.dataset.pin;
    var i = pins.indexOf(k);
    if (i !== -1) pins.splice(i, 1);
    else if (pins.length >= 3) { note.textContent = "最多釘 3 格：先取消一個，再釘「" + T.PAGES[k][1] + "」。"; return; }
    else pins.push(k);
    save(); redrawPins(); redrawTabbar();
  });
  redrawPins();
})();

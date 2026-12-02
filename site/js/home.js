/* 首頁版面：自己選哪些方塊要顯示（存 jdxs_home_v1）。「編輯版面」→ 每格一顆 隱藏/顯示 鍵。 */
(function () {
  "use strict";
  var KEY = "jdxs_home_v1";
  var hide;
  try { hide = (JSON.parse(localStorage.getItem(KEY)) || {}).hide || []; } catch (e) { hide = []; }
  var cells = Array.prototype.slice.call(document.querySelectorAll("[data-cell]"));
  var btn = document.getElementById("home-edit");
  if (!cells.length || !btn) return;
  var editing = false;

  function apply() {
    cells.forEach(function (c) { c.classList.toggle("is-off", hide.indexOf(c.dataset.cell) !== -1); });
    document.querySelectorAll(".board").forEach(function (b) {
      var cs = Array.prototype.slice.call(b.querySelectorAll("[data-cell]"));
      if (!cs.length) return;
      var offs = cs.filter(function (c) { return c.classList.contains("is-off"); });
      b.classList.toggle("board--custom", offs.length > 0);
      var gone = offs.length === cs.length && !editing;
      b.hidden = gone;
      var h = b.previousElementSibling;
      if (h && h.classList.contains("board__group")) h.hidden = gone;
    });
  }
  function sync() {
    cells.forEach(function (c) {
      c.querySelector(".cellpin").textContent = hide.indexOf(c.dataset.cell) !== -1 ? "顯示" : "隱藏";
    });
    apply();
  }
  cells.forEach(function (c) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "cellpin";
    b.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      var i = hide.indexOf(c.dataset.cell);
      if (i === -1) hide.push(c.dataset.cell); else hide.splice(i, 1);
      try { localStorage.setItem(KEY, JSON.stringify({ hide: hide })); } catch (e) {}
      sync();
    });
    c.appendChild(b);
    c.addEventListener("click", function (ev) { if (editing) ev.preventDefault(); });
  });
  btn.addEventListener("click", function () {
    editing = !editing;
    document.body.classList.toggle("home-edit", editing);
    btn.textContent = editing ? "完成" : "編輯版面";
    apply();
  });
  sync();
})();

// The presentation page: a slim bar around the sandboxed deck. The deck reports its slide number
// with postMessage and takes "next" / "previous" the same way (see DECK_BRIDGE in app.mjs).
// The decks are right-to-left: forward = ArrowLeft, back = ArrowRight, as in the deck itself.
(function () {
  var frame = document.getElementById("deck");
  if (!frame) return;
  var cur = document.getElementById("db-cur");
  var tot = document.getElementById("db-total");
  var prog = document.getElementById("db-progress");
  var nexts = document.querySelectorAll('[data-act="next"]');
  var prevs = document.querySelectorAll('[data-act="prev"]');
  var fulls = document.querySelectorAll('[data-act="full"]');
  var want = parseInt(location.hash.replace("#", ""), 10) || 0;
  var synced = false, total = 0;

  function go(g) {
    if (frame.contentWindow) frame.contentWindow.postMessage({ portalDeckGo: g }, "*");
  }
  function setDisabled(list, v) { for (var i = 0; i < list.length; i++) list[i].disabled = v; }

  window.addEventListener("message", function (e) {
    if (e.source !== frame.contentWindow) return;
    var d = e.data;
    if (!d || d.portalDeck !== true) return;
    var n = +d.slide, t = +d.total;
    if (!(n >= 1 && t >= 1 && n <= t)) return;
    if (!synced) { // the link said #5: jump there once
      synced = true;
      if (want > 1 && want <= t && want !== n) { go(want); return; }
    }
    total = t;
    cur.textContent = n;
    tot.textContent = t;
    prog.style.width = (n / t * 100) + "%";
    setDisabled(prevs, n === 1);
    setDisabled(nexts, n === t);
    try { history.replaceState(null, "", "#" + n); } catch (x) {}
  });

  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (frame.requestFullscreen) frame.requestFullscreen();
  }
  if (document.fullscreenEnabled) for (var i = 0; i < fulls.length; i++) fulls[i].hidden = false;

  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!b || b.disabled) return;
    var a = b.getAttribute("data-act");
    if (a === "next") go("next"); else if (a === "prev") go("prev"); else if (a === "full") fullscreen();
    frame.focus();
  });

  // Keys while the focus is on the bar (inside the deck it handles them itself).
  document.addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target && e.target.tagName;
    if (t === "BUTTON" || t === "A") return;
    switch (e.key) {
      case "ArrowLeft": case "PageDown": case " ": case "Enter": e.preventDefault(); go("next"); break;
      case "ArrowRight": case "PageUp": case "Backspace": e.preventDefault(); go("prev"); break;
      case "Home": go(1); break;
      case "End": if (total) go(total); break;
      case "f": case "F": fullscreen(); break;
    }
  });

  frame.addEventListener("load", function () { frame.focus(); });
})();

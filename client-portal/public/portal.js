// Theme toggle and the file viewer. Without JS the links open the files directly.
(function () {
  var root = document.documentElement;
  var toggle = document.querySelector(".theme-toggle");
  if (toggle) {
    toggle.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
      root.setAttribute("data-theme", next);
      try { localStorage.setItem("theme", next); } catch (e) {}
    });
  }

  var pw = document.getElementById("password");
  var reveal = document.querySelector(".reveal");
  if (pw && reveal) {
    reveal.hidden = false;
    reveal.addEventListener("click", function () {
      var show = pw.type === "password";
      pw.type = show ? "text" : "password";
      reveal.setAttribute("aria-label", show ? "Hide password" : "Show password");
      pw.focus();
    });
  }

  var viewer = document.querySelector(".viewer");
  if (!viewer) return;
  var stage = viewer.querySelector(".viewer-stage");
  var nameEl = viewer.querySelector(".viewer-name");
  var dl = viewer.querySelector(".viewer-download");
  var opener = null;

  function close() {
    viewer.hidden = true;
    viewer.classList.remove("is-deck");
    stage.textContent = "";
    document.body.classList.remove("viewing");
    if (opener) opener.focus();
  }

  function open(link) {
    var kind = link.dataset.kind;
    var href = link.getAttribute("href");
    var el;
    if (kind === "image") { el = document.createElement("img"); el.alt = link.dataset.name; }
    else if (kind === "video") { el = document.createElement("video"); el.controls = true; el.autoplay = true; el.playsInline = true; }
    else {
      el = document.createElement("iframe"); el.title = link.dataset.name;
      if (kind === "deck") { el.setAttribute("allow", "fullscreen"); el.addEventListener("load", function () { try { el.focus(); } catch (e) {} }); }
    }
    viewer.classList.toggle("is-deck", kind === "deck");
    el.src = href;
    stage.textContent = "";
    stage.appendChild(el);
    nameEl.textContent = link.dataset.name;
    dl.href = href + "?download=1";
    opener = link;
    viewer.hidden = false;
    document.body.classList.add("viewing");
    viewer.querySelector(".viewer-close").focus();
  }

  document.addEventListener("click", function (e) {
    var link = e.target.closest && e.target.closest("a.open");
    if (link && link.dataset.inline === "1") { e.preventDefault(); open(link); }
  });
  viewer.querySelector(".viewer-close").addEventListener("click", close);
  viewer.addEventListener("click", function (e) { if (e.target === viewer || e.target === stage) close(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !viewer.hidden) close(); });
})();

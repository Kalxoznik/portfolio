// The site's link effect for the header: every letter rolls up and its copy rolls in from below.
// Text stays plain for screen readers (aria-label). Without JS the links simply change colour.
(function () {
  document.querySelectorAll(".wordmark, .top .back, .top .link").forEach(function (link) {
    if (!link.hasAttribute("aria-label")) link.setAttribute("aria-label", link.textContent.replace(/\s+/g, " ").trim());
    var walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
    var texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    var index = 0;
    texts.forEach(function (node) {
      if (!node.data.trim()) return;
      var parts = document.createDocumentFragment();
      node.data.split(/(\s+)/).forEach(function (part) {
        if (!part) return;
        if (/^\s/.test(part)) { parts.appendChild(document.createTextNode(part)); return; }
        var word = document.createElement("span");
        word.className = "roll-word";
        word.setAttribute("aria-hidden", "true");
        Array.from(part).forEach(function (ch) {
          var box = document.createElement("span");
          var glyph = document.createElement("span");
          box.className = "roll-char";
          box.style.setProperty("--i", index++);
          glyph.textContent = ch;
          box.appendChild(glyph);
          word.appendChild(box);
        });
        parts.appendChild(word);
      });
      node.replaceWith(parts);
    });
    link.style.setProperty("--n", index);
  });
})();

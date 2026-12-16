// HTML for the login, client and message pages. All dynamic text is escaped.
// Layout and tokens follow direction "C / Files" of the "Client portal" frames in the portfolio Figma file.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

const svg = (size, body, extra = '') => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${body}</svg>`;
const ICON = {
  sun: (s = 24) => svg(s, '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/>'),
  lock: (s = 28) => svg(s, '<rect x="4.5" y="10.5" width="15" height="10" rx="3"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.5" r="0.6"/>'),
  eye: (s = 22) => svg(s, '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  arrow: (s = 20) => svg(s, '<path d="M5 12h14M13 6l6 6-6 6"/>'),
  back: (s = 20) => svg(s, '<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  external: (s = 22) => svg(s, '<path d="M7 17L17 7M9 7h8v8"/>'),
  prev: (s = 20) => svg(s, '<path d="M5 12h14M12 5l7 7-7 7"/>'),
  next: (s = 20) => svg(s, '<path d="M19 12H5M12 19l-7-7 7-7"/>'),
  full: (s = 20) => svg(s, '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>'),
  down: (s = 20) => svg(s, '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'),
  file: (s = 44) => svg(s, '<path d="M6 2.75h8.5L19.25 7.5v13.75H6z"/><path d="M14.5 2.75V7.5h4.75"/>'),
  image: (s = 44) => svg(s, '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3L15 13l5 4.5"/>'),
  play: (s = 44) => svg(s, '<circle cx="12" cy="12" r="8.5"/><path d="M10.5 8.8l4.8 3.2-4.8 3.2z"/>'),
};
const iconFor = (f) => (f.kind === 'image' ? ICON.image : f.kind === 'video' ? ICON.play : ICON.file);

function layout({ title, body, headerRight = '', bare = false, script = 'portal.js' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<script src="/c/_static/theme.js"></script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Unbounded:wght@700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/c/_static/portal.css">
</head>
<body${bare ? ' class="deck-page"' : ''}>
${bare ? '' : `<header class="top">
  <a class="back" href="https://maxshakurov.com/">${ICON.back(16)}<span>Portfolio</span></a>
  <a class="wordmark" href="https://maxshakurov.com/">MAXSHAKUROV</a>
  <div class="top-right">${headerRight}<button class="theme-toggle" type="button" aria-label="Switch theme">${ICON.sun()}</button></div>
</header>`}
${body}
<script src="/c/_static/${script}" defer></script>
<script src="/c/_static/roll.js" defer></script>
</body>
</html>
`;
}

// "?hi=Name" in the link greets the visitor. It is plain text from the URL (letters, spaces,
// apostrophes and hyphens only, 30 chars), so it works the same for any slug and says nothing
// about whether the client exists.
export function greetingFrom(params) {
  const v = (params && params.get('hi')) || '';
  return /^[\p{L}\p{M}' -]{1,30}$/u.test(v.trim()) ? v.trim() : '';
}

// Three tilted file cards: image, PDF (in front) and video.
const STACK = `<div class="stack" aria-hidden="true"><span class="s-img">${ICON.image(44)}</span><span class="s-vid">${ICON.play(44)}</span><span class="s-pdf">${ICON.file(44)}</span></div>`;

export function loginPage(slug, error = '', greeting = '') {
  const action = `/c/${esc(slug)}/login${greeting ? `?hi=${encodeURIComponent(greeting)}` : ''}`;
  return layout({
    title: 'Private area — Max Shakurov',
    body: `<main class="stage">
  <section class="signin">
    ${STACK}
    <h1>${greeting ? `Hi, ${esc(greeting)}.` : 'Welcome.'}</h1>
    <p class="lead">Enter the password Max sent you to view your files.</p>
    <form method="post" action="${action}" class="login">
      <label for="password">Password</label>
      <div class="input${error ? ' has-error' : ''}">
        <input id="password" name="password" type="password" autocomplete="current-password" required autofocus${error ? ' aria-invalid="true" aria-describedby="login-error"' : ''}>
        <button class="reveal" type="button" aria-label="Show password" hidden>${ICON.eye()}</button>
      </div>
      ${error ? `<p class="error" id="login-error" role="alert">${esc(error)}</p>` : ''}
      <button type="submit" class="btn primary block">View files ${ICON.arrow()}</button>
    </form>
  </section>
</main>`,
  });
}

export function messagePage(heading, text) {
  return layout({
    title: `${heading} — Max Shakurov`,
    body: `<main class="stage">
  <section class="signin">
    ${STACK}
    <h1>${esc(heading)}</h1>
    <p class="lead">${esc(text)}</p>
  </section>
</main>`,
  });
}

export const expiredPage = () => messagePage('This link has expired', 'This link has expired — contact Max.');

const fileHref = (slug, name) => `/c/${esc(slug)}/f/${encodeURIComponent(name)}`;
const deckHref = (slug, name) => `/c/${esc(slug)}/deck/${encodeURIComponent(name)}`;
const kindLabel = (f) => (f.kind === 'pdf' ? 'PDF' : f.kind === 'image' ? 'Image' : f.kind === 'video' ? 'Video' : (f.ext || 'File').toUpperCase());
const titleOf = (f) => f.name.slice(0, f.name.length - (f.ext ? f.ext.length + 1 : 0));

function row(slug, f) {
  const href = fileHref(slug, f.name);
  const name = f.inline
    ? `<a class="open" href="${href}" data-kind="${f.kind}" data-name="${esc(f.name)}" data-inline="1">${esc(f.name)}</a>`
    : `<span>${esc(f.name)}</span>`;
  return `<li class="row">
  <span class="ico ico-${esc(f.kind)}">${iconFor(f)(26)}</span>
  <span class="fname">${name}</span>
  <span class="type">${esc(kindLabel(f))}</span>
  <span class="size">${formatSize(f.size)}</span>
  <a class="dl" href="${href}?download=1" download>Download ${ICON.down(20)}</a>
</li>`;
}

// One presentation: thumbnail, title and details, and the button that opens it in its own tab.
// `deckTitle` and `note` of client.json give the title and the details line (name of the file otherwise).
function deckRow(client, f, first) {
  const href = deckHref(client.slug, f.name);
  const title = (first && client.deckTitle) || titleOf(f);
  const meta = first ? client.note : '';
  const cover = f.cover
    ? `<img src="${fileHref(client.slug, f.cover)}" alt="" decoding="async">`
    : `<span class="cover-title">${esc(titleOf(f))}</span>`;
  return `<section class="presentation">
  <a class="deck-thumb" href="${href}" tabindex="-1" aria-hidden="true">${cover}</a>
  <div class="deck-text">
    <h2>${esc(title)}</h2>
    ${meta ? `<p class="meta">${esc(meta)}</p>` : ''}
  </div>
  <a class="btn primary open-deck" href="${href}">Open presentation ${ICON.external(22)}</a>
</section>`;
}

const formatDate = (iso) => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function clientPage(client, files) {
  const decks = files.filter((f) => f.kind === 'deck');
  const others = files.filter((f) => f.kind !== 'deck');
  const parts = [];
  if (decks.length) parts.push(decks.map((f, i) => deckRow(client, f, i === 0)).join('\n  '));
  // No files besides the presentation: no empty "Files" block.
  if (others.length) {
    parts.push(`<section class="files">
    <div class="cols"><span>Files (${others.length})</span><span class="c-type">Type</span><span class="c-size">Size</span><span></span></div>
    <ul>\n${others.map((f) => row(client.slug, f)).join('\n')}\n</ul>
  </section>`);
  }
  if (!files.length) parts.push('<p class="empty">No files here yet.</p>');
  const logout = `<form method="post" action="/c/${esc(client.slug)}/logout" class="logout"><button type="submit" class="link">Log out</button></form>`;
  return layout({
    title: `${client.title || 'Files'} — Max Shakurov`,
    headerRight: logout,
    body: `<main class="portal">
  <div class="intro">
    <p class="eyebrow">${ICON.lock(18)}<span>Client portal</span></p>
    <h1>${esc(client.title || 'Your files')}</h1>
    ${!decks.length && client.note ? `<p class="meta">${esc(client.note)}</p>` : ''}
  </div>
  ${parts.join('\n  ')}
</main>
<div class="viewer" hidden role="dialog" aria-modal="true" aria-label="File viewer">
  <div class="viewer-bar">
    <span class="viewer-name"></span>
    <a class="btn small ghost viewer-download" href="#" download>Download</a>
    <button type="button" class="btn small ghost viewer-close">Close</button>
  </div>
  <div class="viewer-stage"></div>
</div>`,
  });
}

// The page that shows a presentation: a slim bar (back, title, logo, slide counter, arrows, full screen)
// above the deck, which runs in a sandboxed frame. Layout follows "02 • Deck bar" in the Figma file.
// Arrows are mirrored: the decks are right-to-left, so "next" points left.
export function deckPage(client, file) {
  const title = (client.deckTitle) || titleOf(file);
  const act = (name, label, icon, extra = '') => `<button type="button" class="db-btn" data-act="${name}" aria-label="${label}"${extra}>${icon}</button>`;
  return layout({
    title: `${title} — ${client.title || 'Presentation'}`,
    bare: true,
    script: 'deck.js',
    body: `<header class="deckbar">
  <div class="db-left">
    <a class="db-back" href="/c/${esc(client.slug)}">${ICON.back(18)}<span class="db-back-long">Back to files</span><span class="db-back-short">Files</span></a>
    <span class="db-div" aria-hidden="true"></span>
    <span class="db-title"><b>${esc(title)}</b><span>${esc(client.title || '')}</span></span>
  </div>
  <a class="wordmark" href="https://maxshakurov.com/">MAXSHAKUROV</a>
  <div class="db-right">
    <span class="db-count" aria-live="polite"><b id="db-cur">1</b><span>/ <span id="db-total">12</span></span></span>
    <span class="db-nav">${act('next', 'Next slide', ICON.next(18))}${act('prev', 'Previous slide', ICON.prev(18), ' disabled')}</span>
    ${act('full', 'Full screen', ICON.full(18), ' hidden')}
  </div>
  <span class="db-progress" id="db-progress" aria-hidden="true"></span>
</header>
<iframe id="deck" class="deck-frame" src="${fileHref(client.slug, file.name)}" title="${esc(title)}" allow="fullscreen" allowfullscreen></iframe>
<div class="db-bottom">${act('next', 'Next slide', ICON.next(24))}${act('prev', 'Previous slide', ICON.prev(24), ' disabled')}</div>`,
  });
}

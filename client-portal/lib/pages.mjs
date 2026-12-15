// HTML for the login, client and message pages. All dynamic text is escaped.
// Layout and tokens follow the "Client portal" frames in the portfolio Figma file.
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
  down: (s = 18) => svg(s, '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'),
  file: (s = 44) => svg(s, '<path d="M6 2.75h8.5L19.25 7.5v13.75H6z"/><path d="M14.5 2.75V7.5h4.75"/>'),
};

function layout({ title, body, scripts = '' }) {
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
<body>
<header class="top">
  <a class="back" href="https://maxshakurov.com/">← maxshakurov.com</a>
  <a class="wordmark" href="https://maxshakurov.com/">MAXSHAKUROV</a>
  <button class="theme-toggle" type="button" aria-label="Switch theme">${ICON.sun()}</button>
</header>
${body}
<script src="/c/_static/portal.js" defer></script>${scripts}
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

export function loginPage(slug, error = '', greeting = '') {
  const action = `/c/${esc(slug)}/login${greeting ? `?hi=${encodeURIComponent(greeting)}` : ''}`;
  return layout({
    title: 'Private area — Max Shakurov',
    body: `<main class="center">
  <section class="card login-card">
    <span class="tile">${ICON.lock()}</span>
    <div class="heading">
      <p class="eyebrow">Private area</p>
      <h1>${greeting ? `Hi ${esc(greeting)}, enter your password` : 'Enter your password'}</h1>
      <p class="hint">Max shared this page with you personally. Use the password from his message.</p>
    </div>
    <form method="post" action="${action}" class="login">
      <label for="password">Password</label>
      <div class="input${error ? ' has-error' : ''}">
        <input id="password" name="password" type="password" autocomplete="current-password" required autofocus${error ? ' aria-invalid="true" aria-describedby="login-error"' : ''}>
        <button class="reveal" type="button" aria-label="Show password" hidden>${ICON.eye()}</button>
      </div>
      ${error ? `<p class="error" id="login-error" role="alert">${esc(error)}</p>` : ''}
      <button type="submit" class="btn primary block">Open ${ICON.arrow()}</button>
    </form>
    <p class="help">Lost the password? <a href="mailto:max.shakurov@gmail.com">Ask Max</a></p>
  </section>
</main>`,
  });
}

export function messagePage(heading, text) {
  return layout({
    title: `${heading} — Max Shakurov`,
    body: `<main class="center">
  <section class="card login-card">
    <span class="tile">${ICON.lock()}</span>
    <div class="heading">
      <p class="eyebrow">Private area</p>
      <h1>${esc(heading)}</h1>
      <p class="hint">${esc(text)}</p>
    </div>
  </section>
</main>`,
  });
}

export const expiredPage = () => messagePage('This link has expired', 'This link has expired — contact Max.');

const fileHref = (slug, name) => `/c/${esc(slug)}/f/${encodeURIComponent(name)}`;
const kindLabel = (f) => (f.kind === 'pdf' ? 'PDF' : f.kind === 'image' ? 'Image' : f.kind === 'video' ? 'Video' : f.kind === 'deck' ? 'Presentation' : (f.ext || 'File').toUpperCase());
const titleOf = (f) => f.name.slice(0, f.name.length - (f.ext ? f.ext.length + 1 : 0));

function card(slug, f) {
  const href = fileHref(slug, f.name);
  let thumb;
  if (f.kind === 'image') thumb = `<img src="${href}" alt="" loading="lazy" decoding="async">`;
  else if (f.kind === 'video') thumb = `<video src="${href}#t=0.1" preload="metadata" muted playsinline tabindex="-1"></video>`;
  else thumb = `<span class="icon">${ICON.file()}</span>`;
  return `<li class="file">
  <a class="open" href="${href}" data-kind="${f.kind}" data-name="${esc(f.name)}" data-inline="${f.inline ? 1 : 0}">
    <span class="thumb">${thumb}</span>
    <span class="meta"><span class="name">${esc(f.name)}</span><span class="info">${esc(kindLabel(f))} · ${formatSize(f.size)}</span></span>
  </a>
  <a class="btn small ghost" href="${href}?download=1" download>Download ${ICON.down(18)}</a>
</li>`;
}

function deckCard(slug, f) {
  const href = fileHref(slug, f.name);
  const cover = f.cover
    ? `<img src="${fileHref(slug, f.cover)}" alt="" decoding="async">`
    : `<span class="cover-title">${esc(titleOf(f))}</span>`;
  return `<li class="deck">
  <a class="deck-cover open" href="${href}" data-kind="deck" data-name="${esc(f.name)}" data-inline="1" tabindex="-1" aria-hidden="true">${cover}</a>
  <div class="deck-info">
    <span class="badge">Presentation</span>
    <h2>${esc(titleOf(f))}</h2>
    <p class="hint">Opens full screen. Use the arrow keys or swipe to move between slides, F for full screen.</p>
    <div class="actions">
      <a class="btn primary open" href="${href}" data-kind="deck" data-name="${esc(f.name)}" data-inline="1">Open presentation ${ICON.arrow()}</a>
      ${f.pdf ? `<a class="btn ghost" href="${fileHref(slug, f.pdf)}?download=1" download>Download PDF ${ICON.down(20)}</a>` : ''}
    </div>
  </div>
</li>`;
}

const formatDate = (iso) => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function clientPage(client, files) {
  const decks = files.filter((f) => f.kind === 'deck');
  const others = files.filter((f) => f.kind !== 'deck');
  const parts = [];
  if (decks.length) {
    parts.push(`<section class="block"><p class="label">Presentation${decks.length > 1 ? 's' : ''}</p>
  <ul class="decks">\n${decks.map((f) => deckCard(client.slug, f)).join('\n')}\n</ul></section>`);
  }
  if (others.length) {
    parts.push(`<section class="block"><p class="label">Files · ${others.length}</p>
  <ul class="files">\n${others.map((f) => card(client.slug, f)).join('\n')}\n</ul></section>`);
  }
  if (!files.length) parts.push('<p class="note">No files here yet.</p>');
  const expiry = client.expiresAt && !Number.isNaN(Date.parse(client.expiresAt)) ? ` · link valid until ${formatDate(client.expiresAt)}` : '';
  return layout({
    title: `${client.title || 'Files'} — Max Shakurov`,
    body: `<main class="wide">
  <div class="title-block">
    <p class="eyebrow">Private area</p>
    <h1 class="client-title">${esc(client.title || 'Your files')}</h1>
    ${client.note ? `<p class="note">${esc(client.note)}</p>` : ''}
  </div>
  ${parts.join('\n  ')}
  <footer class="foot">
    <form method="post" action="/c/${esc(client.slug)}/logout" class="logout"><button type="submit" class="link">Log out</button></form>
    <span class="expiry">Shared by Max Shakurov${expiry}</span>
  </footer>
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

// HTML for the login, client and message pages. All dynamic text is escaped.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

const ICON = {
  pdf: '<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M6 2.75h8.5L19.25 7.5v13.75H6z"/><path d="M14.5 2.75V7.5h4.75"/><text x="12.2" y="17" font-size="5.2" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="Inter, sans-serif">PDF</text></svg>',
  file: '<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M6 2.75h8.5L19.25 7.5v13.75H6z"/><path d="M14.5 2.75V7.5h4.75"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/></svg>',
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
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Unbounded:wght@700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/c/_static/portal.css">
</head>
<body>
<header class="top">
  <a class="wordmark" href="https://maxshakurov.com/">MAXSHAKUROV</a>
  <button class="theme-toggle" type="button" aria-label="Switch theme">${ICON.sun}</button>
</header>
${body}
<script src="/c/_static/portal.js" defer></script>${scripts}
</body>
</html>
`;
}

export function loginPage(slug, error = '') {
  return layout({
    title: 'Private area — Max Shakurov',
    body: `<main class="narrow">
  <p class="eyebrow">Private area</p>
  <h1>Enter your password</h1>
  <form method="post" action="/c/${esc(slug)}/login" class="login">
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
    <button type="submit" class="btn">Open</button>
  </form>
</main>`,
  });
}

export function messagePage(heading, text) {
  return layout({
    title: `${heading} — Max Shakurov`,
    body: `<main class="narrow">
  <p class="eyebrow">Private area</p>
  <h1>${esc(heading)}</h1>
  <p class="note">${esc(text)}</p>
</main>`,
  });
}

export const expiredPage = () => messagePage('This link has expired', 'This link has expired — contact Max.');

function card(slug, f) {
  const href = `/c/${esc(slug)}/f/${encodeURIComponent(f.name)}`;
  const label = f.kind === 'pdf' ? 'PDF' : f.kind === 'image' ? 'Image' : f.kind === 'video' ? 'Video' : (f.ext || 'File').toUpperCase();
  let thumb;
  if (f.kind === 'image') thumb = `<img src="${href}" alt="" loading="lazy" decoding="async">`;
  else if (f.kind === 'video') thumb = `<video src="${href}#t=0.1" preload="metadata" muted playsinline tabindex="-1"></video>`;
  else thumb = `<span class="icon">${f.kind === 'pdf' ? ICON.pdf : ICON.file}</span>`;
  return `<li class="file">
  <a class="open" href="${href}" data-kind="${f.kind}" data-name="${esc(f.name)}" data-inline="${f.inline ? 1 : 0}">
    <span class="thumb">${thumb}</span>
    <span class="meta"><span class="name">${esc(f.name)}</span><span class="info">${esc(label)} · ${formatSize(f.size)}</span></span>
  </a>
  <a class="btn small" href="${href}?download=1" download>Download</a>
</li>`;
}

export function clientPage(client, files) {
  const list = files.length
    ? `<ul class="files">\n${files.map((f) => card(client.slug, f)).join('\n')}\n</ul>`
    : '<p class="note">No files here yet.</p>';
  return layout({
    title: `${client.title || 'Files'} — Max Shakurov`,
    body: `<main>
  <p class="eyebrow">Private area</p>
  <h1>${esc(client.title || 'Your files')}</h1>
  ${client.note ? `<p class="note">${esc(client.note)}</p>` : ''}
  ${list}
  <form method="post" action="/c/${esc(client.slug)}/logout" class="logout"><button type="submit" class="link">Log out</button></form>
</main>
<div class="viewer" hidden role="dialog" aria-modal="true" aria-label="File viewer">
  <div class="viewer-bar">
    <span class="viewer-name"></span>
    <a class="btn small viewer-download" href="#" download>Download</a>
    <button type="button" class="btn small ghost viewer-close">Close</button>
  </div>
  <div class="viewer-stage"></div>
</div>`,
  });
}

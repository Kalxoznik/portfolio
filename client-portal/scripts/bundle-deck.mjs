// Packs an HTML deck folder (index.html + css/js/fonts/images) into ONE html file
// with everything inlined, so the portal can serve it as a single file.
//
//   node scripts/bundle-deck.mjs "<deck folder>" "<out.html>"
//
// - <link rel="stylesheet"> and <script src> are inlined (scripts keep their order and
//   move to the end of <body>, which is what `defer` did before).
// - url(...) in CSS and src="..." / poster="..." in HTML become data: URIs.
// - Anything that points outside the folder or to the network is reported and fails
//   the build: the portal serves decks with a CSP that blocks the network anyway.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
};

const [dirArg, outArg] = process.argv.slice(2);
if (!dirArg || !outArg) {
  console.error('usage: node scripts/bundle-deck.mjs <deck folder> <out.html>');
  process.exit(2);
}
const root = path.resolve(dirArg);
const problems = [];

function resolveLocal(ref, baseDir) {
  if (/^(data:|#|about:)/i.test(ref)) return null;
  if (/^(https?:)?\/\//i.test(ref) || /^[a-z][a-z0-9+.-]*:/i.test(ref)) {
    problems.push(`external reference: ${ref}`);
    return null;
  }
  const clean = ref.split(/[?#]/)[0];
  const abs = path.resolve(baseDir, decodeURIComponent(clean));
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    problems.push(`outside the deck folder: ${ref}`);
    return null;
  }
  return abs;
}

function dataUri(abs) {
  const mime = MIME[path.extname(abs).toLowerCase()];
  if (!mime) { problems.push(`unknown file type: ${abs}`); return null; }
  return `data:${mime};base64,${readFileSync(abs).toString('base64')}`;
}

function inlineUrls(text, baseDir) {
  return text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, ref) => {
    const abs = resolveLocal(ref.trim(), baseDir);
    const uri = abs && dataUri(abs);
    return uri ? `url("${uri}")` : m;
  });
}

let html = readFileSync(path.join(root, 'index.html'), 'utf8');

// Stylesheets.
html = html.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, (tag) => {
  const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
  const abs = href && resolveLocal(href, root);
  if (!abs) return tag;
  const css = inlineUrls(readFileSync(abs, 'utf8'), path.dirname(abs));
  return `<style>\n${css.replace(/<\/style/gi, '<\\/style')}\n</style>`;
});

// Scripts: collected in document order, appended before </body>.
const scripts = [];
html = html.replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, a, src, b) => {
  const abs = resolveLocal(src, root);
  if (!abs) return tag;
  const attrs = `${a} ${b}`.replace(/\b(defer|async)\b/gi, '').replace(/\s+/g, ' ').trim();
  const code = readFileSync(abs, 'utf8').replace(/<\/script/gi, '<\\/script');
  scripts.push(`<script${attrs ? ' ' + attrs : ''}>\n${code}\n</script>`);
  return '';
});
if (scripts.length) {
  if (!/<\/body>/i.test(html)) problems.push('no </body> found');
  html = html.replace(/<\/body>/i, () => `${scripts.join('\n')}\n</body>`);
}

// Images and other src/poster attributes, inline <style> blocks, style="" attributes.
html = html.replace(/\b(src|poster)=["']([^"']+)["']/gi, (m, attr, ref) => {
  const abs = resolveLocal(ref, root);
  const uri = abs && dataUri(abs);
  return uri ? `${attr}="${uri}"` : m;
});
html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (block) => inlineUrls(block, root));
html = html.replace(/\bstyle="([^"]*)"/gi, (m, css) => `style="${inlineUrls(css, root).replace(/"/g, '&quot;')}"`);

if (/\b(?:src|href)=["']\s*(?:https?:)?\/\//i.test(html)) problems.push('network reference left in the page');

if (problems.length) {
  console.error('Not bundled:\n - ' + [...new Set(problems)].join('\n - '));
  process.exit(1);
}
writeFileSync(path.resolve(outArg), html);
console.log(`${path.resolve(outArg)}  ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB, ${scripts.length} script(s) inlined`);

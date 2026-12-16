# Client portal

A small private portal: Max sends a client a link like `https://maxshakurov.com/c/acme`
and a password. The client logs in and sees only their own files (presentations,
images, videos) to view or download.

Plain Node (>= 22), no dependencies: `node:http`, `node:crypto`. It is **not** part
of the static site deploy and is never published as files. Nothing secret goes into
git: `client-portal/data/` and `.env` are in `.gitignore`.

## Run it locally

```sh
cd client-portal
npm run demo     # makes clients "demo" and "demo2" with sample files, prints passwords once
npm start        # http://127.0.0.1:43200/c/demo
npm test         # node --test
```

Log in at `/c/demo`, view and download the files. The `demo` session does not open
`/c/demo2` (and the other way round).

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `43200` | Listens on `127.0.0.1` only. |
| `PORTAL_DATA` | `client-portal/data` | Data directory. |
| `PORTAL_SECRET` | none | HMAC key for session tokens. **Required** when `NODE_ENV=production`; in dev a random one is made per start (sessions end on restart). Use 32+ random bytes, e.g. `openssl rand -hex 32`. Changing it logs everyone out. |
| `NODE_ENV` | | `production` makes the secret mandatory. |
| `PORTAL_TRUST_PROXY` | off | `1` takes the client IP from the last `X-Forwarded-For` entry (set by your own reverse proxy). Without it the rate limit would see only the proxy's IP. |
| `PORTAL_ORIGIN` | | Extra allowed origins for the same-origin check on login/logout, comma separated (e.g. `https://maxshakurov.com`). The proxy must pass the original `Host` header, otherwise list the origin here. |

## Data layout

```
<PORTAL_DATA>/clients/<slug>/
  client.json     title, note, passwordHash, createdAt, expiresAt, files
  files/          the client's files (regular files only; dotfiles and symlinks are ignored)
  access.log      JSON lines, written by the service
```

`client.json`:

```json
{
  "title": "Acme rebrand",
  "note": "Short text Max writes, shown under the title.",
  "passwordHash": "scrypt$16384$8$1$<salt>$<hash>",
  "createdAt": "2026-12-10T09:00:00.000Z",
  "expiresAt": null,
  "files": ["Proposal.pdf", "Moodboard.png"]
}
```

- `slug`: lowercase letters, digits and `-`, 1–40 chars, no leading/trailing `-`.
- `passwordHash`: made by `hashPassword()` in `lib/auth.mjs` (scrypt, random salt).
  Changing it ends all existing sessions of that client.
- `expiresAt`: ISO date or `null`. After it, the page, login and files show
  "This link has expired — contact Max". An unreadable date counts as expired.
- `files`: optional display order; the rest follow alphabetically.

`access.log` lines: `{"t":"…","event":"login_ok|login_failed|file_view|file_download","ip":"…","file":"…"}`.
A range request for a video seek is not logged again.

## Routes

| | |
|---|---|
| `GET /c/<slug>` | Login page without a valid session, client page with one. |
| `GET /c/<slug>?hi=Morya` | Same, and the login page greets "Hi, Morya.". The name comes from the link (letters, spaces, `'`, `-`, up to 30), so it is the same for every slug and does not reveal whether a client exists. |
| `POST /c/<slug>/login` | Checks the password, sets the cookie, redirects (303) to `/c/<slug>`. |
| `POST /c/<slug>/logout` | Clears the cookie. |
| `GET /c/<slug>/f/<file>` | The file, only with a session for that slug. Inline for PDF, images, video; `?download=1` for attachment. HTTP Range supported. |
| `GET /c/_static/*` | The page's CSS and JS. |

## Security notes

- Passwords: scrypt (N=16384, r=8, p=1) with a 16-byte salt, compared in constant time.
  Unknown slugs run a dummy hash, so timing does not tell which clients exist.
- Sessions: `base64url(json).HMAC-SHA256`, holding the slug, an expiry (7 days) and a
  tag of the password hash. Cookie `portal_<slug>`, `Path=/c/<slug>`, `HttpOnly`,
  `SameSite=Lax`, `Secure` unless the host is localhost.
- Unknown slug and wrong password give the same page. 5 failed tries per 15 min per
  IP + slug (also for slugs that do not exist), then HTTP 429. In memory: a restart resets it.
- Login and logout need a same-origin `Origin` (or `Sec-Fetch-Site`, or `Referer`).
- File names are checked against the real contents of `files/`; `..`, slashes,
  dotfiles and symlinks never match.
- Headers: `X-Robots-Tag: noindex`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: same-origin`, CSP (`default-src 'none'`; only own scripts and
  styles plus Google Fonts, like the site). Served files get a CSP with no scripts at all.
- HTML decks (below) are the one exception: they get their own CSP with `sandbox allow-scripts`
  (no `allow-same-origin`): inline script and style only, `data:` images and fonts, no network
  (`connect-src 'none'`), no forms, framed only by the portal. The deck runs in an opaque origin,
  so it cannot read the portal's cookies, storage or pages.

## Client commands

Run from `client-portal/`; with npm put `--` before the arguments.

```sh
npm run client:add -- acme "Acme rebrand" ~/Desktop/acme-files --note "Round 2" --days 30
npm run client:list
npm run client:password -- acme     # new password, old sessions stop working
npm run client:revoke -- acme       # blocks the link and sessions, keeps the files
npm run client:remove -- acme       # asks you to type the slug (--yes skips it)
npm run client:log -- acme
```

- `client:add` copies the plain files of the folder (no subfolders, dotfiles or
  symlinks; they are listed as skipped), writes `client.json` and prints the link and
  the password **once**. Only the scrypt hash is stored. Send them in two messages.
  Password: 4 random words + 3 digits (`river-amber-plum-tiger-482`, ~38 bits; the
  login limit is 5 tries per 15 min and scrypt is slow).
- `client:password` and `client:revoke` end sessions: the session carries a tag of
  the password hash, and a revoked client (`revokedAt` in `client.json`) is treated
  like an expired link. There is no un-revoke command: delete `revokedAt` by hand or
  run `client:password` after removing it.
- `PORTAL_BASE_URL` (default `https://maxshakurov.com`) sets the printed link.

**Target.** `--local` (default) uses `PORTAL_DATA`. `--server` works on the server's
data folder over ssh/rsync and needs `PORTAL_SSH_HOST` (a host alias from your
`~/.ssh/config`) and `PORTAL_REMOTE_DATA` (absolute path of the data folder there).
It pulls the client's `client.json`, changes it with the same code, and pushes it
back (never `access.log`). **`--server` is implemented and unit-tested with a fake
ssh/rsync only; it has not run against a real server** until the deploy card sets one up.
`client:list --server` does not pull `files/`, so it counts files from `client.json`.

## Presentations (HTML decks)

A deck is **one `.html` file** with everything inside it. Build it from a deck folder
(`index.html` + `css/`, `js/`, `fonts/`, `assets/`):

```sh
npm run deck:bundle -- "<deck folder>" "<folder for the client>/My deck.html"
```

The bundler inlines CSS, scripts (moved to the end of `<body>`), fonts and images, and refuses
anything that points to the network or outside the folder. Put the result into the client's
folder (`client:add`) and it shows up as the presentation row at the top of the client page: a
thumbnail, the title, a details line and an "Open presentation" button. The deck opens in its own
page `/c/<slug>/deck/<file>`: a slim bar (back to files, title, logo, slide counter, next/previous, full screen) above the deck, which runs in a sandboxed frame. The deck reports its slide number to the bar through `postMessage` (a small bridge script is added to the inline copy only; the file on disk and the download are untouched), and the link keeps the slide (`#5`). The other files of the client are listed
below it in a table (type, size, Download); the table is not shown when the deck is the only file.

Cover: a file named `<deck name>.cover.png` (or `.jpg`, `.jpeg`, `.webp`) next to the deck is its
cover image. It is used as the thumbnail and left out of the file list. Without one the thumbnail
is a gradient with the deck's name.

PDF: a PDF of the deck is an ordinary file in the table, with its Download link. Make it with
`scripts/make-deck-pdf.py` (Python + Playwright): one page per slide, 1920x1080, text stays text.

Titles: the row shows the file name as the title. `client:set` changes what the page says:
`npm run client:set -- <slug> --deck-title "Pitch deck" --note "v1.0 · 12 slides · Hebrew (RTL) · Dec 15, 2026"`
(`--title` is the page title; an empty value clears a field).

Design: the pages follow direction C ("Files") of section "Client portal / 01" in the portfolio
Figma file: a login page with file cards (`C / Files — Login`) and the client page
(`C / Files — Portal`).

## Not here yet

Reverse proxy, process manager and deploy come in a later card. `scripts/make-demo.mjs`
still makes the two demo clients.

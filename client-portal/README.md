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
  `Referrer-Policy: no-referrer`, CSP (`default-src 'none'`; only own scripts and
  styles plus Google Fonts, like the site).

## Not here yet

Reverse proxy, process manager and deploy come in a later card. Creating clients is
`scripts/make-demo.mjs` for now (proper CLI scripts are the next card).

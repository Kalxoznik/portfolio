// Creates two demo clients ("demo" and "demo2") with sample files in the dev
// data dir. Passwords are random and printed once. Run again for new ones.
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../lib/auth.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.PORTAL_DATA || path.join(here, '..', 'data'));

// A 640x400 PNG gradient, written by hand so the script needs no tools.
function png(w, h, rgb) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(rgb[i] * (0.35 + 0.65 * (x / w)) * (1 - 0.4 * (y / h)));
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function pdf(text) {
  const stream = `BT /F1 28 Tf 72 700 Td (${text}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

async function makeClient(slug, title, note, rgb) {
  const dir = path.join(dataDir, 'clients', slug);
  await rm(dir, { recursive: true, force: true });
  await mkdir(path.join(dir, 'files'), { recursive: true });
  const password = randomBytes(9).toString('base64url');
  await writeFile(path.join(dir, 'client.json'), JSON.stringify({
    title, note, passwordHash: hashPassword(password), createdAt: new Date().toISOString(), expiresAt: null,
  }, null, 2) + '\n');
  await writeFile(path.join(dir, 'files', 'Moodboard.png'), png(640, 400, rgb));
  await writeFile(path.join(dir, 'files', 'Proposal.pdf'), pdf(`${title} - proposal`));
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24:duration=6', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(dir, 'files', 'Walkthrough.mp4')]);
  } catch {
    await writeFile(path.join(dir, 'files', 'Sketch.png'), png(640, 400, rgb.slice().reverse())); // no ffmpeg: a second image
  }
  return password;
}

const demo = await makeClient('demo', 'Demo project', 'A first look at the work. Everything here is only for you.', [59, 110, 245]);
const demo2 = await makeClient('demo2', 'Second demo', 'A different client, to check that sessions stay apart.', [245, 120, 59]);
console.log(`Data dir: ${dataDir}\n`);
console.log(`http://127.0.0.1:43200/c/demo   password: ${demo}`);
console.log(`http://127.0.0.1:43200/c/demo2  password: ${demo2}\n`);
console.log('Passwords are shown once. Start the server with: npm start (in client-portal/)');

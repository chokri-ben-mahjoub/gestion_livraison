// Dessine les icônes de l'application (camion blanc sur dégradé) : node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const out = new URL('../client/public/', import.meta.url);
mkdirSync(out, { recursive: true });

// Formes sur une grille de 100 × 100.
const box = (x, y, x0, y0, x1, y1, r) =>
  Math.hypot(x - Math.min(Math.max(x, x0 + r), x1 - r), y - Math.min(Math.max(y, y0 + r), y1 - r)) <= r;
const wheel = (x, y, cx, r) => Math.hypot(x - cx, y - 66) <= r;
const truck = (x, y) => {
  if (wheel(x, y, 36, 3.5) || wheel(x, y, 68, 3.5)) return false;
  if (wheel(x, y, 36, 8) || wheel(x, y, 68, 8)) return true;
  if (wheel(x, y, 36, 11) || wheel(x, y, 68, 11)) return false;
  const cargo = box(x, y, 22, 32, 57, 66, 4);
  // Cabine : toit incliné vers l'avant, avec une vitre.
  const cab = x >= 60 && x <= 80 && y <= 66 && y >= 42 + Math.max(0, x - 68) * 1.1;
  const window = x >= 64 && x <= 71 && y >= 46 && y <= 53;
  return cargo || (cab && !window);
};

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function png(size, radius) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0, 0];
      // 4 × 4 échantillons par pixel pour lisser les bords.
      for (let s = 0; s < 16; s++) {
        const x = ((px + (s % 4 + 0.5) / 4) / size) * 100;
        const y = ((py + (Math.floor(s / 4) + 0.5) / 4) / size) * 100;
        if (!box(x, y, 0, 0, 100, 100, radius)) continue;
        const color = truck(x, y) ? [255, 255, 255] : mix([99, 52, 233], [14, 165, 233], (x + y) / 200);
        color.forEach((v, i) => { sum[i] += v; });
        sum[3] += 1;
      }
      const at = py * (size * 4 + 1) + 1 + px * 4;
      for (let i = 0; i < 3; i++) raw[at + i] = sum[3] ? Math.round(sum[i] / sum[3]) : 0;
      raw[at + 3] = Math.round((sum[3] / 16) * 255);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    const check = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Les téléphones découpent eux-mêmes les icônes « maskable » et Apple : fond plein pour celles-là.
for (const [name, size, radius] of [
  ['icon-192.png', 192, 22], ['icon-512.png', 512, 22], ['icon-maskable.png', 512, 0], ['apple-touch-icon.png', 180, 0],
]) writeFileSync(new URL(name, out), png(size, radius));

// Prepares the cockpit photograph from src/photo/cockpits/r8.json:
// adds margin where the picture needs it, paints out badges, makes the windscreen and screens see-through and
// swaps the showroom in the mirror for a dim evening gradient.
// Sources and licences are in CREDITS.md; the outputs carry the same licence as their photo.
//
// node scripts/make-photo.mjs r8 [preview.jpg]
import fs from 'node:fs';
import sharp from 'sharp';
import { straighten } from '../src/photo/geometry.ts';

const [car, preview] = process.argv.slice(2);
const layout = JSON.parse(fs.readFileSync(`src/photo/cockpits/${car}.json`, 'utf8'));
const [left, top, right, bottom] = layout.pad;
const ease = layout.ease ?? 160; // how far inside a margined side the shadow begins
const edge = layout.edge ?? 0.55; // how much light is left at the photo's own edge

const source = await sharp(layout.source, { failOn: 'none', limitInputPixels: false }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: SW, height: SH } = source.info;
const W = SW + left + right, H = SH + top + bottom;
if (W !== layout.width || H !== layout.height) throw new Error(`${car}: layout says ${layout.width}x${layout.height}, photo makes ${W}x${H}`);

// ---- the photo on its margins: outside it, the edge continues, softened, and fades to shadow ----
const data = Buffer.alloc(W * H * 4);
// a heavily blurred copy, so the margins never show streaks from single rows of pixels
const soft = await sharp(source.data, { raw: { width: SW, height: SH, channels: 4 }, limitInputPixels: false }).blur(40).raw().toBuffer();
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const sx = x - left, sy = y - top;
    const cx = Math.max(0, Math.min(SW - 1, sx)), cy = Math.max(0, Math.min(SH - 1, sy));
    const outside = Math.max(cx - sx, sx - cx, cy - sy, sy - cy, 0);
    let light = outside ? Math.max(0.05, edge - outside / 240) : 1;
    if (!outside) {
      // ease into the shadow just inside any side that has a margin
      const near = Math.min(left ? sx : 1e9, right ? SW - 1 - sx : 1e9);
      if (near < ease) light = edge + (1 - edge) * (near / ease) ** (ease > 160 ? 1.4 : 1);
      // and below a top margin, where something other than windscreen meets it, such as a pillar
      if (top && layout.easeTop && sy < layout.easeTop) light *= edge + (1 - edge) * (sy / layout.easeTop);
      const below = SH - 1 - sy;
      if (bottom && layout.easeBottom && below < layout.easeBottom) light *= edge + (1 - edge) * (below / layout.easeBottom);
    }
    // sample a little inside the edge, from the soft copy more and more as it goes out
    const mix = Math.min(1, outside / 40);
    const ix = Math.max(0, Math.min(SW - 1, sx < 0 ? Math.min(24, -sx) : sx >= SW ? SW - 1 - Math.min(24, sx - SW + 1) : sx));
    const iy = Math.max(0, Math.min(SH - 1, sy < 0 ? Math.min(24, -sy) : sy >= SH ? SH - 1 - Math.min(24, sy - SH + 1) : sy));
    const from = (cy * SW + cx) * 4, blurred = (iy * SW + ix) * 4, to = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) data[to + c] = (source.data[from + c] * (1 - mix) + soft[blurred + c] * mix) * light;
    data[to + 3] = 255;
  }
}

// a colour cast from the lighting where the photo was taken, balanced out (only where a layout asks)
if (layout.balance) {
  for (let p = 0; p < W * H; p++) for (let c = 0; c < 3; c++) data[p * 4 + c] = Math.min(255, data[p * 4 + c] * layout.balance[c]);
}

/** Layout positions are on the original photo; this moves them onto the finished picture. */
const move = (poly) => poly.map(([x, y]) => [x + left, y + top]);

async function coverage(polys, feather, grow = 0) {
  const edge = grow ? ` stroke="#fff" stroke-width="${grow * 2}" stroke-linejoin="round"` : '';
  const shapes = polys.map((p) => `<polygon points="${p.map((q) => q.join(',')).join(' ')}" fill="#fff"${edge}/>`).join('');
  let img = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/>${shapes}</svg>`), { limitInputPixels: false });
  if (feather) img = img.blur(feather);
  const raw = await img.extractChannel(0).raw().toBuffer();
  return (i) => raw[i] / 255;
}

let seed = 12345;
const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

/** Smoothly fills a large masked area from its surroundings, coarse to fine, then adds grain. */
function fill(mask, outline) {
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 40), y0 = Math.max(0, Math.floor(Math.min(...ys)) - 40);
  const x1 = Math.min(W - 1, Math.ceil(Math.max(...xs)) + 40), y1 = Math.min(H - 1, Math.ceil(Math.max(...ys)) + 40);
  const original = Buffer.from(data);
  let coarser = null;
  for (const f of [16, 4, 1]) {
    const w = Math.ceil((x1 - x0 + 1) / f), h = Math.ceil((y1 - y0 + 1) / f);
    const value = new Float64Array(w * h * 3), open = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const sum = [0, 0, 0];
      let n = 0;
      for (let y = y0 + j * f; y < Math.min(H, y0 + (j + 1) * f); y++) for (let x = x0 + i * f; x < Math.min(W, x0 + (i + 1) * f); x++) {
        if (mask(y * W + x) > 0.5) continue;
        for (let c = 0; c < 3; c++) sum[c] += original[(y * W + x) * 4 + c];
        n++;
      }
      open[j * w + i] = n < (f * f) / 2 ? 1 : 0;
      for (let c = 0; c < 3; c++) {
        value[(j * w + i) * 3 + c] = open[j * w + i] ? (coarser ? coarser(x0 + (i + 0.5) * f, y0 + (j + 0.5) * f, c) : 40) : sum[c] / n;
      }
    }
    for (let it = 0; it < (f === 1 ? 120 : 600); it++) {
      for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
        if (!open[j * w + i]) continue;
        const k = (j * w + i) * 3;
        for (let c = 0; c < 3; c++) value[k + c] += 1.85 * ((value[k - 3 + c] + value[k + 3 + c] + value[k - w * 3 + c] + value[k + w * 3 + c]) / 4 - value[k + c]);
      }
    }
    coarser = (x, y, c) => {
      const u = Math.max(0, Math.min(w - 1.001, (x - x0) / f - 0.5)), v = Math.max(0, Math.min(h - 1.001, (y - y0) / f - 0.5));
      const i = u | 0, j = v | 0, a = u - i, b = v - j, k = (j * w + i) * 3 + c;
      return (value[k] * (1 - a) + value[k + 3] * a) * (1 - b) + (value[k + w * 3] * (1 - a) + value[k + w * 3 + 3] * a) * b;
    };
  }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const p = y * W + x;
    if (mask(p) <= 0.5) continue;
    const noise = (rand() - 0.5) * 9;
    for (let c = 0; c < 3; c++) data[p * 4 + c] = Math.max(0, Math.min(255, coarser(x + 0.5, y + 0.5, c) + noise));
  }
}

/** Fills a polygon from its surroundings (or from a nearby patch), then adds grain. */
async function paintOut({ poly, mode, from, grow = 0, grain: texture }) {
  const shape = move(poly);
  const cover = await coverage([shape], grow ? 5 : 2.2, grow);
  const xs = shape.map((p) => p[0]), ys = shape.map((p) => p[1]);
  const pad = 12 + grow;
  const x0 = Math.max(1, Math.floor(Math.min(...xs)) - pad), y0 = Math.max(1, Math.floor(Math.min(...ys)) - pad);
  const x1 = Math.min(W - 2, Math.ceil(Math.max(...xs)) + pad), y1 = Math.min(H - 2, Math.ceil(Math.max(...ys)) + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const original = Buffer.from(data);
  if (from) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const p = y * W + x, a = cover(p);
      if (a < 0.002) continue;
      const q = (Math.min(H - 1, y + from[1]) * W + Math.min(W - 1, x + from[0])) * 4;
      for (let c = 0; c < 3; c++) data[p * 4 + c] = data[p * 4 + c] * (1 - a) + original[q + c] * a;
    }
    return;
  }
  const inside = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) inside[y * w + x] = cover((y0 + y) * W + x0 + x) > 0.02 ? 1 : 0;
  for (let c = 0; c < 3; c++) {
    const v = new Float64Array(w * h);
    let sum = 0, n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      v[y * w + x] = original[((y0 + y) * W + x0 + x) * 4 + c];
      if (!inside[y * w + x]) { sum += v[y * w + x]; n++; }
    }
    if (mode === 'columns') {
      for (let x = 0; x < w; x++) {
        let first = -1, last = -1;
        for (let y = 0; y < h; y++) if (inside[y * w + x]) { if (first < 0) first = y; last = y; }
        if (first < 0) continue;
        const a = v[Math.max(0, first - 3) * w + x], b = v[Math.min(h - 1, last + 3) * w + x];
        for (let y = first; y <= last; y++) v[y * w + x] = a + ((b - a) * (y - first + 1)) / (last - first + 2);
      }
    } else {
      for (let i = 0; i < v.length; i++) if (inside[i]) v[i] = sum / n;
      for (let it = 0; it < 2500; it++) {
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (inside[i]) v[i] += 1.85 * ((v[i - 1] + v[i + 1] + v[i - w] + v[i + w]) / 4 - v[i]);
        }
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y0 + y) * W + x0 + x, a = cover(p);
      if (a > 0.001) data[p * 4 + c] = data[p * 4 + c] * (1 - a) + v[y * w + x] * a;
    }
  }
  // texture: the photo's own grain from a plain patch of the same material, mirrored so its tiles do not show
  let tile = null;
  if (texture) {
    const [tx, ty, tw, th] = [texture[0] + left, texture[1] + top, texture[2], texture[3]];
    const mean = [0, 0, 0];
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) for (let c = 0; c < 3; c++) mean[c] += original[((ty + y) * W + tx + x) * 4 + c] / (tw * th);
    const flip = (v, n) => { const m = v % (2 * n); return m < n ? m : 2 * n - 1 - m; };
    tile = (x, y, c) => original[((ty + flip(y, th)) * W + tx + flip(x, tw)) * 4 + c] - mean[c];
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y0 + y) * W + x0 + x, a = cover(p);
    if (a < 0.02 || (!tile && a < 0.5)) continue;
    const noise = tile ? 0 : (rand() - 0.5) * 9;
    for (let c = 0; c < 3; c++) data[p * 4 + c] = Math.max(0, Math.min(255, data[p * 4 + c] + (tile ? tile(x, y, c) * a : noise)));
  }
}

for (const patch of layout.remove) await paintOut(patch);

// ---- a wheel photographed from one side: lift it off, fill what it hid, and later put it back facing the driver ----
let wheel = null;
if (layout.wheel) {
  const path = (p) => `M${move(p).map((q) => q.join(' ')).join('L')}Z`;
  const d = [layout.wheel.outline, ...layout.wheel.openings].map(path).join('');
  const shape = async (extra, feather) => {
    let img = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/><path d="${d}" fill="#fff" fill-rule="evenodd" ${extra}/></svg>`), { limitInputPixels: false });
    if (feather) img = img.blur(feather);
    const raw = await img.extractChannel(0).raw().toBuffer();
    return (i) => raw[i] / 255;
  };
  const alpha = await shape('', 1.3);
  wheel = Buffer.from(data);
  for (let p = 0; p < W * H; p++) wheel[p * 4 + 3] = Math.round(255 * alpha(p));
  // what the wheel hid must not be filled with colours from outside the windscreen, which is cut away later
  if (layout.wheel.darkGlass) {
    const outside = await coverage([move(layout.windscreen)], 0, 14);
    for (let p = 0; p < W * H; p++) if (outside(p) > 0.5) for (let c = 0; c < 3; c++) data[p * 4 + c] = layout.wheel.darkGlass;
  }
  const hidden = await shape('stroke="#fff" stroke-width="16" stroke-linejoin="round"', 0);
  fill(hidden, move(layout.wheel.outline));
  // trim that carries straight on behind the wheel is continued from where it can be seen
  for (const { poly, from } of layout.wheel.bridge ?? []) {
    const m = await coverage([move(poly)], 2);
    const seen = Buffer.from(data);
    for (let p = 0; p < W * H; p++) {
      const a = hidden(p) > 0.5 ? m(p) : 0;
      if (a <= 0.003) continue;
      const q = p + from[1] * W + from[0];
      for (let c = 0; c < 3; c++) data[p * 4 + c] = seen[p * 4 + c] * (1 - a) + wheel[q * 4 + c] * a;
    }
  }
  // and what was hidden low down would be in shadow
  for (const { poly, factor } of layout.wheel.shade ?? []) {
    const m = await coverage([move(poly)], 30);
    for (let p = 0; p < W * H; p++) if (hidden(p) > 0.5) for (let c = 0; c < 3; c++) data[p * 4 + c] *= 1 - m(p) * (1 - factor);
  }
}

for (const { poly, factor, feather } of layout.dim) {
  const m = await coverage([move(poly)], feather);
  for (let p = 0; p < W * H; p++) {
    const a = m(p);
    if (a > 0.003) for (let c = 0; c < 3; c++) data[p * 4 + c] *= 1 - a * (1 - factor);
  }
}

// rear-view mirror: swap the showroom reflection for a dim evening gradient, keeping a little of its rim
const mirrorShape = layout.mirror ? move(layout.mirror) : null;
const mirror = mirrorShape ? await coverage([mirrorShape], 2) : null;
if (mirrorShape) {
  const xs = mirrorShape.map((p) => p[0]), ys = mirrorShape.map((p) => p[1]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const glassShape = mirrorShape.map(([x, y]) => [mx + (x - mx) * 0.93, my + (y - my) * 0.86]);
  const m = await coverage([glassShape], 3);
  const y0 = Math.min(...ys), y1 = Math.max(...ys), x0 = Math.min(...xs);
  for (let p = 0; p < W * H; p++) {
    const a = m(p);
    if (a <= 0.003) continue;
    const x = p % W, y = (p / W) | 0, t = (y - y0) / (y1 - y0);
    const sheen = Math.max(0, 1 - Math.abs((x - x0) - (y - y0) * 1.4 - 190) / 130) * 9;
    const colour = [34 - 22 * t + sheen, 40 - 27 * t + sheen, 58 - 40 * t + sheen];
    for (let c = 0; c < 3; c++) data[p * 4 + c] = data[p * 4 + c] * (1 - a) + (colour[c] + (rand() - 0.5) * 4) * a;
  }
}

// see-through areas: the windscreen (not the mirror), and the screens, which keep a little glass reflection
const glass = await coverage([move(layout.windscreen)], 1.4);
const screenPolys = Object.values(layout.screens).flatMap((s) => (typeof s[0][0] === 'number' ? [s] : s)).map(move);
const panels = await coverage(screenPolys, 1.4);
// parts in front of a screen, such as the wheel's hub over a dial, stay in the picture
const kept = layout.keep ? (await Promise.all(layout.keep.map((p) => coverage([move(p)], 1.4)))) : [];
const inFront = (p) => kept.reduce((m, k) => Math.max(m, k(p)), 0);
for (let p = 0; p < W * H; p++) {
  const g = glass(p) * (1 - (mirror ? mirror(p) : 0)), s = panels(p) * (1 - inFront(p));
  data[p * 4 + 3] = Math.round(255 * (1 - g) * (1 - s * (layout.cleared ?? 0.9))); // 1 where a lit screen would ghost through
}

if (wheel) {
  const geo = straighten(layout);
  const dense = (poly, step = 12) => poly.flatMap((a, i) => {
    const b = poly[(i + 1) % poly.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const landing = dense(layout.wheel.outline).map(geo.onWheel);
  const lx = landing.map((p) => p[0]), ly = landing.map((p) => p[1]);
  const area = await coverage([landing], 0, 5);
  for (let y = Math.max(0, Math.floor(Math.min(...ly)) - 6); y < Math.min(H, Math.ceil(Math.max(...ly)) + 6); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(...lx)) - 6); x < Math.min(W, Math.ceil(Math.max(...lx)) + 6); x++) {
      const p = y * W + x;
      if (area(p) <= 0.5) continue;
      const [px, py] = geo.unwheel([x, y]);
      const u = px + left, v = py + top, i = u | 0, j = v | 0;
      if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) continue;
      const a = u - i, b = v - j, k = (j * W + i) * 4;
      const mix = (c) => (wheel[k + c] * (1 - a) + wheel[k + 4 + c] * a) * (1 - b) + (wheel[k + W * 4 + c] * (1 - a) + wheel[k + W * 4 + 4 + c] * a) * b;
      const over = mix(3) / 255;
      if (over <= 0) continue;
      for (let c = 0; c < 3; c++) data[p * 4 + c] = data[p * 4 + c] * (1 - over) + mix(c) * over;
      data[p * 4 + 3] = 255 * over + data[p * 4 + 3] * (1 - over);
    }
  }
}

fs.mkdirSync('public/cockpit', { recursive: true });
const raw = { raw: { width: W, height: H, channels: 4 } };
for (const [name, width] of [['full', Math.min(W, 4000)], ['2800', Math.min(W, 2600)]]) {
  const file = `public/cockpit/${car}-${name}.webp`;
  await sharp(data, { ...raw, limitInputPixels: false }).resize({ width }).webp({ quality: 84, alphaQuality: 92, effort: 5 }).toFile(file);
  console.log(file, (fs.statSync(file).size / 1024).toFixed(0), 'KB');
}

if (preview) {
  const cut = await sharp(data, raw).png().toBuffer();
  const flat = await sharp({ create: { width: W, height: H, channels: 3, background: '#ff00ff' }, limitInputPixels: false }).composite([{ input: cut, limitInputPixels: false }]).png().toBuffer();
  let marks = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`;
  for (const [name, c] of Object.entries(layout.controls)) {
    if (c.circle) marks += `<circle cx="${c.circle[0] + left}" cy="${c.circle[1] + top}" r="${c.circle[2]}" fill="none" stroke="#00ff66" stroke-width="7"/>`;
    else marks += `<rect x="${c.rect[0] + left}" y="${c.rect[1] + top}" width="${c.rect[2]}" height="${c.rect[3]}" fill="none" stroke="#00ff66" stroke-width="7"/>`;
    const [x, y] = c.circle ?? c.rect;
    marks += `<text x="${x + left}" y="${y + top - 10}" font-size="34" fill="#00ff66" font-family="Menlo">${name}</text>`;
  }
  marks += '</svg>';
  const marked = await sharp(flat).composite([{ input: Buffer.from(marks) }]).png().toBuffer();
  await sharp(marked).resize({ width: 2000 }).jpeg({ quality: 88 }).toFile(preview);
}

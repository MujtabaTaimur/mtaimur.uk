// Renders the real worklet offline, driven by the real physics, then looks for clicks, clipping and
// silence, and draws spectrograms. Writes to $OUT (default ./audio-check).   node scripts/check-audio.mjs [car id]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { CARS } from '../src/cars/index.ts';
import { Powertrain } from '../src/sim/powertrain.ts';
import { soundState } from '../src/audio/audio.ts';

const SR = 48000;
let Processor;
globalThis.sampleRate = SR;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = {}; } };
globalThis.registerProcessor = (_n, c) => { Processor = c; };
await import('../public/engine-worklet.js');

const OUT = process.env.OUT || 'audio-check';
fs.mkdirSync(OUT, { recursive: true });
const sportiest = (car) => car.modes[car.modes.length - 1].id;

function render(car, name, seconds, script, { cabin = false, mode = sportiest(car), warm = true } = {}) {
  const p = new Powertrain(car);
  p.mode = mode;
  const node = new Processor();
  if (warm) { p.start(); for (let i = 0; i < 240 * 45; i++) p.step(1 / 240, { throttle: 0, brake: 0 }); }
  const total = Math.floor(seconds * SR / 128);
  const L = new Float32Array(total * 128), R = new Float32Array(total * 128);
  const trace = [];
  let simT = 0, lastMsg = -1;
  const t0 = performance.now();
  for (let b = 0; b < total; b++) {
    const time = b * 128 / SR;
    const input = script(time, p) || { throttle: 0, brake: 0 };
    while (simT < time) { p.step(1 / 240, input); simT += 1 / 240; }
    if (time - lastMsg >= 1 / 60) {
      lastMsg = time;
      node.port.onmessage({ data: soundState(p, cabin) });
      trace.push([time, car.kind === 'electric' ? p.motorRpm : p.engineOn ? p.rpm : 0]);
    }
    const out = [[new Float32Array(128), new Float32Array(128)]];
    node.process([], out);
    L.set(out[0][0], b * 128); R.set(out[0][1], b * 128);
  }
  const cost = (performance.now() - t0) / (seconds * 1000);
  let peak = 0, jump = 0, sum = 0, bad = 0;
  for (let i = 0; i < L.length; i++) {
    const v = L[i];
    if (!Number.isFinite(v)) bad++;
    peak = Math.max(peak, Math.abs(v)); sum += v * v;
    if (i) jump = Math.max(jump, Math.abs(v - L[i - 1]));
  }
  // level in each quarter second, to see that nothing drops out
  const levels = [];
  for (let at = 0; at + SR / 4 <= L.length; at += SR / 4) { let s2 = 0; for (let i = at; i < at + SR / 4; i++) s2 += L[i] * L[i]; levels.push(Math.sqrt(s2 / (SR / 4))); }
  console.log(`${(car.id + ' ' + name).padEnd(18)} peak ${peak.toFixed(2)}  rms ${Math.sqrt(sum / L.length).toFixed(3)}  max step ${jump.toFixed(2)}  bad ${bad}  pops ${node.popsFired}  cpu ${(cost * 100).toFixed(1)}%  quietest/loudest 0.25 s ${Math.min(...levels).toFixed(3)}/${Math.max(...levels).toFixed(3)}`);
  wav(`${OUT}/${car.id}-${name}.wav`, L, R);
  return { L, trace, node, p };
}

function wav(file, L, R) {
  const n = L.length, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, L[i] * 32767)) | 0, 44 + i * 4);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, R[i] * 32767)) | 0, 46 + i * 4);
  }
  fs.writeFileSync(file, buf);
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k), a = i + k, b = a + len / 2;
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(file, w, h, rgb) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(body)); return Buffer.concat([len, body, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

// spectrogram; the cyan dots are the expected pitch: firing rate, or for the electric car the motor's pole frequency
function spectrogram(file, car, L, trace) {
  const cylinders = { v8: 8, v6: 6, v10: 10, v10s: 10, v10t: 10, w12: 12, v12d: 12 }[car.sound];
  const perHz = cylinders ? 120 / cylinders : 15; // rpm per Hz of the line
  const fmax = car.sound === 'v10' || car.sound === 'v10s' ? 2000 : car.sound === 'ev' ? 2400 : 1200;
  const N = 8192, W = 1000, H = 420, img = Buffer.alloc(W * H * 3);
  for (let x = 0; x < W; x++) {
    const start = Math.floor((x / W) * (L.length - N));
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = L[start + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im);
    for (let y = 0; y < H; y++) {
      const bin = Math.round(((H - 1 - y) / H) * fmax / (SR / N));
      const db = 20 * Math.log10(Math.hypot(re[bin], im[bin]) / (N / 4) + 1e-9);
      const v = Math.max(0, Math.min(1, (db + 75) / 60));
      img[(y * W + x) * 3] = 255 * Math.min(1, v * 1.6); img[(y * W + x) * 3 + 1] = 255 * v * v; img[(y * W + x) * 3 + 2] = 80 * v;
    }
    const time = (start + N / 2) / SR;
    const rpm = trace.reduce((a, t) => (t[0] <= time ? t[1] : a), 0);
    const y = Math.round(H - 1 - (rpm / perHz / fmax) * H);
    if (x % 6 === 0 && y > 0 && y < H) img.set([0, 255, 255], (y * W + x) * 3);
  }
  png(file, W, H, img);
}

for (const car of CARS) {
  if (process.argv[2] && process.argv[2] !== car.id) continue;
  const ev = car.kind === 'electric';
  // petrol and hybrid: idle, slow rise in neutral to the limiter, hold, lift off.  electric: a full run and a lift.
  const sweep = ev
    ? render(car, 'sweep', 20, (t, p) => { if (p.selector === 'N' && t > 0.2) p.select('D'); return { throttle: t < 1 || t > 15 ? 0 : t < 8 ? 0.4 : 1, brake: t > 18 ? 0.6 : 0 }; })
    : render(car, 'sweep', 20, (t, p) => {
      if (t < 2) return { throttle: 0, brake: 0 };
      if (t < 14) { p.rpm = car.idleRpm + (car.limiterRpm - car.idleRpm) * (t - 2) / 12; return { throttle: 0.55, brake: 0 }; }
      if (t < 16) return { throttle: 1, brake: 0 };
      return { throttle: 0, brake: 0 };
    });
  spectrogram(`${OUT}/${car.id}-sweep.png`, car, sweep.L, sweep.trace);
  const start = render(car, 'startstop', 12, (t, p) => { if (t > 0.5 && p.state === 'off' && t < 1) p.start(); if (t > 8) p.stop(); return { throttle: 0, brake: 0 }; }, { warm: false });
  spectrogram(`${OUT}/${car.id}-startstop.png`, car, start.L, start.trace);
  const drive = render(car, 'drive', 22, (t, p) => {
    if (p.selector === 'N' && t > 0.5) p.select('D');
    if (t < 1.5) return { throttle: 0, brake: 0 };
    if (t < 2.8) return { throttle: 1, brake: 1 };
    if (t < 13) return { throttle: 1, brake: 0 };
    if (t < 16) return { throttle: 0, brake: 0 };
    return { throttle: 0, brake: 0.5 };
  });
  spectrogram(`${OUT}/${car.id}-drive.png`, car, drive.L, drive.trace);
  // part throttle: revved in neutral, or driven for the electric car
  const part = (t, p) => { if (ev && p.selector === 'N') p.select('D'); return { throttle: t > 2 ? 0.6 : 0, brake: 0 }; };
  render(car, 'comfort', 6, part, { mode: car.modes.find((m) => m.id === 'comfort')?.id ?? car.startMode });
  render(car, 'cabin', 6, part, { cabin: true });
  if (car.kind === 'hybrid') {
    // electric pull-away, then the engine joins when floored
    const h = render(car, 'ev-to-petrol', 14, (t, p) => { if (p.selector === 'N' && t > 0.5) p.select('D'); return { throttle: t < 1.5 ? 0 : t < 8 ? 0.4 : 1, brake: 0 }; }, { mode: 'auto' });
    spectrogram(`${OUT}/${car.id}-ev-to-petrol.png`, car, h.L, h.trace);
    console.log(`   engine started ${h.p.events.engine} time(s)`);
  }
}

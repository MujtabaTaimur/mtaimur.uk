// Original synthesis for every car. No recordings are used.
// 'v8', 'v6', 'v10', 'v10s', 'v10t', 'w12' and 'v12d' (a diesel) are engines built from crank angle; 'ev' is the electric car's motors, which
// make no engine sound at all. The hybrid is the V6 with its motor beside it.
// A car's `voice` (see src/cars) sets how loud, deep and bright its exhaust is and how its turbos sound.
// Nothing loops: every sample is computed from crank angle, motor speed, load, boost and road speed.

const TAU = Math.PI * 2;

// Cylinders 1..n/2 are one bank, the rest the other; `order` is the firing order.
const LAYOUTS = {
  // cross-plane V8: fires evenly, but unevenly within each bank, which gives the burble
  v8: {
    order: [1, 5, 4, 8, 6, 3, 7, 2], dur: 0.17, bright: 1, intake: 1,
    gain: [1.0, 0.9, 1.07, 0.94, 1.03, 0.88, 1.05, 0.95],
    skew: [0, 0.004, -0.003, 0.002, -0.004, 0.003, 0.001, -0.002],
    body: [[58, 105, 190, 430], [62, 112, 205, 455]], q: [2.2, 2.4, 2, 1.6], mix: [1.1, 0.95, 0.7, 0.55],
    tones: [0.045, 0.045, 0.035, 0], // at the firing rate, half, double and triple it
  },
  // 90-degree V6 with split crank pins: the banks alternate every 120 degrees, a harder, higher bark
  v6: {
    order: [1, 4, 3, 6, 2, 5], dur: 0.2, bright: 1.15, intake: 0.9,
    gain: [1, 0.95, 1.04, 0.97, 1.02, 0.94],
    skew: [0, 0.003, -0.002, 0.002, -0.003, 0.001],
    body: [[86, 172, 345, 720], [93, 186, 372, 770]], q: [2, 2.2, 2.2, 1.8], mix: [0.85, 1.05, 0.9, 0.65],
    tones: [0.045, 0.03, 0.035, 0.012],
  },
  // V10 firing every 72 degrees; each bank alone repeats at half that rate, and the mix of the two howls
  v10: {
    order: [1, 6, 5, 10, 2, 7, 3, 8, 4, 9], dur: 0.12, bright: 1.45, intake: 2.4,
    gain: [1, 0.93, 1.06, 0.96, 1.04, 0.92, 1.05, 0.97, 1.02, 0.94],
    skew: [0, 0.002, -0.002, 0.001, -0.002, 0.002, 0.001, -0.001, 0.002, -0.002],
    body: [[120, 265, 575, 1260], [129, 284, 612, 1345]], q: [2, 2.4, 2.8, 2.6], mix: [0.7, 0.9, 1.05, 0.95],
    tones: [0.05, 0.035, 0.05, 0.024],
  },
  // the S8's V10: the same firing order as the R8's, behind a long saloon exhaust, so deeper and smoother
  v10s: {
    order: [1, 6, 5, 10, 2, 7, 3, 8, 4, 9], dur: 0.15, bright: 1.1, intake: 1.2, howl: 0.45,
    gain: [1, 0.94, 1.05, 0.96, 1.03, 0.93, 1.04, 0.97, 1.02, 0.95],
    skew: [0, 0.003, -0.002, 0.002, -0.003, 0.002, 0.001, -0.002, 0.002, -0.001],
    body: [[84, 170, 355, 760], [90, 182, 380, 812]], q: [2.1, 2.3, 2.2, 1.9], mix: [1.0, 1.0, 0.8, 0.55],
    tones: [0.045, 0.045, 0.035, 0.012],
  },
  // the RS 6's twin-turbo V10: the turbines take the edge off, leaving a deep, gruff, uneven-sounding roar
  v10t: {
    order: [1, 6, 5, 10, 2, 7, 3, 8, 4, 9], dur: 0.165, bright: 0.98, intake: 1,
    gain: [1.04, 0.9, 1.08, 0.94, 1.02, 0.89, 1.06, 0.95, 1.01, 0.92],
    skew: [0, 0.004, -0.003, 0.003, -0.004, 0.003, 0.001, -0.002, 0.002, -0.003],
    body: [[70, 138, 290, 610], [75, 149, 312, 655]], q: [2.2, 2.4, 2.1, 1.7], mix: [1.15, 1.0, 0.75, 0.5],
    tones: [0.045, 0.055, 0.03, 0.008],
  },
  // 6.0 W12: two narrow-angle V6s on one crank, firing every 60 degrees and bank to bank. Silky and full.
  w12: {
    order: [1, 12, 5, 8, 3, 10, 6, 7, 2, 11, 4, 9], dur: 0.14, bright: 1.0, intake: 1.1, howl: 0.25,
    gain: [1, 0.98, 1.03, 0.97, 1.01, 0.99, 1.02, 0.96, 1.0, 0.98, 1.03, 0.97],
    skew: [0, 0.0022, -0.0012, 0.001, -0.0022, 0.0016, 0.0006, -0.0018, 0.0014, -0.0008, 0.002, -0.0014],
    body: [[74, 150, 310, 650], [78, 158, 328, 692]], q: [1.9, 2.1, 2, 1.6], mix: [1.0, 0.95, 0.75, 0.45],
    tones: [0.055, 0.045, 0.028, 0.004],
  },
  // V12 turbodiesel, 60 degrees, firing evenly: a low, dense growl with the knock of compression ignition
  v12d: {
    order: [1, 7, 5, 11, 3, 9, 6, 12, 2, 8, 4, 10], dur: 0.125, bright: 0.85, intake: 0.8, diesel: true,
    gain: [1, 0.95, 1.04, 0.96, 1.02, 0.94, 1.03, 0.97, 1.01, 0.95, 1.02, 0.96],
    skew: [0, 0.0015, -0.001, 0.0012, -0.0016, 0.001, 0.0005, -0.0012, 0.001, -0.0006, 0.0014, -0.001],
    body: [[58, 120, 240, 500], [62, 128, 256, 532]], q: [2.2, 2.3, 1.9, 1.5], mix: [1.2, 1.0, 0.7, 0.4],
    tones: [0.06, 0.055, 0.02, 0],
  },
};

// how each drive mode sounds; `drive` is the level of the electric car's own driving tone
const MODES = {
  efficiency: { gain: 0.45, bright: 0.52, pops: 0, drive: 0.18 },
  comfort: { gain: 0.55, bright: 0.6, pops: 0, drive: 0.32 },
  auto: { gain: 0.78, bright: 0.9, pops: 0.35, drive: 0.55 },
  dynamic: { gain: 1.0, bright: 1.3, pops: 1, drive: 0.9 },
  rs1: { gain: 1.0, bright: 1.35, pops: 1, drive: 1.0 },
  rs2: { gain: 1.08, bright: 1.45, pops: 1.25, drive: 1.15 },
};

const STANDARD = { loud: 1, depth: 1, bright: 1, pops: 1, whistle: 1, whistlePitch: 1, release: 1 };

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const coef = (tau) => 1 - Math.exp(-1 / (tau * sampleRate));
const wrap = (v) => v - Math.floor(v);
const sin = (turns) => Math.sin(turns * TAU);

// Topology-preserving state variable filter: stable while its cutoff moves.
class SVF {
  constructor(freq = 1000, q = 0.707) { this.a = 0; this.b = 0; this.set(freq, q); }
  set(freq, q = this.q) {
    this.q = q;
    const g = Math.tan(Math.PI * clamp(freq, 10, sampleRate * 0.45) / sampleRate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  run(x) {
    const v3 = x - this.b;
    const v1 = this.a1 * this.a + this.a2 * v3;
    const v2 = this.b + this.a2 * this.a + this.a3 * v3;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    this.low = v2;
    this.band = v1 * this.k; // unity gain at the centre frequency
    this.high = x - this.k * v1 - v2;
    return v2;
  }
  bp(x) { this.run(x); return this.band; }
  hp(x) { this.run(x); return this.high; }
}

// Exhaust pipe: a delay line with a damped, inverting reflection from the open end.
class Pipe {
  constructor(seconds, feedback) {
    this.buf = new Float32Array(Math.max(2, Math.round(seconds * sampleRate)));
    this.i = 0; this.fb = feedback; this.damp = 0;
  }
  run(x) {
    const d = this.buf[this.i];
    this.damp += 0.35 * (d - this.damp);
    const y = x + this.fb * this.damp;
    this.buf[this.i] = y;
    this.i = (this.i + 1) % this.buf.length;
    return y;
  }
}

class CarSound extends AudioWorkletProcessor {
  constructor() {
    super();
    this.t = { layout: 'v8', kind: 'petrol', rpm: 0, pedal: 0, load: 0, boost: 0, speed: 0, limiter: false, shiftCut: false, state: 'off', mode: 'auto', cabin: true, warmth: 0, events: null, engineOn: false, motorRpm: 0, motorKw: 0, redline: 7300 };
    this.rpm = 0; this.load = 0; this.boost = 0; this.speed = 0;
    this.motorRpm = 0; this.motorKw = 0; this.fire = 0;
    this.cabin = 1; this.modeGain = MODES.auto.gain; this.bright = MODES.auto.bright; this.driveLevel = 0; this.run = 0;
    this.phase = 0;
    this.pipes = [new Pipe(0.0061, -0.46), new Pipe(0.0074, -0.43)];
    this.collector = [new Pipe(0.0128, -0.22), new Pipe(0.0139, -0.2)];
    this.tone = [new SVF(1500), new SVF(1500)];
    this.dc = [new SVF(28), new SVF(28)];
    this.turb = new SVF(1800, 0.8);
    this.intake = new SVF(500, 1.3);
    this.howl = new SVF(900, 5);
    this.mech = new SVF(3200, 0.9);
    this.whistle = new SVF(3000, 14);
    this.blowoff = new SVF(2400, 2.2);
    this.popTone = new SVF(900, 0.8);
    this.knock = new SVF(1900, 1.3);
    this.knockEnv = 0; this.knockHit = 0;
    this.knockDecay = Math.exp(-1 / (0.0016 * sampleRate));
    this.road = new SVF(220, 0.6);
    this.road2 = new SVF(90, 0.7);
    this.wind = new SVF(800, 0.5);
    this.air = new SVF(2200, 3);
    this.thud = new SVF(130, 1.2);
    this.cab = [new SVF(1300, 0.75), new SVF(1300, 0.75)];
    this.cabMotor = new SVF(3400, 0.7);
    this.boom = [new SVF(85, 1.4), new SVF(85, 1.4)];
    this.whistlePhase = 0; this.starterPhase = 0;
    this.m1 = 0; this.m2 = 0; this.mg = 0; this.ms = 0; this.d1 = 0; this.d2 = 0; this.d3 = 0; this.d4 = 0; this.lfo = 0; this.inv = 0; this.regenMix = 0;
    this.chime = 10; this.chimeUp = true; this.chimePhase = 0; this.thudEnv = 0;
    this.boEnv = 0; this.boTime = 0;
    this.popWindow = 0; this.popEnv = 0; this.popDecay = 0; this.popsFired = 0;
    this.bangDelay = -1;
    this.sinceCut = 10; this.flare = 0; this.stateName = 'off';
    this.pedalSlow = 0;
    this.seed = 22222;
    this.tick = 0;
    this.left = 0; this.right = 0;
    this.setLayout('v8');
    this.port.onmessage = (e) => this.receive(e.data);
  }

  setLayout(name) {
    const layout = LAYOUTS[name] || LAYOUTS.v8;
    this.layoutName = name;
    this.layout = layout;
    const n = layout.order.length;
    this.n = n;
    this.bankOf = layout.order.map((c) => (c <= n / 2 ? 0 : 1));
    this.amp = new Float32Array(n).fill(1);
    this.last = new Float32Array(n);
    this.body = layout.body[0].map((f, i) => new SVF(f, layout.q[i]));
    this.bodyR = layout.body[1].map((f, i) => new SVF(f, layout.q[i]));
  }

  noise() { // xorshift, uniform -1..1
    let x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x;
    return x / 2147483648;
  }

  receive(next) {
    const prev = this.t;
    if (next.layout !== this.layoutName) {
      this.setLayout(next.layout);
      // a different car: forget the last one's speed and state
      this.rpm = next.rpm; this.load = 0; this.boost = 0; this.speed = next.speed; this.motorRpm = next.motorRpm; this.motorKw = 0; this.fire = 0;
      this.popWindow = 0; this.boEnv = 0; this.bangDelay = -1; this.flare = 0; this.chime = 10; this.stateName = 'off';
    } else if (next.events && prev.events) {
      const changed = (k) => next.events[k] !== prev.events[k];
      if (changed('release') && next.layout !== 'v10') { this.boEnv = clamp(next.boost + 0.45, 0, 1); this.boTime = 0; }
      if (changed('upshift') && next.layout !== 'ev' && next.load + prev.load > 0.5) this.bangDelay = Math.round(0.09 * sampleRate);
      if (next.layout === 'ev' && (changed('upshift') || changed('downshift'))) this.thudEnv = 1;
      if (changed('engine')) this.flare = 0.8; // the hybrid's engine catching on the move
      if (next.kind !== 'petrol' && (changed('start') || changed('stop'))) { this.chime = 0; this.chimeUp = changed('start'); }
    }
    if (next.state !== this.stateName) {
      if (next.state === 'running' && this.stateName === 'cranking' && next.engineOn) this.flare = 1;
      this.stateName = next.state;
    }
    this.t = next;
  }

  firePop(size) {
    this.popEnv = size * (0.5 + Math.abs(this.noise()) * 0.8);
    this.popDecay = Math.exp(-1 / ((0.004 + Math.abs(this.noise()) * 0.012) * sampleRate));
    this.popsFired++;
  }

  /** One sample of the petrol engine into this.left / this.right. */
  engineSample(t, voice, popping, white) {
    const layout = this.layout, n = this.n;
    const rpm = this.rpm, load = clamp(this.load, 0, 1), r = clamp(rpm / (t.redline * 0.96), 0, 1);
    const running = t.state === 'running', cranking = t.state === 'cranking';
    const cut = t.limiter || t.shiftCut;
    const turbo = voice.whistle > 0;

    // --- firing events ---
    this.phase = wrap(this.phase + rpm / 120 / sampleRate); // one cycle = two crank revolutions
    const dur = layout.dur * (1 + 0.28 * load);
    const variation = 0.34 - 0.26 * r + (1 - t.warmth) * 0.12;
    let bankA = 0, bankB = 0, all = 0;
    for (let c = 0; c < n; c++) {
      const local = wrap(this.phase - c / n - layout.skew[c]);
      if (local < this.last[c] - 0.5) {
        // new combustion for this cylinder: its strength differs a little every cycle
        let a = layout.gain[c] * (1 + this.noise() * variation);
        if (cut) a *= 0.08;
        else if (!running) a *= 0.28; // compression only while cranking or stopping
        this.amp[c] = a;
        // a diesel's fuel ignites all at once: a short, sharp knock with every firing
        if (layout.diesel && running && !cut) this.knockHit = Math.min(1.6, this.knockHit + a * (0.55 + Math.abs(this.noise()) * 0.5));
      }
      this.last[c] = local;
      if (local < dur) {
        const x = local / dur;
        const rise = x < 0.12 ? x / 0.12 : 1;
        const fall = (1 - x) * (1 - x);
        const p = this.amp[c] * rise * (fall * 1.5 - 0.22 * Math.sin(Math.PI * x));
        if (this.bankOf[c] === 0) bankA += p; else bankB += p;
        all += p > 0 ? p : 0;
      }
    }
    const gas = this.turb.run(white);

    // --- crackle and bangs, fed into the exhaust pipes so they ring like the car ---
    if (this.popWindow > 0) {
      this.popWindow -= 1 / sampleRate;
      if (t.pedal < 0.1 && rpm > 1800 && Math.abs(this.noise()) < (17 * this.popWindow * popping) / sampleRate) this.firePop(1.3 * Math.min(popping, 1.9));
      if (t.pedal > 0.25) this.popWindow = 0;
    }
    if (this.bangDelay >= 0 && this.bangDelay-- === 0 && popping > 0) this.firePop(1.8 * Math.min(popping, 1.7));
    let pop = 0;
    if (this.popEnv > 0.0005) {
      pop = this.popTone.run(this.noise()) * this.popEnv * 3;
      this.popEnv *= this.popDecay;
    }

    const flow = 0.22 + 0.55 * load;
    const exA = this.collector[0].run(this.pipes[0].run(bankA * (1 + gas * flow) + pop));
    const exB = this.collector[1].run(this.pipes[1].run(bankB * (1 + gas * flow) + pop * 0.8));

    // --- on-throttle and off-throttle layers ---
    const level = running ? (0.42 + 0.58 * Math.pow(r, 0.8)) : cranking ? 0.5 : 0.4;
    const flare = this.flare;
    if (this.flare > 0.0001) this.flare *= Math.exp(-1 / (0.7 * sampleRate));
    const mix = layout.mix;
    let outA = 0, outB = 0;
    for (let side = 0; side < 2; side++) {
      const raw = side === 0 ? exA : exB;
      const bank = side === 0 ? this.body : this.bodyR;
      const resonant = bank[0].bp(raw) * mix[0] + bank[1].bp(raw) * mix[1] + bank[2].bp(raw) * mix[2] + bank[3].bp(raw) * mix[3];
      const filtered = this.tone[side].run(raw);
      // on load: full, saturated and bright
      const on = Math.tanh((resonant * 0.9 + filtered * 0.75) * (1.1 + 1.5 * load));
      // off load: quieter and hollow, mostly the pipe resonances
      const off = resonant * 0.75 + filtered * 0.18;
      const mixed = off * 0.55 * (1 - load) + on * (0.35 + 0.65 * load) * load + off * 0.25 * load;
      const y = this.dc[side].hp(mixed) * level * (1 + flare * 0.8);
      if (side === 0) outA = y; else outB = y;
    }

    // --- intake roar, valvetrain ---
    let intake = this.intake.bp(white) * load * (0.1 + 0.5 * r) * (0.5 + all * 0.5);
    // a naturally aspirated engine also howls through its intake as the revs climb
    if (!turbo) intake = intake * layout.intake + this.howl.bp(white) * load * r * r * 0.5 * (layout.howl ?? 1) * (0.4 + all);
    const mech = this.mech.bp(this.noise()) * (0.012 + 0.03 * r) * (0.6 + 0.4 * sin(this.phase * 2 * n));
    // firing-rate tones keep the pitch clear through the whole range
    const [fire, half, double, triple] = layout.tones;
    const order = (sin(this.phase * n) * fire + sin(this.phase * n / 2) * half * (1 - r)
      + sin(this.phase * 2 * n) * double * r * load + (triple ? sin(this.phase * 3 * n) * triple * r * r * load : 0)) * (0.35 + 0.65 * load);

    // --- turbochargers ---
    let spool = 0, release = 0;
    if (turbo) {
      const whistleHz = (1100 + this.boost * 4200 + rpm * 0.18) * voice.whistlePitch;
      this.whistlePhase = wrap(this.whistlePhase + whistleHz / sampleRate);
      const b2 = this.boost * this.boost;
      spool = (sin(this.whistlePhase) * b2 * 0.011 + this.whistle.bp(this.noise()) * b2 * 0.09) * voice.whistle;
      if (this.boEnv > 0.001) {
        this.boTime += 1 / sampleRate;
        const flutter = 0.65 + 0.35 * sin(this.boTime * 27);
        release = this.blowoff.bp(this.noise()) * this.boEnv * Math.min(1, this.boTime / 0.012) * flutter * 0.28 * voice.release;
        this.boEnv *= Math.exp(-1 / (0.14 * sampleRate));
      }
    }

    // --- starter motor ---
    let starter = 0;
    if (cranking && t.engineOn) {
      this.starterPhase = wrap(this.starterPhase + (330 + 45 * sin(this.phase * n)) / sampleRate);
      const chug = 0.65 + 0.35 * sin(this.phase * n);
      starter = (sin(this.starterPhase) * 0.5 + sin(this.starterPhase * 3) * 0.25 + white * 0.2) * 0.16 * chug;
    }

    // --- diesel knock: loudest at idle and when cold, buried as the revs and load rise ---
    let knock = 0;
    if (layout.diesel) {
      // a quarter-millisecond rise, so each knock is sharp but not a click
      this.knockEnv += 0.08 * (this.knockHit - this.knockEnv);
      this.knockHit *= this.knockDecay;
      knock = this.knock.bp(this.noise()) * this.knockEnv * 0.2 * (1 - 0.65 * r) * (1 - 0.35 * load) * (1 + 0.7 * (1 - t.warmth));
    }

    // --- mix ---
    const fade = t.state === 'stopping' ? clamp(rpm / 700, 0, 1) : 1;
    const gate = this.run * fade * this.fire;
    const gain = this.modeGain * gate * 1.15 * voice.loud;
    const extra = (mech + spool + release + knock * voice.loud) * gate;
    this.left = (outA * 0.8 + outB * 0.35 + intake * 0.55 + order * level) * gain + extra + starter;
    this.right = (outB * 0.8 + outA * 0.35 + intake * 0.55 + order * level) * gain + extra + starter;
  }

  /**
   * Electric motors: tones tied to motor speed (pole pairs, slots, gear teeth), louder with power, with a
   * different edge when recuperating. `scale` is how prominent they are.
   */
  motorSample(white, scale, full) {
    const turn = this.motorRpm / 60 / sampleRate;
    this.m1 = wrap(this.m1 + turn * 4);
    this.m2 = wrap(this.m2 + turn * 3.93);
    this.mg = wrap(this.mg + turn * 21);
    this.ms = wrap(this.ms + turn * 24);
    this.regenMix += 0.001 * ((this.motorKw < -3 ? 1 : 0) - this.regenMix);
    const effort = clamp(Math.abs(this.motorKw) / full, 0, 1);
    const amp = clamp(this.motorRpm / 700, 0, 1) * (0.16 + 0.84 * Math.sqrt(effort));
    const whine = sin(this.m1) * 0.09 + sin(this.m2) * 0.06 + sin(this.m1 * 2) * 0.05 * (1 - this.regenMix * 0.6)
      + sin(this.m1 * 3) * 0.035 * this.regenMix + sin(this.mg) * 0.03 + sin(this.ms) * 0.012;
    return (whine + this.air.bp(white) * 0.05) * amp * scale;
  }

  /** The electric car: motors plus a driving tone of our own that rises with road speed. */
  electricSample(white) {
    const speed = this.speed, load = clamp(this.load, 0, 1);
    const base = 58 + speed * 2.3;
    this.d1 = wrap(this.d1 + base / sampleRate);
    this.d2 = wrap(this.d2 + (base * 1.498) / sampleRate);
    this.d3 = wrap(this.d3 + (base * 2.006) / sampleRate);
    this.d4 = wrap(this.d4 + (base * 3.011) / sampleRate);
    this.lfo = wrap(this.lfo + (1.7 + speed * 0.04) / sampleRate);
    const level = this.driveLevel * clamp(speed / 4 + load * 0.7, 0, 1) * (0.4 + 0.6 * load);
    const drive = (sin(this.d1) * 0.12 + sin(this.d2) * 0.065 + sin(this.d3) * 0.07 * (0.4 + 0.6 * load) + sin(this.d4) * 0.04 * load)
      * (1 + 0.1 * sin(this.lfo)) * level;
    this.inv = wrap(this.inv + 9300 / sampleRate);
    const inverter = sin(this.inv) * 0.003 * load;
    const motors = this.motorSample(white, 1.15, 320);
    const on = this.run;
    this.left = (drive + motors + inverter) * on;
    this.right = (drive * 0.96 + motors + inverter) * on;
  }

  /** A short two-note chime for the cars that become ready without starting an engine, and a soft gear thud. */
  extras() {
    let v = 0;
    if (this.chime < 1.2) {
      const [a, b] = this.chimeUp ? [392, 587] : [587, 392];
      const second = this.chime > 0.16;
      this.chimePhase = wrap(this.chimePhase + (second ? b : a) / sampleRate);
      const age = second ? this.chime - 0.16 : this.chime;
      v = (sin(this.chimePhase) + 0.25 * sin(this.chimePhase * 2)) * Math.min(1, age / 0.008) * Math.exp(-age / 0.22) * 0.12;
      this.chime += 1 / sampleRate;
    }
    if (this.thudEnv > 0.001) {
      v += this.thud.bp(this.noise()) * this.thudEnv * 0.5;
      this.thudEnv *= Math.exp(-1 / (0.025 * sampleRate));
    }
    return v;
  }

  process(_in, outputs) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] || out[0];
    const t = this.t;
    const mode = MODES[t.mode] || MODES.auto;
    const voice = t.voice || STANDARD;
    const popping = mode.pops * voice.pops;
    const electric = this.layoutName === 'ev';
    const hybrid = t.kind === 'hybrid';
    const kRpm = coef(0.012), kLoad = coef(0.009), kSlow = coef(0.18), kBoost = coef(0.04), kMix = coef(0.15), kFire = coef(0.05);

    for (let i = 0; i < L.length; i++) {
      this.rpm += kRpm * (t.rpm - this.rpm);
      this.load += kLoad * (t.load - this.load);
      this.boost += kBoost * (t.boost - this.boost);
      this.speed += kMix * (t.speed - this.speed) * 0.2;
      this.motorRpm += kRpm * (t.motorRpm - this.motorRpm);
      this.motorKw += kBoost * (t.motorKw - this.motorKw);
      this.fire += kFire * ((t.engineOn ? 1 : 0) - this.fire);
      this.cabin += kMix * ((t.cabin ? 1 : 0) - this.cabin);
      // an open exhaust (the R8's button) is louder and brighter
      this.modeGain += kMix * (mode.gain * (t.exhaust ? 1.14 : 1) - this.modeGain);
      this.bright += kMix * (mode.bright * (t.exhaust ? 1.18 : 1) - this.bright);
      this.driveLevel += kMix * (mode.drive - this.driveLevel);
      this.run += kRpm * ((t.state === 'off' ? 0 : 1) - this.run);

      this.sinceCut = t.limiter || t.shiftCut ? 0 : this.sinceCut + 1 / sampleRate;
      // Lift-off detection for exhaust crackle (ignored around gear changes and the limiter).
      this.pedalSlow += kSlow * (t.pedal - this.pedalSlow);
      if (this.popWindow <= 0 && this.pedalSlow > 0.35 && t.pedal < 0.08 && this.rpm > t.redline * 0.39) {
        this.popWindow = 1.4;
        this.pedalSlow = 0;
      }

      // Filter coefficients move at control rate.
      if ((this.tick++ & 31) === 0) {
        const rpm = this.rpm, load = clamp(this.load, 0, 1), layout = this.layout;
        const onCut = (380 + rpm * 0.42 + load * 1500) * this.bright * voice.bright * layout.bright;
        for (let k = 0; k < 4; k++) { this.body[k].set(layout.body[0][k] * voice.depth); this.bodyR[k].set(layout.body[1][k] * voice.depth); }
        this.tone[0].set(onCut, 0.75); this.tone[1].set(onCut * 1.07, 0.75);
        this.turb.set(900 + rpm * 0.35);
        this.intake.set(260 + rpm * 0.16);
        this.howl.set(380 + rpm * 0.11);
        this.whistle.set((1100 + this.boost * 4200 + rpm * 0.18) * voice.whistlePitch);
        this.blowoff.set(3200 - Math.min(this.boTime, 0.5) * 4200);
        this.road.set(150 + this.speed * 5);
        this.wind.set(450 + this.speed * 11);
        this.air.set(300 + this.motorRpm * 0.35);
      }

      const white = this.noise();
      if (electric) this.electricSample(white);
      else this.engineSample(t, voice, popping, white);
      let left = this.left, right = this.right;

      // the hybrid's motor, heard on its own when the engine is stopped
      if (hybrid) {
        const motor = this.motorSample(white, 0.55 * (0.6 + 0.4 * this.modeGain), 90) * this.run;
        left += motor; right += motor;
      }
      const extra = this.extras();
      left += extra; right += extra;

      // --- inside the car: duller, with some low-frequency boom ---
      if (electric) {
        const m = this.cabMotor.run((left + right) / 2);
        left += (m * 0.8 - left) * this.cabin;
        right += (m * 0.8 - right) * this.cabin;
      } else {
        const cl = this.cab[0].run(left) * 0.9 + this.boom[0].bp(left) * 0.45;
        const cr = this.cab[1].run(right) * 0.9 + this.boom[1].bp(right) * 0.45;
        left += (cl * 0.88 - left) * this.cabin;
        right += (cr * 0.88 - right) * this.cabin;
      }

      // --- road and wind ---
      const v = clamp(this.speed / 85, 0, 1.2);
      this.road2.run(this.noise());
      const road = (this.road.run(this.noise()) * 0.5 + this.road2.low * 0.8) * Math.sqrt(v) * v * 0.45 * (1 - 0.25 * this.cabin);
      const wind = this.wind.bp(this.noise()) * v * v * 0.3 * (1 - 0.55 * this.cabin);

      L[i] = Math.tanh((left + road + wind) * 0.95);
      R[i] = Math.tanh((right + road + wind * 0.92) * 0.95);
    }
    return true;
  }
}

registerProcessor('car-sound', CarSound);

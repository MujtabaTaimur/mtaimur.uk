import type { Car } from '../cars/types.ts';
import type { Powertrain } from '../sim/powertrain.ts';
import { AMBIENT, cabin, isRs, modeLabel, setMode, type CabinActions } from '../three/state.ts';
import type { Cockpit } from './cockpits/index.ts';

// The cockpit displays, centre screens and head-up display, drawn on 2D canvases that sit behind the
// see-through areas of each photograph. These are our own layouts, not Audi's artwork.

type Region = { x: number; y: number; w: number; h: number; run: () => void };
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const RED = '#e0262f', DIM = '#8a93a0', WHITE = '#f1f3f6', GREEN = '#3ccf7a', BLUE = '#4d9bff';

export class Screen {
  canvas = document.createElement('canvas');
  g: CanvasRenderingContext2D;
  regions: Region[] = [];
  readonly w: number;
  readonly h: number;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.g = this.canvas.getContext('2d')!;
  }

  /** Canvas pixel coordinates; returns true if something was pressed. */
  press(x: number, y: number) {
    const hit = this.regions.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    hit?.run();
    return !!hit;
  }

  text(t: string, x: number, y: number, size: number, colour = WHITE, align: CanvasTextAlign = 'center', weight = 300) {
    const g = this.g;
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = colour;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(t, x, y);
  }

  background(top = '#0a0d14', bottom = '#04050a') {
    const grad = this.g.createLinearGradient(0, 0, 0, this.h);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    this.g.fillStyle = grad;
    this.g.fillRect(0, 0, this.w, this.h);
  }

  card(x: number, y: number, w: number, h: number, on: boolean, run?: () => void) {
    const g = this.g;
    g.beginPath();
    g.roundRect(x, y, w, h, 12);
    g.fillStyle = on ? RED : '#1a1f29';
    g.fill();
    if (run) this.regions.push({ x, y, w, h, run });
  }

  bar(x: number, y: number, w: number, h: number, v: number, colour = WHITE) {
    this.g.fillStyle = '#242a35';
    this.g.fillRect(x, y, w, h);
    this.g.fillStyle = colour;
    this.g.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h);
  }

  /** A bar that fills both ways from `zero` (0..1 along it): green for charging, `colour` for power. */
  signedBar(x: number, y: number, w: number, h: number, zero: number, v: number, colour = WHITE) {
    const g = this.g, at = x + w * zero;
    g.fillStyle = '#242a35';
    g.fillRect(x, y, w, h);
    g.fillStyle = v >= 0 ? colour : GREEN;
    const length = v >= 0 ? Math.min(1, v) * w * (1 - zero) : Math.max(-1, v) * w * zero;
    g.fillRect(Math.min(at, at + length), y, Math.abs(length), h);
    g.fillStyle = '#6b7280';
    g.fillRect(at - 1, y - 3, 2, h + 6);
  }

  dot(x: number, y: number, r: number, colour: string) {
    this.g.beginPath();
    this.g.arc(x, y, r, 0, 7);
    this.g.fillStyle = colour;
    this.g.fill();
  }

  /** An arc-shaped rev counter. Angles are canvas angles in radians. */
  revArc(car: Car, cx: number, cy: number, r: number, from: number, to: number, rpm: number, colour: string, width: number, numberOffset: number, size = 30) {
    const g = this.g, max = car.dialMaxRpm;
    const at = (v: number) => from + (Math.min(v, max) / max) * (to - from);
    g.lineWidth = width;
    g.strokeStyle = '#1e2430';
    g.beginPath(); g.arc(cx, cy, r, from, to); g.stroke();
    g.strokeStyle = '#6b1a20';
    g.beginPath(); g.arc(cx, cy, r, at(car.redlineRpm), to); g.stroke();
    g.strokeStyle = colour;
    g.beginPath(); g.arc(cx, cy, r, from, Math.max(from + 0.001, at(rpm))); g.stroke();
    for (let i = 0; i <= max / 1000; i++) {
      const a = at(i * 1000), c = Math.cos(a), s = Math.sin(a);
      g.lineWidth = 3;
      g.strokeStyle = '#05070c';
      g.beginPath(); g.moveTo(cx + c * (r - width / 2), cy + s * (r - width / 2)); g.lineTo(cx + c * (r + width / 2), cy + s * (r + width / 2)); g.stroke();
      this.text(String(i), cx + c * (r - numberOffset), cy + s * (r - numberOffset), size, i * 1000 >= car.redlineRpm - 500 ? RED : WHITE, 'center', 400);
    }
  }

  gMeter(cx: number, cy: number, r: number, accel: number, label = true) {
    const g = this.g;
    g.strokeStyle = '#2b3240'; g.lineWidth = 2;
    for (const k of [0.36, 0.68, 1]) { g.beginPath(); g.arc(cx, cy, r * k, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx + r, cy); g.moveTo(cx, cy - r); g.lineTo(cx, cy + r); g.stroke();
    this.dot(cx, cy + Math.max(-r, Math.min(r, (accel / 9.81) * r * 0.75)), r * 0.1, RED);
    if (label) this.text(`${(Math.abs(accel) / 9.81).toFixed(2)} g`, cx, cy + r + 24, 24, DIM);
  }
}

export interface Live { rpm: number; timer: number | null; best: number | null }

export function createScreens(cockpit: Cockpit) {
  const size = cockpit.layout.screenSizes;
  const make = (name: string) => (size[name] ? new Screen(size[name][0], size[name][1]) : null);
  return {
    cluster: new Screen(size.cluster[0], size.cluster[1]),
    upper: make('upper'),
    lower: make('lower'),
    passenger: make('passenger'),
    hud: cockpit.layout.hudRect ? new Screen(512, 186) : null,
  };
}
export type Screens = ReturnType<typeof createScreens>;

const SPRINT = () => (cabin.unit === 'mph' ? '0–62 mph' : '0–100 km/h');
const unitName = () => (cabin.unit === 'mph' ? 'mph' : 'km/h');
const inUnit = (ms: number) => ms * (cabin.unit === 'mph' ? 2.236936 : 3.6);
const speedText = (sim: Powertrain) => String(Math.round(inUnit(sim.speed)));
const gearText = (sim: Powertrain) => (sim.selector === 'N' ? 'N' : sim.car.kind === 'electric' ? 'D' : `${sim.selector}${sim.gear}`);
/** Power at the crank and motors now, in kW. */
const systemKw = (sim: Powertrain, rpm: number) => (sim.car.kind === 'petrol' ? (sim.torqueOut * rpm * Math.PI) / 30 / 1000 : sim.engineKw + Math.max(0, sim.motorKw));
const modeName = (sim: Powertrain) => modeLabel(sim.car, sim.mode).toUpperCase();
const modeColour = (sim: Powertrain) => (isRs(sim.mode) ? RED : DIM);
/** Remaining range from the published range of a full battery; an estimate. */
const rangeKm = (sim: Powertrain) => sim.soc * (sim.car.kind === 'electric' ? 560 : 80);
const rangeText = (sim: Powertrain) => (cabin.unit === 'mph' ? `${Math.round(rangeKm(sim) / 1.609344)} mi` : `${Math.round(rangeKm(sim))} km`);

/** The one line of messages under the instruments. */
function notes(s: Screen, sim: Powertrain, live: Live, x: number, y: number, size: number) {
  if (sim.launchArmed) s.text(sim.car.kind === 'electric' ? 'LAUNCH CONTROL' : `LAUNCH CONTROL ${sim.launchRpm}`, x, y, size, RED, 'center', 600);
  else if (sim.limiter) s.text('REV LIMIT', x, y, size, RED, 'center', 600);
  else if (sim.cruiseOn && sim.cruiseTarget !== null) s.text(`CRUISE  ${Math.round(inUnit(sim.cruiseTarget))} ${unitName()}`, x, y, size - 2, GREEN, 'center', 600);
  else if (live.timer) s.text(`${SPRINT()}  ${live.timer.toFixed(2)} s`, x, y, size - 4, DIM);
}
const headlights = (s: Screen, x: number, y: number, size: number) => {
  if (cabin.lights) s.text(cabin.lights === 2 ? '≣D MAIN' : '≣D DIP', x, y, size, cabin.lights === 2 ? BLUE : '#32c765');
};

/** Colour of the rev display: in manual mode a shift light (green, yellow, red, then flashing). */
function shiftColour(sim: Powertrain, rpm: number, time: number, normal = '#e9edf3') {
  const car = sim.car;
  let flash = '';
  if (sim.selector === 'M') {
    const under = car.redlineRpm - rpm;
    if (under < 200) flash = Math.floor(time * 8) % 2 ? RED : '#47090d';
    else if (under < 500) flash = RED;
    else if (under < 1000) flash = '#ecbb17';
    else if (under < 1600) flash = '#32c765';
  }
  return flash || (rpm > car.redlineRpm - 600 ? RED : normal);
}

function splash(s: Screen, sim: Powertrain, x: number, y: number, k = 1) {
  s.text(sim.car.short, x, y - 55 * k, (sim.car.short.length > 6 ? 70 : 108) * k, '#b7bec9', 'center', 200);
  s.text(sim.car.badge, x, y + 22 * k, 34 * k, RED, 'center', 600);
  s.text('Press START', x, y + 86 * k, 34 * k, DIM);
}

export function drawCluster(s: Screen, cockpit: Cockpit, sim: Powertrain, live: Live, time: number) {
  // the older cars draw only their dials: anything painted elsewhere would show through the windscreen
  if (cockpit.cluster === 'analog') s.g.clearRect(0, 0, s.w, s.h);
  else s.background('#090d16', '#030409');
  const g = s.g;
  g.save();
  // where the wheel covers part of the glass, a design can be fitted into the part left in sight
  const box = cockpit.clusterBox, native = cockpit.cluster === 'rs5' ? [905, 350] : [890, 315];
  if (box && (cockpit.cluster === 'rs5' || cockpit.cluster === 'etron')) {
    g.translate(box[0], box[1]);
    g.scale(box[2] / native[0], box[3] / native[1]);
  }
  if (cockpit.cluster === 'c8') c8(s, cockpit, sim, live, time);
  else if (cockpit.cluster === 'analog') analog(s, cockpit, sim, live, time);
  else if (cockpit.cluster === 'r8') r8(s, sim, live, time);
  else if (cockpit.cluster === 'rs5') rs5(s, sim, live, time);
  else etron(s, sim, live);
  g.restore();
}

/** RS 6 and RS 7. Laid out around x 155-785, y 60-410; the drawing below is written 95 px to the right. */
function c8(s: Screen, cockpit: Cockpit, sim: Powertrain, live: Live, time: number) {
  const g = s.g, car = sim.car;
  const box = cockpit.clusterBox;
  if (box) {
    const k = Math.min(box[2] / 630, box[3] / 350);
    g.translate(box[0] + (box[2] - 630 * k) / 2, box[1] + (box[3] - 350 * k) / 2);
    g.scale(k, k);
    g.translate(-155, -60);
  }
  const cx = 570;
  g.translate(-95, 0);
  if (sim.state === 'off') { splash(s, sim, cx, 258); return; }
  const rpm = live.rpm, speed = speedText(sim);
  const colour = shiftColour(sim, rpm, time);
  const flash = sim.selector === 'M' && colour !== '#e9edf3' ? colour : '';

  if (cabin.view === 0) {
    s.revArc(car, cx, 580, 470, -2.19, -0.95, rpm, colour, 30, 46);
    s.text(speed, cx, 268, 148, WHITE, 'center', 200);
    s.text(unitName(), cx, 362, 32, DIM);
    s.text(gearText(sim), 808, 300, 76, flash || WHITE, 'center', 500);
    s.text(String(Math.round(rpm / 10) * 10), 318, 298, 52);
    s.text('rpm', 318, 340, 24, DIM);
    s.text('BOOST', 808, 354, 20, DIM);
    s.bar(748, 370, 120, 8, sim.boost, RED);
  } else if (cabin.view === 1) {
    s.revArc(car, cx, 292, 210, Math.PI * 0.75, Math.PI * 2.25, rpm, colour, 24, 42);
    s.text(gearText(sim), cx, 200, 56, flash || WHITE, 'center', 500);
    s.text(speed, cx, 292, 112, WHITE, 'center', 200);
    s.text(unitName(), cx, 368, 28, DIM);
    s.text((sim.boost * (car.turbo?.barMax ?? 0)).toFixed(1), 820, 280, 50);
    s.text('bar', 820, 322, 24, DIM);
    s.text(`${Math.round(systemKw(sim, rpm))}`, 300, 280, 50);
    s.text('kW', 300, 322, 24, DIM);
  } else {
    s.gMeter(345, 262, 110, sim.accel, false);
    s.text(`${(Math.abs(sim.accel) / 9.81).toFixed(2)} g`, 345, 395, 28, DIM);
    s.text(speed, 640, 130, 100, WHITE, 'center', 200);
    s.text(`${unitName()}  ·  ${gearText(sim)}`, 640, 195, 28, flash || DIM);
    const rows: [string, string, number][] = [
      ['POWER', `${Math.round(systemKw(sim, rpm))} kW`, systemKw(sim, rpm) / car.powerKw],
      ['TORQUE', `${Math.round(sim.torqueOut)} Nm`, sim.torqueOut / car.torqueNm],
      ['REVS', `${Math.round(rpm / 10) * 10}`, rpm / car.dialMaxRpm],
    ];
    rows.forEach(([name, value, v], i) => {
      const y = 250 + i * 55;
      s.text(name, 520, y, 22, DIM, 'left');
      s.text(value, 810, y, 30, WHITE, 'right');
      s.bar(520, y + 18, 290, 8, v, i === 2 ? colour : RED);
    });
  }
  s.text(modeName(sim), 330, 392, 28, modeColour(sim), 'center', 600);
  notes(s, sim, live, cx, 406, 30);
  headlights(s, 815, 392, 22);
}

/** R8: the display is the car's only screen, so it carries the modes and figures too. */
function r8(s: Screen, sim: Powertrain, live: Live, time: number) {
  const car = sim.car, g = s.g;
  if (sim.state === 'off') { splash(s, sim, 540, 205); return; }
  const rpm = live.rpm, colour = shiftColour(sim, rpm, time);
  // shift lights across the top
  for (let i = 0; i < 11; i++) {
    const from = car.redlineRpm - 2200 + i * 200;
    const lit = rpm >= from, over = rpm >= car.redlineRpm - 100;
    s.dot(440 + i * 20, 42, 6, !lit ? '#222833' : over && Math.floor(time * 12) % 2 ? '#47090d' : i > 7 ? RED : i > 4 ? '#ecbb17' : '#32c765');
  }
  if (cabin.view === 0) {
    s.revArc(car, 540, 222, 148, Math.PI * 0.75, Math.PI * 2.25, rpm, colour, 18, 34, 22);
    s.text(gearText(sim), 540, 158, 50, WHITE, 'center', 600);
    s.text(speedText(sim), 540, 232, 88, WHITE, 'center', 200);
    s.text(unitName(), 540, 290, 24, DIM);
    const left: [string, string][] = [['POWER', `${Math.round(systemKw(sim, rpm))} kW`], ['TORQUE', `${Math.round(sim.torqueOut)} Nm`]];
    left.forEach(([name, value], i) => { s.text(name, 210, 130 + i * 90, 22, DIM); s.text(value, 210, 164 + i * 90, 40); });
    s.text('OIL', 875, 130, 22, DIM); s.text(`${Math.round(20 + sim.warmth * 80)} °C`, 875, 164, 40);
    s.text('ACCELERATION', 875, 220, 22, DIM); s.text(`${(sim.accel / 9.81).toFixed(2)} g`, 875, 254, 40);
  } else if (cabin.view === 1) {
    const x0 = 130, w = 820, at = (v: number) => x0 + (Math.min(v, car.dialMaxRpm) / car.dialMaxRpm) * w;
    g.fillStyle = '#1e2430'; g.fillRect(x0, 66, w, 30);
    g.fillStyle = '#6b1a20'; g.fillRect(at(car.redlineRpm), 66, x0 + w - at(car.redlineRpm), 30);
    g.fillStyle = colour; g.fillRect(x0, 66, at(rpm) - x0, 30);
    for (let i = 0; i <= car.dialMaxRpm / 1000; i++) s.text(String(i), at(i * 1000), 118, 22, i * 1000 >= car.redlineRpm - 500 ? RED : DIM);
    s.text(speedText(sim), 540, 218, 150, WHITE, 'center', 200);
    s.text(unitName(), 540, 308, 26, DIM);
    s.text(gearText(sim), 850, 218, 92, WHITE, 'center', 500);
    s.text(`${Math.round(rpm / 10) * 10}`, 220, 200, 48); s.text('rpm', 220, 240, 22, DIM);
  } else {
    // two dials: speed on the left, revs on the right
    const max = cabin.unit === 'mph' ? 220 : 360, a0 = Math.PI * 0.75, span = Math.PI * 1.5;
    g.lineWidth = 14; g.strokeStyle = '#1e2430';
    g.beginPath(); g.arc(290, 214, 130, a0, a0 + span); g.stroke();
    g.strokeStyle = '#e9edf3';
    g.beginPath(); g.arc(290, 214, 130, a0, a0 + Math.max(0.001, Math.min(1, inUnit(sim.speed) / max) * span)); g.stroke();
    for (let v = 0; v <= max; v += max / 6) s.text(String(Math.round(v)), 290 + Math.cos(a0 + (v / max) * span) * 100, 214 + Math.sin(a0 + (v / max) * span) * 100, 20, DIM);
    s.text(speedText(sim), 290, 214, 62, WHITE, 'center', 200);
    s.text(unitName(), 290, 262, 20, DIM);
    s.revArc(car, 790, 214, 130, a0, a0 + span, rpm, colour, 14, 30, 20);
    s.text(`${Math.round(rpm / 10) * 10}`, 790, 214, 44);
    s.text(gearText(sim), 540, 214, 84, WHITE, 'center', 500);
  }
  s.text(modeName(sim), 190, 335, 26, modeColour(sim), 'center', 600);
  if (sim.exhaustOpen) s.text('EXHAUST OPEN', 190, 366, 18, DIM);
  notes(s, sim, live, 540, 346, 28);
  headlights(s, 890, 335, 20);
}

/** RS 5: engine revs and the electric side together. Main area x 30-600; a narrow column right of the wheel. */
function rs5(s: Screen, sim: Powertrain, live: Live, time: number) {
  const car = sim.car, h = car.hybrid!;
  if (sim.state === 'off') { splash(s, sim, 300, 178, 0.9); return; }
  const rpm = sim.engineOn ? live.rpm : 0;
  const colour = shiftColour(sim, rpm, time);
  const flow = !sim.engineOn ? (sim.motorKw < -2 ? 'RECUPERATION' : 'ELECTRIC') : sim.motorKw > 60 ? 'HYBRID BOOST' : sim.motorKw < -2 ? 'RECUPERATION' : 'HYBRID';
  const flowColour = !sim.engineOn || sim.motorKw < -2 ? GREEN : sim.motorKw > 60 ? RED : DIM;
  if (cabin.view === 0) {
    s.revArc(car, 315, 285, 235, Math.PI * 1.2, Math.PI * 1.8, rpm, colour, 22, 36, 22);
    s.text(speedText(sim), 315, 165, 90, WHITE, 'center', 200);
    s.text(unitName(), 315, 216, 20, DIM);
    s.text(gearText(sim), 485, 180, 48, WHITE, 'center', 500);
    s.text(sim.engineOn ? `${Math.round(rpm / 10) * 10}` : 'EV', 135, 172, sim.engineOn ? 38 : 50, sim.engineOn ? WHITE : GREEN);
    s.text(sim.engineOn ? 'rpm' : 'engine off', 135, 205, 18, DIM);
  } else if (cabin.view === 1) {
    s.text(speedText(sim), 165, 140, 96, WHITE, 'center', 200);
    s.text(`${unitName()}  ·  ${gearText(sim)}`, 165, 204, 22, DIM);
    const rows: [string, string, number, boolean][] = [
      ['PETROL', `${Math.round(sim.engineKw)} kW`, sim.engineKw / 375, false],
      ['ELECTRIC', `${Math.round(sim.motorKw)} kW`, sim.motorKw / (sim.motorKw >= 0 ? h.peakKw : h.regenKw), true],
      ['SYSTEM', `${Math.round(systemKw(sim, rpm))} kW`, systemKw(sim, rpm) / h.systemKw, false],
    ];
    rows.forEach(([name, value, v, signed], i) => {
      const y = 68 + i * 62;
      s.text(name, 300, y, 20, DIM, 'left');
      s.text(value, 540, y, 28, WHITE, 'right');
      if (signed) s.signedBar(300, y + 18, 240, 9, 0.3, v, '#7fd7ff'); else s.bar(300, y + 18, 240, 9, v, RED);
    });
  } else {
    s.gMeter(190, 135, 85, sim.accel);
    s.text(speedText(sim), 430, 135, 86, WHITE, 'center', 200);
    s.text(`${unitName()}  ·  ${gearText(sim)}`, 430, 195, 22, DIM);
  }
  s.text(flow, 330, 246, 19, flowColour, 'center', 600);
  s.text(modeName(sim), 128, 246, 19, modeColour(sim), 'center', 600);
  notes(s, sim, live, 310, 268, 20);
  // the column right of the wheel: motor and battery
  s.text('E-MOTOR', 835, 78, 18, DIM);
  s.text(`${Math.round(sim.motorKw)}`, 835, 112, 40, sim.motorKw < -2 ? GREEN : WHITE);
  s.text('kW', 835, 142, 18, DIM);
  s.text('BATTERY', 835, 188, 18, DIM);
  s.text(`${Math.round(sim.soc * 100)}%`, 835, 222, 38);
  s.bar(785, 248, 100, 9, sim.soc, GREEN);
  s.text(rangeText(sim), 835, 280, 20, DIM);
  headlights(s, 835, 318, 18);
}

/** Electric car: a power meter where the rev counter would be. Main area x 80-460; battery right of the wheel. */
function etron(s: Screen, sim: Powertrain, live: Live) {
  const car = sim.car, e = car.electric!, g = s.g;
  if (sim.state === 'off') { splash(s, sim, 270, 160, 0.8); return; }
  // the meter runs from full recuperation to full power
  const power = sim.motorKw >= 0 ? sim.motorKw / e.powerKw : sim.motorKw / 300;
  if (cabin.view === 0) {
    const cx = 270, cy = 172, r = 128, a0 = Math.PI * 0.75, zero = Math.PI * 1.2, end = Math.PI * 2.25;
    g.lineWidth = 18; g.strokeStyle = '#1e2430';
    g.beginPath(); g.arc(cx, cy, r, a0, end); g.stroke();
    const to = power >= 0 ? zero + Math.min(1, power / 1.24) * (end - zero) : zero + Math.max(-1, power) * (zero - a0);
    g.strokeStyle = power >= 0 ? (power > 1 ? RED : '#e9edf3') : GREEN;
    g.beginPath(); g.arc(cx, cy, r, Math.min(zero, to), Math.max(zero + 0.002, to)); g.stroke();
    const tick = (a: number, label: string, colour = DIM) => {
      g.lineWidth = 3; g.strokeStyle = '#6b7280';
      g.beginPath(); g.moveTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12)); g.lineTo(cx + Math.cos(a) * (r + 12), cy + Math.sin(a) * (r + 12)); g.stroke();
      s.text(label, cx + Math.cos(a) * (r - 30), cy + Math.sin(a) * (r - 30), 18, colour);
    };
    tick(zero, '0');
    tick(zero + (0.5 / 1.24) * (end - zero), '50');
    tick(zero + (1 / 1.24) * (end - zero), '100');
    s.text('CHARGE', cx - 92, cy + 112, 15, GREEN);
    s.text('POWER %', cx + 96, cy + 112, 15, DIM);
    s.text(gearText(sim), cx, 108, 30, DIM, 'center', 600);
    s.text(speedText(sim), cx, 170, 86, WHITE, 'center', 200);
    s.text(unitName(), cx, 224, 20, DIM);
    s.text(`${Math.round(sim.motorKw)} kW`, cx, 262, 24, sim.motorKw < -2 ? GREEN : WHITE);
  } else if (cabin.view === 1) {
    s.text(speedText(sim), 270, 118, 138, WHITE, 'center', 200);
    s.text(`${unitName()}  ·  ${gearText(sim)}`, 270, 200, 24, DIM);
    s.signedBar(95, 232, 360, 16, 0.3, power);
    s.text(`${Math.round(sim.motorKw)} kW`, 270, 270, 24, sim.motorKw < -2 ? GREEN : WHITE);
  } else {
    s.gMeter(190, 140, 82, sim.accel);
    s.text(speedText(sim), 390, 90, 72, WHITE, 'center', 200);
    s.text(unitName(), 390, 134, 20, DIM);
    const share = e.frontNm / (e.frontNm + e.rearNm);
    s.text(`front ${Math.round(sim.motorKw * share)} kW`, 390, 184, 22);
    s.text(`rear ${Math.round(sim.motorKw * (1 - share))} kW`, 390, 218, 22);
  }
  s.text(modeName(sim), 125, 52, 19, modeColour(sim), 'center', 600);
  notes(s, sim, live, 300, 290, 21);
  s.text('BATTERY', 768, 86, 16, DIM);
  s.text(`${Math.round(sim.soc * 100)}%`, 768, 117, 36);
  s.bar(728, 141, 80, 9, sim.soc, GREEN);
  s.text(rangeText(sim), 775, 172, 19, DIM);
  s.text('RECUP', 775, 204, 15, DIM);
  for (let i = 0; i < 3; i++) s.dot(755 + i * 20, 228, 6, i <= sim.regen ? GREEN : '#2b3240');
  headlights(s, 785, 256, 16);
}

/** A speed dial's angle for a speed, from its list of [km/h, degrees]: the older dials are not evenly spaced. */
function dialAngle(map: [number, number][], kmh: number) {
  for (let i = 1; i < map.length; i++) {
    if (kmh <= map[i][0]) {
      const [v0, a0] = map[i - 1], [v1, a1] = map[i];
      return a0 + ((a1 - a0) * Math.max(0, kmh - v0)) / (v1 - v0);
    }
  }
  return map[map.length - 1][1];
}

/**
 * Older cars: two round dials with a small display between them, drawn where the photograph's instruments are
 * (see `dials` in the layout; positions are on the photograph, and the canvas starts at `clusterRect`).
 */
function analog(s: Screen, cockpit: Cockpit, sim: Powertrain, live: Live, time: number) {
  const g = s.g, car = sim.car, { tach, speed, info, backing } = cockpit.layout.dials!;
  const [ox, oy] = cockpit.layout.clusterRect;
  const on = sim.state !== 'off';
  const lit = on ? '#e9edf2' : '#59606b';
  const rad = (d: number) => (d * Math.PI) / 180;
  if (backing) {
    // the whole inside of an instrument hood that was too dark to keep
    g.fillStyle = '#07080b';
    g.beginPath();
    backing.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x - ox, y - oy));
    g.fill();
  }

  const face = (dial: { c: number[]; r: number; face?: number }) => {
    const x = dial.c[0] - ox, y = dial.c[1] - oy, outer = dial.face ?? dial.r * 1.3;
    const shade = g.createRadialGradient(x, y, 0, x, y, outer);
    shade.addColorStop(0, '#191d24');
    shade.addColorStop(1, '#0a0c10');
    g.fillStyle = shade;
    g.beginPath(); g.arc(x, y, outer, 0, 7); g.fill();
    if (dial.face) {
      // a rim of our own, where the photograph's is not complete
      const metal = g.createLinearGradient(x - outer, y - outer, x + outer, y + outer);
      metal.addColorStop(0, '#cfd3da');
      metal.addColorStop(0.45, '#4a4f57');
      metal.addColorStop(1, '#8d929a');
      g.strokeStyle = metal;
      g.lineWidth = 5;
      g.beginPath(); g.arc(x, y, outer - 3, 0, 7); g.stroke();
    }
    return [x, y];
  };
  const tick = (x: number, y: number, r: number, deg: number, length: number, width: number, colour: string) => {
    const c = Math.cos(rad(deg)), n = Math.sin(rad(deg));
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.beginPath(); g.moveTo(x + c * (r - length), y + n * (r - length)); g.lineTo(x + c * r, y + n * r); g.stroke();
  };
  const label = (t: string, x: number, y: number, r: number, deg: number, size: number, colour: string) =>
    s.text(t, x + Math.cos(rad(deg)) * r, y + Math.sin(rad(deg)) * r, size, colour, 'center', 500);
  const needle = (x: number, y: number, r: number, deg: number) => {
    const c = Math.cos(rad(deg)), n = Math.sin(rad(deg));
    g.strokeStyle = on ? '#ff3b30' : '#8e2a26';
    g.lineCap = 'round';
    g.lineWidth = r * 0.045;
    g.beginPath(); g.moveTo(x - c * r * 0.16, y - n * r * 0.16); g.lineTo(x + c * r * 0.93, y + n * r * 0.93); g.stroke();
    g.lineCap = 'butt';
    s.dot(x, y, r * 0.13, '#2a2f38');
    s.dot(x, y, r * 0.07, '#0d0f13');
  };

  // revs
  const [tx, ty] = face(tach);
  const [a0, a1] = tach.deg;
  const turn = (rpm: number) => a0 + (Math.min(rpm, car.dialMaxRpm) / car.dialMaxRpm) * (a1 - a0);
  g.strokeStyle = '#b3141d';
  g.lineWidth = tach.r * 0.07;
  g.beginPath(); g.arc(tx, ty, tach.r * 0.965, rad(turn(car.redlineRpm)), rad(a1)); g.stroke();
  for (let v = 0; v <= car.dialMaxRpm; v += 250) {
    const major = v % 1000 === 0, half = v % 500 === 0;
    const colour = v >= car.redlineRpm ? '#ff5a60' : lit;
    tick(tx, ty, tach.r, turn(v), tach.r * (major ? 0.16 : half ? 0.1 : 0.05), major ? 3 : 1.5, colour);
    if (major) label(String(v / 1000), tx, ty, tach.r * 0.68, turn(v), tach.r * 0.17, colour);
  }
  s.text('1/min x 1000', tx, ty - tach.r * 0.32, tach.r * 0.095, DIM);
  needle(tx, ty, tach.r, turn(on ? live.rpm : 0));

  // speed
  const [sx, sy] = face(speed);
  const mph = cabin.unit === 'mph', per = mph ? 1.609344 : 1;
  const top = speed.map[speed.map.length - 1][0];
  for (let v = 0; v * per <= top + 0.5; v += mph ? 5 : 10) tick(sx, sy, speed.r, dialAngle(speed.map, v * per), speed.r * 0.07, 1.5, lit);
  for (const [kmh] of speed.map.slice(1)) {
    const shown = mph ? Math.round(kmh / 1.609344 / 5) * 5 : kmh;
    const deg = dialAngle(speed.map, shown * per);
    tick(sx, sy, speed.r, deg, speed.r * 0.16, 3, lit);
    label(String(shown), sx, sy, speed.r * 0.66, deg, speed.r * 0.135, lit);
  }
  s.text(unitName(), sx, sy - speed.r * 0.32, speed.r * 0.11, DIM);
  needle(sx, sy, speed.r, dialAngle(speed.map, sim.speed * 3.6));

  // the small display between them
  const x = info[0] - ox, y = info[1] - oy, w = info[2], h = info[3], mid = x + w / 2;
  const k = Math.min(w / 120, h / 112);
  g.fillStyle = '#0c0e13';
  g.fillRect(x, y, w, h);
  g.strokeStyle = on ? 'rgba(224,38,47,0.75)' : 'rgba(224,38,47,0.3)';
  g.lineWidth = 2;
  g.strokeRect(x + 3, y + 3, w - 6, h - 6);
  if (!on) {
    s.text(car.short, mid, y + h * 0.4, Math.min(30 * k, (w * 1.6) / car.short.length), '#b7bec9', 'center', 300);
    s.text('Press START', mid, y + h * 0.7, 14 * k, DIM);
    return;
  }
  const colour = shiftColour(sim, live.rpm, time);
  s.text(modeName(sim), mid, y + h * 0.15, 14 * k, modeColour(sim), 'center', 600);
  s.text(speedText(sim), mid, y + h * 0.4, 38 * k, WHITE, 'center', 300);
  s.text(unitName(), mid, y + h * 0.59, 12 * k, DIM);
  s.text(gearText(sim), mid, y + h * 0.76, 22 * k, sim.selector === 'M' && colour !== '#e9edf3' ? colour : WHITE, 'center', 600);
  const note = sim.launchArmed ? `LAUNCH ${sim.launchRpm}` : sim.limiter ? 'REV LIMIT'
    : sim.cruiseOn && sim.cruiseTarget !== null ? `CRUISE ${Math.round(inUnit(sim.cruiseTarget))}`
    : live.timer ? `${live.timer.toFixed(2)} s` : '';
  if (note) s.text(note, mid, y + h * 0.91, 11 * k, sim.cruiseOn ? GREEN : RED, 'center', 600);
  else if (car.turbo) s.bar(x + w * 0.2, y + h * 0.89, w * 0.6, 4, sim.boost, RED);
  if (cabin.lights) s.dot(x + w - 11, y + 11, 3.5, cabin.lights === 2 ? BLUE : '#32c765');
}

// ------------------------------------------------------------------------------------------ centre screens

function tabs(s: Screen, pages: readonly (readonly [typeof cabin.page, string])[], height: number) {
  const g = s.g, { w, h } = s;
  pages.forEach(([id, name], i) => {
    const x = 10 + (i * (w - 20)) / pages.length, tw = (w - 20) / pages.length - 8;
    s.regions.push({ x, y: h - height, w: tw, h: height, run: () => { cabin.page = id; } });
    s.text(name, x + tw / 2, h - height / 2, height * 0.36, cabin.page === id ? WHITE : DIM, 'center', cabin.page === id ? 600 : 300);
    if (cabin.page === id) { g.fillStyle = RED; g.fillRect(x + tw * 0.2, h - 10, tw * 0.6, 5); }
  });
}

function ambientPage(s: Screen, top: number, cell: number) {
  const g = s.g, step = (s.w - 56) / 10;
  s.text('Ambient lighting', 30, 44, 32, WHITE, 'left');
  s.card(s.w - 200, 16, 170, 56, cabin.ambientOn, () => { cabin.ambientOn = !cabin.ambientOn; });
  s.text(cabin.ambientOn ? 'On' : 'Off', s.w - 115, 45, 28);
  AMBIENT.forEach((colour, i) => {
    const x = 28 + (i % 10) * step, y = top + Math.floor(i / 10) * (cell + 14);
    g.beginPath(); g.roundRect(x, y, step - 14, cell, 12); g.fillStyle = colour; g.fill();
    if (cabin.ambient === i) { g.lineWidth = 6; g.strokeStyle = WHITE; g.stroke(); }
    s.regions.push({ x, y, w: step - 14, h: cell, run: () => { cabin.ambient = i; cabin.ambientOn = true; } });
  });
}

function lightsPage(s: Screen, rowHeight: number, optionWidth: number) {
  const row = (y: number, title: string, options: [string, boolean, () => void][]) => {
    s.text(title, 30, y + rowHeight * 0.42, 30, DIM, 'left');
    options.forEach(([name, on, run], i) => {
      const x = s.w - 3 * (optionWidth + 14) + i * (optionWidth + 14) - 16;
      s.card(x, y, optionWidth, rowHeight - 14, on, run);
      s.text(name, x + optionWidth / 2, y + (rowHeight - 14) / 2, 28);
    });
  };
  row(20, 'Headlights', ([['Off', 0], ['Dipped', 1], ['Main beam', 2]] as const).map(([n, v]) => [n, cabin.lights === v, () => { cabin.lights = v; }]));
  row(20 + rowHeight, 'Reading light', [['Off', !cabin.reading, () => { cabin.reading = false; }], ['On', cabin.reading, () => { cabin.reading = true; }]]);
  row(20 + rowHeight * 2, 'Outside', [['Dusk', !cabin.night, () => { cabin.night = false; }], ['Night', cabin.night, () => { cabin.night = true; }]]);
  row(20 + rowHeight * 3, 'Units', [['mph', cabin.unit === 'mph', () => { cabin.unit = 'mph'; }], ['km/h', cabin.unit === 'kmh', () => { cabin.unit = 'kmh'; }]]);
}

function modeCards(s: Screen, sim: Powertrain, actions: CabinActions, top: number, cardH: number) {
  const cardW = (s.w - 40) / 3 - 12;
  sim.car.modes.forEach((mode, i) => {
    const x = 20 + (i % 3) * (cardW + 12), y = top + Math.floor(i / 3) * (cardH + 14);
    s.card(x, y, cardW, cardH, sim.mode === mode.id, () => setMode(actions, mode.id));
    s.text(mode.label, x + cardW / 2, y + cardH * 0.38, Math.min(42, cardW / (mode.label.length * 0.56)), WHITE, 'center', 500);
    s.text(mode.hint, x + cardW / 2, y + cardH * 0.74, 22, sim.mode === mode.id ? '#ffd9db' : DIM);
  });
}

const sprintLine = (sim: Powertrain, live: Live) =>
  `${SPRINT()}  ${live.timer ? `${live.timer.toFixed(2)} s` : '–'}${live.best ? `   best ${live.best.toFixed(2)}` : ''}   (published ${sim.car.zeroTo100s})`;

/** RS 6 and RS 7 upper screen. */
export function drawUpper(s: Screen, sim: Powertrain, live: Live, actions: CabinActions) {
  const car = sim.car;
  s.regions = [];
  s.background();
  tabs(s, [['drive', 'Drive select'], ['monitor', 'RS monitor'], ['ambient', 'Ambient light'], ['lights', 'Lights & view']], 78);
  if (cabin.page === 'drive') {
    s.text('Audi drive select', 30, 42, 32, WHITE, 'left');
    modeCards(s, sim, actions, 82, 138);
  } else if (cabin.page === 'monitor') {
    s.gMeter(190, 196, 150, sim.accel, false);
    s.text(`${(sim.accel / 9.81).toFixed(2)} g`, 190, 384, 34);
    const rows: [string, string, number][] = [
      ['Power', `${Math.round(systemKw(sim, live.rpm))} / ${car.powerKw} kW`, systemKw(sim, live.rpm) / car.powerKw],
      ['Torque', `${Math.round(sim.torqueOut)} / ${car.torqueNm} Nm`, sim.torqueOut / car.torqueNm],
      ['Boost', `${(sim.boost * (car.turbo?.barMax ?? 0)).toFixed(1)} bar`, sim.boost],
      ['Oil warm-up', `${Math.round(20 + sim.warmth * 75)} °C`, sim.warmth],
    ];
    rows.forEach(([name, value, v], i) => {
      const y = 48 + i * 78;
      s.text(name, 400, y, 30, DIM, 'left');
      s.text(value, s.w - 35, y, 34, WHITE, 'right');
      s.bar(400, y + 28, s.w - 435, 11, v, RED);
    });
    s.text(sprintLine(sim, live), 400, 385, 25, WHITE, 'left');
  } else if (cabin.page === 'ambient') ambientPage(s, 100, 82);
  else lightsPage(s, 96, 214);
}

export function drawLower(s: Screen, sim: Powertrain) {
  const g = s.g, { w } = s;
  const c = cabin.climate;
  s.regions = [];
  s.background('#080a10', '#04050a');
  const zone = (x: number, key: 'left' | 'right', name: string) => {
    s.text(name, x, 40, 28, DIM);
    s.text(`${c[key].toFixed(1)}°`, x, 128, 84, WHITE, 'center', 200);
    for (const [dx, sign, d] of [[-72, '−', -0.5], [72, '+', 0.5]] as const) {
      s.card(x + dx - 56, 192, 112, 78, false, () => { c[key] = Math.max(16, Math.min(28, c[key] + d)); });
      s.text(sign, x + dx, 231, 48);
    }
  };
  zone(145, 'left', 'Passenger');
  zone(w - 145, 'right', 'Driver');
  s.text('Fan', w / 2, 40, 28, DIM);
  for (let i = 0; i < 5; i++) {
    const bh = 26 + i * 14;
    g.fillStyle = i < c.fan ? RED : '#272d39';
    g.fillRect(w / 2 - 98 + i * 42, 166 - bh, 30, bh);
  }
  s.regions.push({ x: w / 2 - 110, y: 70, w: 230, h: 110, run: () => { c.fan = (c.fan % 5) + 1; } });
  for (const [x, key, name] of [[w / 2 - 88, 'seatLeft', 'Seat L'], [w / 2 + 88, 'seatRight', 'Seat R']] as const) {
    s.card(x - 80, 192, 160, 78, c[key] > 0, () => { c[key] = (c[key] + 1) % 4; });
    s.text(`${name} ${'•'.repeat(c[key]) || 'off'}`, x, 231, 28);
  }
  s.card(20, 300, 420, 94, false, () => { cabin.page = 'drive'; });
  s.text(`Drive select: ${modeLabel(sim.car, sim.mode)}`, 230, 348, 34);
  s.card(460, 300, 420, 94, false, () => { cabin.page = 'ambient'; });
  s.text('Ambient light', 670, 348, 34);
}

/** The single centre screen of the RS 5, the e-tron GT and the older cars. `ambient`: the car has light lines. */
export function drawMmi(s: Screen, sim: Powertrain, live: Live, actions: CabinActions, ambient = true) {
  const car = sim.car;
  s.regions = [];
  s.background();
  const electric = car.kind === 'electric';
  const engineOnly = car.kind === 'petrol';
  const pages: [typeof cabin.page, string][] = [['drive', 'Drive select'], ['monitor', electric ? 'Energy' : engineOnly ? 'Performance' : 'Hybrid']];
  if (ambient) pages.push(['ambient', 'Ambient light']);
  pages.push(['lights', 'Lights & view']);
  tabs(s, pages, 64);
  if (cabin.page === 'drive') {
    s.text('Drive select', 30, 40, 30, WHITE, 'left');
    modeCards(s, sim, actions, 72, 128);
  } else if (cabin.page === 'monitor' && engineOnly) {
    const kw = systemKw(sim, live.rpm);
    const rows: [string, string, number][] = [
      ['Power', `${Math.round(kw)} / ${car.powerKw} kW`, kw / car.powerKw],
      ['Torque', `${Math.round(sim.torqueOut)} / ${car.torqueNm} Nm`, sim.torqueOut / car.torqueNm],
      car.turbo ? ['Boost', `${(sim.boost * car.turbo.barMax).toFixed(1)} bar`, sim.boost]
        : ['Revs', `${Math.round(live.rpm / 10) * 10} rpm`, live.rpm / car.dialMaxRpm],
      ['Oil warm-up', `${Math.round(20 + sim.warmth * 75)} °C`, sim.warmth],
    ];
    rows.forEach(([name, value, v], i) => {
      const y = 34 + i * 74;
      s.text(name, 30, y, 28, DIM, 'left');
      s.text(value, s.w - 30, y, 32, WHITE, 'right');
      s.bar(30, y + 26, s.w - 60, 11, v, RED);
    });
    s.text(sprintLine(sim, live), 30, s.h - 96, 24, WHITE, 'left');
  } else if (cabin.page === 'monitor') {
    const e = car.electric, h = car.hybrid;
    const share = e ? e.frontNm / (e.frontNm + e.rearNm) : 0;
    const rows: [string, string, number, boolean][] = e
      ? [
          ['Front motor', `${Math.round(sim.motorKw * share)} kW`, (sim.motorKw * share) / (e.launchKw * share), true],
          ['Rear motor', `${Math.round(sim.motorKw * (1 - share))} kW`, (sim.motorKw * (1 - share)) / (e.launchKw * (1 - share)), true],
          ['Total', `${Math.round(sim.motorKw)} / ${e.powerKw} kW`, sim.motorKw / e.launchKw, true],
        ]
      : [
          [`Petrol V6 · ${sim.engineOn ? 'running' : 'off'}`, `${Math.round(sim.engineKw)} / 375 kW`, sim.engineKw / 375, false],
          ['Electric motor', `${Math.round(sim.motorKw)} / ${h!.peakKw} kW`, sim.motorKw / (sim.motorKw >= 0 ? h!.peakKw : h!.regenKw), true],
          ['Together', `${Math.round(systemKw(sim, live.rpm))} / ${h!.systemKw} kW`, systemKw(sim, live.rpm) / h!.systemKw, false],
        ];
    rows.forEach(([name, value, v, signed], i) => {
      const y = 28 + i * 58;
      s.text(name, 30, y, 24, DIM, 'left');
      s.text(value, s.w - 30, y, 28, WHITE, 'right');
      if (signed) s.signedBar(30, y + 20, s.w - 60, 10, 0.3, v, '#7fd7ff'); else s.bar(30, y + 20, s.w - 60, 10, v, RED);
    });
    s.text(`Battery ${Math.round(sim.soc * 100)}%  ·  about ${rangeText(sim)} electric`, 30, 212, 24, WHITE, 'left');
    s.bar(30, 232, s.w - 60, 12, sim.soc, GREEN);
    if (e) {
      s.text('Recuperation when you lift', 30, 282, 22, DIM, 'left');
      ['Off', 'Medium', 'High'].forEach((name, i) => {
        const x = 330 + i * ((s.w - 360) / 3);
        s.card(x, 260, (s.w - 360) / 3 - 10, 46, sim.regen === i, () => { sim.regen = i; });
        s.text(name, x + ((s.w - 360) / 3 - 10) / 2, 284, 22);
      });
    }
    s.text(sprintLine(sim, live), 30, s.h - 88, 21, WHITE, 'left');
  } else if (cabin.page === 'ambient') ambientPage(s, 96, 66);
  else lightsPage(s, 80, 170);
}

/** The RS 5's passenger screen: performance figures. */
export function drawPassenger(s: Screen, sim: Powertrain, live: Live) {
  s.background('#080a10', '#04050a');
  s.text('Performance', 40, 40, 30, WHITE, 'left');
  s.gMeter(170, 170, 90, sim.accel);
  s.text(SPRINT(), 470, 100, 26, DIM);
  s.text(live.timer ? `${live.timer.toFixed(2)} s` : '–', 470, 156, 64, WHITE, 'center', 200);
  s.text(live.best ? `best ${live.best.toFixed(2)} s` : 'stand still, then accelerate', 470, 214, 22, DIM);
  const kw = systemKw(sim, live.rpm);
  s.text('System power', s.w - 180, 100, 26, DIM);
  s.text(`${Math.round(kw)} kW`, s.w - 180, 156, 56, WHITE, 'center', 200);
  s.bar(s.w - 320, 206, 280, 12, kw / (sim.car.hybrid?.systemKw ?? sim.car.powerKw), RED);
}

export function drawHud(s: Screen, sim: Powertrain, live: Live) {
  const g = s.g, { w, h } = s;
  g.clearRect(0, 0, w, h);
  if (sim.state === 'off') return;
  g.shadowColor = 'rgba(0,0,0,0.85)';
  g.shadowBlur = 8;
  s.text(speedText(sim), w / 2, 72, 100, '#d4efff', 'center', 400);
  s.text(unitName(), w / 2, 134, 28, '#a9d6f2');
  s.text(sim.car.kind === 'hybrid' && !sim.engineOn && sim.selector !== 'N' ? 'EV' : gearText(sim), w - 90, 90, 48, '#d4efff', 'center', 500);
  if (sim.cruiseOn && sim.cruiseTarget !== null) {
    s.text(String(Math.round(inUnit(sim.cruiseTarget))), 90, 78, 42, '#7fe3a0', 'center', 500);
    s.text('CRUISE', 90, 114, 20, '#7fe3a0');
  }
  if (sim.car.electric) {
    const power = sim.motorKw >= 0 ? sim.motorKw / sim.car.electric.powerKw : sim.motorKw / 300;
    s.signedBar(36, 164, 440, 11, 0.3, power, '#9fd0ee');
  } else {
    const lit = Math.round(((sim.engineOn ? live.rpm : 0) / sim.car.redlineRpm) * 20);
    for (let i = 0; i < 20; i++) {
      g.fillStyle = i < lit ? (i > 16 ? RED : '#9fd0ee') : 'rgba(170,210,240,0.16)';
      g.fillRect(36 + i * 22.2, 164, 17, 11);
    }
  }
  g.shadowBlur = 0;
}

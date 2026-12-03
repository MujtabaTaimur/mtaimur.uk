// Runs every car's model and prints it beside the published figures.  node scripts/check-physics.ts [car id]
import { CARS } from '../src/cars/index.ts';
import type { Car, DriveMode } from '../src/cars/types.ts';
import { Powertrain } from '../src/sim/powertrain.ts';

const DT = 1 / 240;
const run = (p: Powertrain, seconds: number, throttle: number, brake: number) => {
  for (let i = 0; i < 240 * seconds; i++) p.step(DT, { throttle, brake });
};
function ready(car: Car, mode: DriveMode) {
  const p = new Powertrain(car);
  p.mode = mode;
  p.start();
  run(p, 5, 0, 0);
  p.select('D');
  return p;
}
const sportiest = (car: Car) => car.modes[car.modes.length - 1].id;

function sprint(car: Car, launch: boolean) {
  const p = ready(car, sportiest(car));
  if (launch) run(p, 2, 1, 1);
  let t = 0, max = 0, maxRpm = 0, metres = 0, quarter = 0;
  const marks = new Map<number, number>();
  const shifts: string[] = [];
  let gear = p.gear;
  while (t < 100) {
    p.step(DT, { throttle: 1, brake: 0 });
    t += DT;
    for (const v of [100, 200, 250, 300, 350]) if (!marks.has(v) && p.speedKmh >= v) marks.set(v, t);
    metres += p.speed * DT;
    if (!quarter && metres >= 402.34) quarter = t;
    max = Math.max(max, p.speedKmh);
    maxRpm = Math.max(maxRpm, p.rpm);
    if (p.gear !== gear) { shifts.push(`${gear}>${p.gear}@${t.toFixed(1)}s/${p.speedKmh.toFixed(0)}`); gear = p.gear; }
  }
  const times = [...marks].map(([v, at]) => `0-${v} ${at.toFixed(2)}`).join('  ');
  console.log(`  ${launch ? 'launch ' : 'normal '} ${times}  | 1/4 mile ${quarter.toFixed(2)}  top ${max.toFixed(1)}  peak rpm ${maxRpm.toFixed(0)}  end soc ${(p.soc * 100).toFixed(0)}%`);
  if (launch) console.log('          ' + shifts.join(' '));
}

for (const car of CARS) {
  if (process.argv[2] && process.argv[2] !== car.id) continue;
  console.log(`\n== ${car.name}  [published: 0-100 ${car.zeroTo100s}s${car.zeroTo200s ? `, 0-200 ${car.zeroTo200s}s` : ''}${car.zeroTo300s ? `, 0-300 ${car.zeroTo300s}s` : ''}, top ${car.topSpeedKmh}]`);
  sprint(car, true);
  sprint(car, false);

  if (car.kind !== 'electric') {
    const n = ready(car, sportiest(car));
    n.select('N');
    let lo = 1e9, hi = 0;
    for (let i = 0; i < 240 * 6; i++) { n.step(DT, { throttle: 1, brake: 0 }); if (i > 480) { lo = Math.min(lo, n.rpm); hi = Math.max(hi, n.rpm); } }
    run(n, 6, 0, 0);
    console.log(`  neutral limiter ${lo.toFixed(0)}-${hi.toFixed(0)} rpm, settles to ${n.rpm.toFixed(0)}`);
  }

  const b = ready(car, car.startMode);
  run(b, 15, 0.45, 0);
  const v = b.speedKmh, onAtCruise = b.engineOn;
  run(b, 3, 0, 0);
  const lifted = { kw: b.motorKw.toFixed(0), kmh: b.speedKmh.toFixed(0) };
  let s = 0;
  while (b.speed > 0 && s < 25) { b.step(DT, { throttle: 0, brake: 1 }); s += DT; }
  console.log(`  ${car.startMode}: part throttle reached ${v.toFixed(0)} km/h (engine ${onAtCruise ? 'on' : 'off'}), lift 3 s -> ${lifted.kmh} km/h, motor ${lifted.kw} kW; full brake stops in ${s.toFixed(1)} s, gear ${b.gear}, rpm ${b.rpm.toFixed(0)}, soc ${(b.soc * 100).toFixed(1)}%`);
  b.stop();
  run(b, 4, 0, 0);
  console.log(`  after stop: ${b.state} ${b.rpm.toFixed(0)}`);

  if (car.kind === 'hybrid') {
    const h = ready(car, 'auto');
    run(h, 8, 0.4, 0);
    const quiet = `engine ${h.engineOn ? 'on' : 'off'} at ${h.speedKmh.toFixed(0)} km/h, rpm ${h.rpm.toFixed(0)}, motor ${h.motorKw.toFixed(0)} kW`;
    run(h, 2, 1, 0);
    console.log(`  hybrid: ${quiet} -> floored: engine ${h.engineOn ? 'on' : 'off'}, rpm ${h.rpm.toFixed(0)}, petrol ${h.engineKw.toFixed(0)} kW + motor ${h.motorKw.toFixed(0)} kW`);
    run(h, 12, 0.15, 0);
    console.log(`          eased off: engine ${h.engineOn ? 'on' : 'off'} at ${h.speedKmh.toFixed(0)} km/h`);
  }
}

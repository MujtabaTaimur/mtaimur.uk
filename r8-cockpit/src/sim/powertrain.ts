import type { Car, DriveMode } from '../cars/types.ts';

export type { DriveMode };
export type EngineState = 'off' | 'cranking' | 'running' | 'stopping';
export type Selector = 'N' | 'D' | 'M';
export const isSporty = (m: DriveMode) => m === 'dynamic' || m === 'rs1' || m === 'rs2';
const isGentle = (m: DriveMode) => m === 'comfort' || m === 'efficiency';

export interface Inputs { throttle: number; brake: number }

export const KMH_62MPH = 99.78; // 62 mph
/** Launch-control speeds you can pick; null uses the car's own. */
export const LAUNCH_CHOICES = [null, 1000, 2000, 3000, 4000] as const;
/** Cruise control will not set below this. */
export const CRUISE_MIN_KMH = 30;
const G = 9.81;
const RHO = 1.225;
/** Electric car: slowing from recuperation when you lift, at each of the three levels (m/s^2). */
const REGEN_DECEL = [0, 0.6, 1.3];

export function torqueAt(car: Car, rpm: number): number {
  const c = car.torqueCurve;
  if (rpm <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (rpm <= c[i][0]) {
      const [r0, t0] = c[i - 1];
      const [r1, t1] = c[i];
      return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
    }
  }
  return c[c.length - 1][1];
}

export function tyreRadiusM(car: Car): number {
  const { widthMm, aspect, rimIn } = car.tyre;
  return ((rimIn * 25.4) / 2 + widthMm * (aspect / 100)) / 1000 * car.tyreRollingFactor;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const approach = (v: number, target: number, tau: number, dt: number) => v + (target - v) * (1 - Math.exp(-dt / tau));

export class Powertrain {
  car: Car;
  state: EngineState = 'off';
  selector: Selector = 'N';
  mode: DriveMode;
  /** Test aid: hold this engine speed in neutral (used by the rev slider and sweep). */
  rpmHold: number | null = null;

  rpm = 0; // engine speed; the electric car's rear motor speed
  speed = 0; // m/s
  gear = 1; // 1-based
  boost = 0; // 0..1
  load = 0; // 0..1, what the sound hears
  throttle = 0; // effective pedal after governor and blips
  limiter = false;
  accel = 0; // m/s^2, for the g-meter
  torqueOut = 0; // Nm being delivered, for the gauges
  shiftCut = false;
  launchArmed = false;
  launching = false;
  braking = 0;
  runTime = 0; // since the car was started
  warmth = 0; // 0 cold .. 1 warm
  // the electric side
  engineOn = false; // a hybrid can be driving with its engine stopped
  motorRpm = 0;
  motorKw = 0; // positive drives, negative recuperates
  engineKw = 0;
  soc = 0.8; // battery, 0..1
  regen = 1; // electric car recuperation level, 0..2
  exhaustOpen = false; // the R8's exhaust button
  /** Launch-control rpm you picked; null means the car's own. */
  launchSetting: number | null = null;
  cruiseOn = false;
  cruiseTarget: number | null = null; // m/s, remembered after cancelling so it can be resumed
  pedalInput = 0; // what your foot is doing, without cruise control
  // event counters, so the audio layer never misses a short event
  events = { start: 0, stop: 0, upshift: 0, downshift: 0, release: 0, engine: 0 };

  private stateTime = 0;
  private shiftTime = 0;
  private shiftDuration = 0;
  private shiftFrom = 0;
  private sinceShift = 10;
  private limiterClock = 0;
  private lastThrottle = 0;
  private demand = 0; // remembers recent pedal use so the gearbox does not upshift the moment you lift
  private releaseCooldown = 0;
  private cruisePedal = 0; // the controller's integral term
  private engineHold = 0; // hybrid: seconds the engine stays on after it is no longer needed
  private catching = 0; // hybrid: seconds left of the engine's flare as it starts
  private launchTime = 0;

  constructor(car: Car) {
    this.car = car;
    this.mode = car.startMode;
    this.soc = car.hybrid ? 0.72 : 0.82;
  }

  /** The engine speed launch control holds. */
  get launchRpm() { return this.launchSetting ?? this.car.launchRpm; }

  private canCruise() {
    return this.state === 'running' && this.selector !== 'N' && !this.launchArmed && this.speed * 3.6 >= CRUISE_MIN_KMH - 0.5;
  }

  /** Hold the speed you are doing now. */
  setCruise() {
    if (!this.canCruise()) return;
    this.cruiseTarget = this.speed;
    this.engageCruise();
  }

  /** Go back to the last set speed. */
  resumeCruise() {
    if (this.cruiseTarget !== null && this.canCruise()) this.engageCruise();
  }

  cancelCruise() { this.cruiseOn = false; }

  /** Raise or lower the set speed, in km/h. */
  adjustCruise(kmh: number) {
    if (this.cruiseTarget === null) return;
    const next = Math.round((this.cruiseTarget * 3.6) + kmh);
    this.cruiseTarget = Math.min(this.car.topSpeedKmh, Math.max(CRUISE_MIN_KMH, next)) / 3.6;
  }

  private engageCruise() {
    this.cruiseOn = true;
    this.cruisePedal = clamp(this.throttle, 0, 0.6);
  }

  /** The throttle cruise control asks for. Braking, neutral or switching off cancels it. */
  private cruise(dt: number, foot: number, brake: number) {
    if (this.cruiseOn && (brake > 0.05 || this.state !== 'running' || this.selector === 'N' || this.launchArmed)) this.cruiseOn = false;
    if (!this.cruiseOn || this.cruiseTarget === null) return 0;
    const error = this.cruiseTarget - this.speed; // m/s
    const wanted = this.cruisePedal + error * 0.32;
    // learn the steady throttle, but not while you are pressing harder yourself or it is already at a limit
    if (foot <= clamp(wanted, 0, 1) && (wanted < 1 || error < 0) && (wanted > 0 || error > 0)) {
      this.cruisePedal = clamp(this.cruisePedal + error * 0.2 * dt, 0, 1);
    }
    return clamp(wanted, 0, 1);
  }

  start() {
    if (this.state !== 'off') return;
    this.state = 'cranking';
    this.stateTime = 0;
    this.runTime = 0;
    // a hybrid is silently "ready" unless the mode wants the engine
    this.engineOn = this.car.kind === 'petrol' || (this.car.kind === 'hybrid' && (isSporty(this.mode) || this.soc < 0.15));
    this.events.start++;
  }

  stop() {
    if (this.state === 'off' || this.state === 'stopping') return;
    this.state = 'stopping';
    this.stateTime = 0;
    this.launchArmed = false;
    this.launching = false;
    this.events.stop++;
  }

  select(s: Selector) {
    if (this.car.kind === 'electric' && s === 'M') s = 'D';
    if (s === this.selector) return;
    this.selector = s;
    this.launchArmed = false;
    if (s !== 'N' && this.car.kind !== 'electric') this.gear = this.bestGearFor(this.speed);
  }

  private rpmInGear(speed: number, gear: number) {
    const wheelRps = speed / (2 * Math.PI * tyreRadiusM(this.car));
    return wheelRps * 60 * this.car.gears[gear - 1] * this.car.finalDrive;
  }

  private bestGearFor(speed: number) {
    for (let g = 1; g <= this.car.gears.length; g++) if (this.rpmInGear(speed, g) < this.car.shiftRpm * 0.58) return g;
    return this.car.gears.length;
  }

  /** Right paddle: a higher gear, or on the electric car less recuperation. */
  shiftUp() {
    if (this.car.kind === 'electric') { this.regen = Math.max(0, this.regen - 1); return; }
    if (this.selector === 'N' || this.gear >= this.car.gears.length || this.shiftTime > 0) return;
    this.beginShift(this.gear + 1, this.car.upshiftTimeS);
    this.events.upshift++;
  }

  /** Left paddle: a lower gear, or on the electric car more recuperation. */
  shiftDown() {
    if (this.car.kind === 'electric') { this.regen = Math.min(REGEN_DECEL.length - 1, this.regen + 1); return; }
    if (this.selector === 'N' || this.gear <= 1 || this.shiftTime > 0) return;
    if (this.rpmInGear(this.speed, this.gear - 1) > this.car.redlineRpm - 200) return; // over-rev protection
    this.beginShift(this.gear - 1, this.car.downshiftTimeS);
    this.events.downshift++;
  }

  private beginShift(to: number, duration: number) {
    this.shiftFrom = this.gear;
    this.gear = to;
    this.shiftTime = duration;
    this.shiftDuration = duration;
    this.sinceShift = 0;
  }

  step(dt: number, input: Inputs) {
    const foot = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    this.pedalInput = foot;
    const pedal = Math.max(foot, this.cruise(dt, foot, brake));
    this.braking = brake;
    this.stateTime += dt;
    this.sinceShift += dt;
    this.releaseCooldown -= dt;
    if (this.state === 'running') this.runTime += dt;
    this.warmth = this.state === 'running' && this.engineOn ? Math.min(1, this.warmth + dt / 40) : Math.max(0, this.warmth - dt / 600);
    if (this.car.kind === 'electric') this.stepElectric(dt, pedal, brake);
    else this.stepEngine(dt, pedal, brake);
  }

  /** Both pedals held while standing in a sporty mode arms launch control; releasing the brake starts it. */
  private launchControl(running: boolean, standing: boolean, pedal: number, brake: number) {
    if (running && this.selector !== 'N' && isSporty(this.mode) && standing && brake > 0.5 && pedal > 0.9) this.launchArmed = true;
    if (this.launchArmed && pedal < 0.9) this.launchArmed = false;
    if (this.launchArmed && brake < 0.2) { this.launchArmed = false; this.launching = true; this.launchTime = 0; }
  }

  /** Aerodynamic drag plus rolling resistance. */
  private roadLoad() {
    const car = this.car;
    const drag = 0.5 * RHO * car.cd * car.frontalAreaM2 * this.speed * this.speed;
    return drag + (this.speed > 0.05 ? car.crr * car.massKg * G : 0);
  }

  /** Applies drive and resistance forces to the car, limited by tyre grip. */
  private move(dt: number, drive: number, resist: number, engineMass: number, brake: number, held: boolean) {
    const car = this.car;
    const standing = this.speed < 0.3;
    const wheelMass = car.massKg * 1.04; // wheels and driveline
    let accel = (drive - resist) / (wheelMass + engineMass);
    // tyre grip; launching with far more revs than the car would choose wastes some of it in wheelspin
    const over = this.launching && this.speed < 14 && car.kind !== 'electric' ? this.launchRpm - Math.max(3200, car.launchRpm + 300) : 0;
    const spin = (Math.max(0, over) / 800) * 0.07;
    accel = Math.min(accel, (car.tractionMu * (1 - spin) * car.massKg * G - resist) / wheelMass);
    if (standing && (brake > 0.05 || held)) accel = Math.min(accel, 0);
    this.speed = Math.max(0, this.speed + accel * dt);
    if (standing && brake > 0.2) this.speed = 0;
    this.accel = this.speed > 0 ? accel : 0;
  }

  private governor() {
    return clamp((this.car.topSpeedKmh + 1 - this.speed * 3.6) / 1.5, 0, 1);
  }

  // ---------------------------------------------------------------- petrol and plug-in hybrid
  private stepEngine(dt: number, pedal: number, brake: number) {
    const car = this.car;
    const hybrid = car.hybrid;
    const running = this.state === 'running';

    if (this.state === 'cranking') {
      this.rpm = approach(this.rpm, this.engineOn ? 230 : 0, 0.08, dt);
      if (this.stateTime > (this.engineOn ? 0.85 : 0.6)) { this.state = 'running'; this.stateTime = 0; }
    }
    if (this.state === 'stopping') {
      this.rpm = Math.max(0, this.rpm - (900 + this.rpm * 0.8) * dt);
      if (this.rpm <= 1 && this.stateTime > 0.3) { this.state = 'off'; this.rpm = 0; this.engineOn = false; }
    }

    const holding = running && this.rpmHold !== null && this.selector === 'N';
    const throttle = running ? (holding ? Math.max(pedal, 0.55) : pedal) : 0;
    const inGear = this.selector !== 'N';
    const standing = this.speed < 0.3;

    this.launchControl(running, standing, pedal, brake);
    if (this.launching && (pedal < 0.6 || brake > 0.3 || this.gear > 3)) this.launching = false;
    if (hybrid && running) this.engineControl(dt, pedal, holding);
    const firing = running && this.engineOn;

    // Shifting
    let torqueCut = false;
    let blip = 0;
    if (this.shiftTime > 0) {
      this.shiftTime = Math.max(0, this.shiftTime - dt);
      const p = 1 - this.shiftTime / this.shiftDuration;
      if (this.gear > this.shiftFrom) torqueCut = p < 0.55;
      else blip = p < 0.7 && firing ? 0.65 : 0;
    }
    this.shiftCut = torqueCut && throttle > 0.15 && firing;

    // Automatic shifting in D
    const sport = isSporty(this.mode);
    const fade = sport ? 0.12 : isGentle(this.mode) ? 0.8 : 0.35;
    this.demand = Math.max(pedal, this.demand - fade * dt);
    if (running && this.selector === 'D' && this.shiftTime === 0 && !this.launchArmed) {
      const [low, back] = sport ? car.shift.sport : isGentle(this.mode) ? car.shift.gentle : car.shift.normal;
      const wot = clamp((this.demand - 0.2) / 0.8, 0, 1);
      const up = low + wot * wot * (car.shiftRpm - low);
      const down = back + wot * car.shiftRpm * 0.32 + brake * (sport ? 900 : 200);
      const road = this.rpmInGear(this.speed, this.gear);
      if (road > up && this.sinceShift > 0.25 && brake < 0.1) this.shiftUp();
      else if (road < down && this.gear > 1 && this.sinceShift > 0.4 && this.rpmInGear(this.speed, this.gear - 1) < up - 500) this.shiftDown();
    }
    if (inGear && standing && this.shiftTime === 0) this.gear = 1;

    // Limiter (fuel cut with hysteresis)
    this.limiterClock -= dt;
    if (firing && this.rpm >= car.limiterRpm && throttle > 0.05) this.limiterClock = 0.055;
    this.limiter = this.limiterClock > 0;

    // Turbo
    let spooled = 1;
    if (car.turbo) {
      const t = car.turbo;
      const range = clamp((this.rpm - t.fromRpm) / (t.fullRpm - t.fromRpm), 0, 1);
      const target = firing ? throttle * range : 0;
      const spooling = target > this.boost;
      this.boost = approach(this.boost, target, spooling ? t.spoolS - 0.6 * t.spoolS * clamp((this.rpm - 2000) / 3000, 0, 1) : 0.09, dt);
      // how much boost can be built against the brake depends on the launch speed you chose
      if (this.launchArmed) {
        const from = t.fromRpm * 0.6;
        this.boost = approach(this.boost, 0.85 * clamp((this.launchRpm - from) / (t.fullRpm - from), 0.1, 1), 0.3, dt);
      }
      if (firing && this.lastThrottle - pedal > 0 && pedal < 0.25 && this.boost > 0.35 && this.releaseCooldown <= 0) {
        this.events.release++;
        this.releaseCooldown = 0.7;
      }
      // once spooled, torque equals the curve; before that it lags
      spooled = target > 0.02 ? clamp(this.boost / target, 0, 1) : 1;
    }
    this.lastThrottle = pedal;
    const boostFactor = car.turbo ? 0.45 + 0.55 * spooled : 1;

    const idle = car.idleRpm + (car.coldIdleRpm - car.idleRpm) * (1 - this.warmth) * Math.exp(-this.runTime / 60);
    const ratio = car.gears[this.gear - 1] * car.finalDrive;
    const road = inGear ? this.rpmInGear(this.speed, this.gear) : 0;
    const cut = torqueCut || this.limiter ? 0 : 1;

    // Torque into the gearbox: engine, and on the hybrid the motor beside it
    const engineFull = firing ? torqueAt(car, this.rpm) * boostFactor : 0;
    let engineTq = engineFull * throttle;
    let motorTq = 0;
    const inputOmega = (Math.max(road, car.idleRpm) * Math.PI) / 30;
    if (hybrid && running) {
      const motorFull = this.soc > 0.04 ? Math.min(hybrid.torqueNm, (hybrid.peakKw * 1000) / inputOmega) : 0;
      if (!firing) motorTq = motorFull * clamp(throttle / 0.7, 0, 1);
      else {
        const cap = Math.min(hybrid.systemNm, (hybrid.systemKw * 1000) / Math.max((this.rpm * Math.PI) / 30, 1));
        const k = Math.min(1, cap / Math.max(engineFull + motorFull, 1));
        engineTq = engineFull * throttle * k;
        motorTq = motorFull * throttle * k;
      }
    }

    // Vehicle forces
    const radius = tyreRadiusM(car);
    let drive = 0;
    let engineBrake = 0;
    const engaged = inGear && (running || this.state === 'stopping');
    // at walking pace the brake wins over the throttle, so you can always stop and arm launch control
    if (engaged && running && !this.launchArmed && !(brake > 0.5 && this.speed < 2.5)) {
      const turning = firing ? this.rpm : Math.max(this.motorRpm, 1);
      const slip = clamp(1 - road / Math.max(turning, 1) / 0.85, 0, 1);
      const converter = 1 + (car.converterStallRatio - 1) * slip;
      drive = ((engineTq + motorTq) * converter * this.governor() * cut * ratio * car.drivelineEfficiency) / radius;
      // creep
      if (pedal < 0.02 && brake < 0.05 && this.speed < 1.8) drive += 1500 * (1 - this.speed / 1.8);
      if (pedal < 0.05 && this.speed > 3 && firing) engineBrake = ((35 + this.rpm * 0.02) * ratio) / radius;
    }
    const brakeForce = brake * 1.15 * car.massKg * G;
    let recover = 0; // kW going back into the battery
    let regenForce = 0;
    if (hybrid && running && inGear && pedal < 0.05 && this.speed > 2.5 && this.soc < 0.98) {
      const coast = Math.min(18, (18 * this.speed) / 14);
      regenForce = (coast * 1000) / this.speed;
      recover = coast + Math.min(hybrid.regenKw - coast, (brakeForce * this.speed) / 1000);
    }
    const resist = this.roadLoad() + engineBrake + regenForce + (this.speed > 0.01 ? brakeForce : 0);
    const engineMass = engaged ? (car.engineInertia * ratio * ratio) / (radius * radius) : 0;
    this.move(dt, drive, resist, engineMass, brake, this.launchArmed);

    const delivering = running && !torqueCut && !this.limiter;
    this.torqueOut = delivering ? engineTq + motorTq : 0;
    this.engineKw = delivering && firing ? (engineTq * this.rpm * Math.PI) / 30 / 1000 : 0;
    this.motorKw = recover > 0 ? -recover : delivering && inGear ? (motorTq * inputOmega) / 1000 : 0;

    if (hybrid) {
      const charging = firing && isSporty(this.mode) && this.soc < 0.9 ? 25 : 0;
      this.soc = clamp(this.soc - ((this.motorKw - charging) * dt) / (hybrid.batteryKwh * 3600), 0, 1);
    }

    // Engine speed
    if (running) {
      const coupled = inGear && !this.launchArmed;
      if (hybrid && !this.engineOn) {
        this.rpm = approach(this.rpm, 0, 0.14, dt);
      } else if (coupled) {
        // torque converter slip (or clutch slip) below the stall speed, locked above it
        const stall = this.launching ? this.launchRpm : idle + pedal * 1300;
        let target = Math.max(road, idle);
        if (road < stall && pedal > 0.02) target = Math.max(target, stall + (road / Math.max(stall, 1)) * 350);
        if (this.limiter) target = car.limiterRpm - 260;
        const tau = this.catching > 0 ? 0.07 : this.shiftTime > 0 ? this.shiftDuration / 3 : road >= stall ? 0.025 : 0.16;
        this.rpm = approach(this.rpm, Math.min(target, car.limiterRpm + 60), tau, dt);
      } else if (holding) {
        this.rpm = approach(this.rpm, this.rpmHold!, 0.08, dt);
      } else {
        // free revving: neutral, or held on the brake for launch control
        const wanted = this.launchArmed ? this.launchRpm : idle + throttle * (car.limiterRpm + 500 - idle);
        const effective = Math.max(throttle, blip);
        if (this.limiter) this.rpm -= 4000 * dt;
        else if (this.rpm < idle - 5 && effective < 0.02) this.rpm = approach(this.rpm, idle, 0.18, dt);
        else if (wanted > this.rpm && effective > 0.01) {
          const rate = (1200 + effective * 7800 * (0.6 + 0.4 * clamp(this.rpm / 3000, 0, 1))) * car.revRate;
          this.rpm = Math.min(wanted, this.rpm + rate * dt);
        } else {
          const rate = (700 + this.rpm * 0.55) * car.revRate;
          this.rpm = Math.max(Math.max(wanted, idle), this.rpm - rate * dt);
        }
      }
      // start-up flare
      if (!hybrid && this.runTime < 0.55 && !inGear && !holding) this.rpm = approach(this.rpm, car.coldIdleRpm + 600, 0.09, dt);
    }
    this.catching = Math.max(0, this.catching - dt);
    this.motorRpm = hybrid && running && inGear ? Math.max(road, pedal > 0.02 && !this.launchArmed ? 500 * pedal : 0) : 0;

    this.throttle = Math.max(throttle, blip);
    const cutNow = torqueCut || this.limiter;
    const loadTarget = !firing || cutNow ? 0 : inGear && !this.launchArmed
      ? Math.max(throttle, blip)
      : blip || clamp(throttle * 0.75 + (this.launchArmed ? 0.25 : 0), 0, 1);
    this.load = approach(this.load, loadTarget, cutNow ? 0.008 : 0.03, dt);
  }

  /** Plug-in hybrid: when the petrol engine runs. A modelled strategy, not Audi's. */
  private engineControl(dt: number, pedal: number, holding: boolean) {
    const h = this.car.hybrid!;
    const kmh = this.speed * 3.6;
    const need = holding || this.launchArmed || isSporty(this.mode) || kmh > h.electricTopKmh || this.soc < 0.12
      || pedal > (this.selector === 'N' ? 0.25 : this.mode === 'comfort' ? 0.85 : 0.72);
    if (need) {
      this.engineHold = 4;
      if (!this.engineOn) {
        this.engineOn = true;
        this.catching = 0.35;
        this.events.engine++;
      }
    } else {
      this.engineHold -= dt;
      if (this.engineOn && this.engineHold <= 0 && kmh < h.electricTopKmh - 10 && this.soc > 0.16) this.engineOn = false;
    }
  }

  // ---------------------------------------------------------------- electric
  private stepElectric(dt: number, pedal: number, brake: number) {
    const car = this.car;
    const e = car.electric!;
    if (this.state === 'cranking' && this.stateTime > 0.9) { this.state = 'running'; this.stateTime = 0; }
    if (this.state === 'stopping' && this.stateTime > 0.5) { this.state = 'off'; }
    const running = this.state === 'running';
    const inGear = this.selector !== 'N';
    const standing = this.speed < 0.3;
    const sport = isSporty(this.mode);
    const kmh = this.speed * 3.6;

    this.launchControl(running, standing, pedal, brake);
    if (this.launching) {
      this.launchTime += dt;
      if (pedal < 0.6 || brake > 0.3 || this.launchTime > 12) this.launching = false;
    }

    // The rear gearbox: first for hard pull-aways, second otherwise
    const kickdown = pedal > 0.92;
    if (this.shiftTime > 0) this.shiftTime = Math.max(0, this.shiftTime - dt);
    else if (standing) this.gear = sport || kickdown ? 1 : 2;
    else if (this.gear === 1 && kmh >= e.rearShiftKmh) { this.beginShift(2, car.upshiftTimeS); this.events.upshift++; }
    else if (this.gear === 2 && (sport || kickdown) && pedal > 0.5 && kmh < e.rearShiftKmh - 30 && this.sinceShift > 1) {
      this.beginShift(1, car.downshiftTimeS);
      this.events.downshift++;
    }
    this.shiftCut = this.shiftTime > 0;

    const radius = tyreRadiusM(car);
    const wheelRps = this.speed / (2 * Math.PI * radius);
    const frontRpm = wheelRps * 60 * e.frontRatio;
    const rearRpm = wheelRps * 60 * car.gears[this.gear - 1];
    const limitKw = this.launching ? e.launchKw : sport ? e.boostKw : this.mode === 'efficiency' ? e.powerKw * 0.65 : e.powerKw;
    const share = e.frontNm / (e.frontNm + e.rearNm);
    const motor = (nm: number, kw: number, rpm: number) => (rpm >= e.motorMaxRpm ? 0 : Math.min(nm, (kw * 1000) / Math.max((rpm * Math.PI) / 30, 1)));
    const reach = this.launching ? 1 : 0.82; // full motor torque is kept for launch control
    const frontTq = motor(e.frontNm * reach, limitKw * share, frontRpm);
    const rearTq = motor(e.rearNm * reach, limitKw * (1 - share), rearRpm);

    const shaped = this.mode === 'efficiency' ? pedal ** 1.4 : pedal;
    const throttle = running && inGear && !this.launchArmed ? shaped : 0;
    let drive = ((frontTq * e.frontRatio + (this.shiftTime > 0 ? 0 : rearTq * car.gears[this.gear - 1])) * throttle * this.governor() * car.drivelineEfficiency) / radius;
    if (running && inGear && pedal < 0.02 && brake < 0.05 && this.speed < 1.5) drive += 1200 * (1 - this.speed / 1.5); // creep
    if (brake > 0.5 && this.speed < 2.5) drive = 0; // at walking pace the brake wins

    const brakeForce = brake * 1.15 * car.massKg * G;
    const lifted = running && inGear && pedal < 0.05 && this.speed > 2.5;
    const regenForce = lifted ? REGEN_DECEL[this.regen] * car.massKg * Math.min(1, (this.speed - 2.5) / 4) : 0;
    const resist = this.roadLoad() + regenForce + (this.speed > 0.01 ? brakeForce : 0);
    this.move(dt, drive, resist, 0, brake, this.launchArmed);

    const braking = running && this.speed > 2.5 ? Math.min(brakeForce, 0.35 * car.massKg * G) : 0;
    const recover = Math.min(e.regenKw, ((regenForce + braking) * this.speed) / 1000);
    this.motorKw = drive > 0 && throttle > 0 ? (drive * this.speed) / car.drivelineEfficiency / 1000 : -recover;
    this.torqueOut = (frontTq + rearTq) * throttle;
    this.engineKw = 0;
    this.engineOn = false;
    this.soc = clamp(this.soc - (this.motorKw * dt) / (e.batteryKwh * 3600), 0, 1);
    this.rpm = running ? rearRpm : approach(this.rpm, 0, 0.1, dt);
    this.motorRpm = this.rpm;
    this.limiter = false;
    this.boost = 0;
    this.throttle = running ? pedal : 0;
    const effort = this.motorKw >= 0
      ? Math.max(throttle * (this.shiftTime > 0 ? 0.3 : 1), Math.min(1, this.motorKw / e.powerKw))
      : Math.min(1, -this.motorKw / 220);
    this.load = approach(this.load, running ? effort : 0, 0.04, dt);
  }

  get speedKmh() { return this.speed * 3.6; }
}

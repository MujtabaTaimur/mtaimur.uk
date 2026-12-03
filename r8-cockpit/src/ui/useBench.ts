import { useCallback, useEffect, useRef, useState } from 'react';
import type { Car, DriveMode } from '../cars/types.ts';
import { engine } from '../audio/audio.ts';
import { Powertrain, KMH_62MPH, LAUNCH_CHOICES, isSporty, type Selector } from '../sim/powertrain.ts';
import { cabin as cabinState } from '../three/state.ts';

const STEP = 1 / 240;

export interface Snapshot {
  state: Powertrain['state']; selector: Selector; mode: DriveMode; gear: number;
  needleRpm: number; speedKmh: number; boost: number; throttle: number; brake: number;
  limiter: boolean; launch: boolean; timer: number | null; best: number | null;
  cruise: boolean; cruiseKmh: number | null; launchRpm: number; launchSetting: number | null;
  engineOn: boolean; motorKw: number; engineKw: number; soc: number; regen: number; exhaustOpen: boolean;
  sweeping: boolean; hold: number | null; cabin: boolean; volume: number;
}

/** Runs one car: keyboard, gamepad and touch into the physics, and the physics into the sound. */
export function useBench(car: Car, uiHz = 60) {
  const [sim] = useState(() => new Powertrain(car));
  const audio = engine;
  const keys = useRef(new Set<string>()).current;
  const touch = useRef({ throttle: 0, brake: 0 }).current;
  const pedals = useRef({ throttle: 0, brake: 0 }).current;
  const cabin = useRef(true);
  const sweep = useRef<number | null>(null); // seconds into the sweep
  const timer = useRef({ running: false, t: 0, shown: null as number | null, best: null as number | null });
  const history = useRef<[number, number][]>([]); // [time, rpm] so the needle matches what is heard
  const padButtons = useRef<boolean[]>([]);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [live] = useState(() => ({ rpm: 0, timer: null as number | null, best: null as number | null })); // read every frame by the 3D view
  const enabled = useRef(true); // false while the car is not on screen: its keys must not act
  const lastUi = useRef(0);

  const cancelSweep = useCallback(() => { sweep.current = null; sim.rpmHold = null; }, [sim]);

  const [actions] = useState(() => ({
    async power() {
      await audio.resume();
      if (sim.state === 'off') sim.start();
      else { sweep.current = null; sim.rpmHold = null; sim.stop(); }
    },
    select(s: Selector) { if (sim.speed > 1 && s === 'N') { sim.select('N'); return; } sweep.current = null; sim.rpmHold = null; sim.select(s); },
    up() { if (sim.selector === 'D' && car.kind !== 'electric') sim.select('M'); sim.shiftUp(); },
    down() { if (sim.selector === 'D' && car.kind !== 'electric') sim.select('M'); sim.shiftDown(); },
    mode(m: DriveMode) { sim.mode = m; },
    nextMode() { const at = car.modes.findIndex((m) => m.id === sim.mode); sim.mode = car.modes[(at + 1) % car.modes.length].id; },
    cabin(v: boolean) { cabin.current = v; },
    volume(v: number) { audio.setVolume(v); },
    hold(v: number | null) { sweep.current = null; sim.rpmHold = v; },
    /** Petrol and hybrid: idle to the limiter in neutral. Electric: a full-throttle run and a lift. */
    async sweep() {
      await audio.resume();
      if (sweep.current !== null) { sweep.current = null; sim.rpmHold = null; return; }
      if (sim.state === 'off') sim.start();
      if (sim.speed > 0.5) return;
      if (car.kind === 'hybrid' && !isSporty(sim.mode)) sim.mode = 'dynamic'; // so the engine runs
      sim.select(car.kind === 'electric' ? 'D' : 'N');
      sweep.current = -1.5;
    },
    touch(which: 'throttle' | 'brake', v: number) { touch[which] = v; },
    /** Cruise control: set the present speed, or cancel. */
    cruise() { if (sim.cruiseOn) sim.cancelCruise(); else sim.setCruise(); },
    resume() { sim.resumeCruise(); },
    /** One step up or down, 5 in whichever unit is shown. */
    cruiseStep(direction: 1 | -1) { sim.adjustCruise(direction * (cabinState.unit === 'mph' ? 5 * 1.609344 : 5)); },
    launchRpm(v: number | null) { sim.launchSetting = v; },
  }));

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !enabled.current) return;
      const k = e.key.toLowerCase();
      if (['w', 's', 'arrowup', 'arrowdown', 'shift', ' '].includes(k)) { keys.add(k); e.preventDefault(); }
      if (e.repeat) return;
      if (k === 'enter') { e.preventDefault(); void actions.power(); }
      if (k === 'q') actions.down();
      if (k === 'e') actions.up();
      if (k === 'n' || k === 'd' || k === 'm') actions.select(k.toUpperCase() as Selector);
      if (k === 'c') actions.nextMode();
      if (k === 'x') actions.cruise();
      if (k === 'z') actions.resume();
      if (k === '[') actions.cruiseStep(-1);
      if (k === ']') actions.cruiseStep(1);
      if (car.kind !== 'electric' && k >= '0' && k <= '4' && k.length === 1) actions.launchRpm(LAUNCH_CHOICES[+k]);
    };
    const up = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    const release = () => { keys.clear(); touch.throttle = 0; touch.brake = 0; };
    const visibility = () => {
      if (document.hidden) { release(); void audio.ctx?.suspend(); }
      else if (audio.ctx) void audio.ctx.resume();
    };
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', release);
    document.addEventListener('visibilitychange', visibility);

    let raf = 0, last = performance.now(), acc = 0, clock = 0;
    const frame = (now: number) => {
      const elapsed = Math.min(0.25, Math.max(0, (now - last) / 1000));
      last = now;
      acc += elapsed;

      const pad = enabled.current ? navigator.getGamepads?.().find((g) => g) : null;
      let padThrottle = 0, padBrake = 0;
      if (pad) {
        padThrottle = pad.buttons[7]?.value ?? 0;
        padBrake = pad.buttons[6]?.value ?? 0;
        const pressed = (i: number) => pad.buttons[i]?.pressed && !padButtons.current[i];
        if (pressed(9)) void actions.power();
        if (pressed(4)) actions.down();
        if (pressed(5)) actions.up();
        if (pressed(3)) actions.nextMode();
        if (pressed(12)) actions.select('D');
        if (pressed(13)) actions.select('N');
        if (pressed(0)) actions.cruise();
        if (pressed(2)) actions.resume();
        padButtons.current = pad.buttons.map((b) => b.pressed);
      }

      const gentle = keys.has('shift') ? 0.35 : 1;
      const keyThrottle = keys.has('w') || keys.has('arrowup') ? gentle : 0;
      const keyBrake = keys.has('s') || keys.has('arrowdown') || keys.has(' ') ? 1 : 0;
      const ramp = (v: number, target: number, up: number, dn: number) =>
        target > v ? Math.min(target, v + up * elapsed) : Math.max(target, v - dn * elapsed);
      pedals.throttle = ramp(pedals.throttle, Math.max(keyThrottle, padThrottle, touch.throttle), 7, 10);
      pedals.brake = ramp(pedals.brake, Math.max(keyBrake, padBrake, touch.brake), 7, 10);
      if ((pedals.throttle > 0.05 || pedals.brake > 0.05) && (sweep.current !== null || sim.rpmHold !== null)) cancelSweep();

      while (acc >= STEP) {
        acc -= STEP;
        clock += STEP;
        let input = pedals;
        // the electric car's test run is held on the brake until it starts, so it does not creep away first
        if (sweep.current !== null && car.kind === 'electric') input = { throttle: 0, brake: 1 };
        if (sweep.current !== null && sim.state === 'running' && sim.runTime > 1) {
          sweep.current += STEP;
          const s = sweep.current;
          if (car.kind === 'electric') {
            // 14 s of full throttle, then lift to hear recuperation, then brake
            input = { throttle: s >= 0 && s < 14 ? 1 : 0, brake: s < 0 ? 1 : s > 17 ? 0.6 : 0 };
            if (s > 22) sweep.current = null;
          } else if (s >= 13.5) cancelSweep();
          // 1.5 s idle, 12 s climb, 1.5 s on the limiter, then lift off
          else if (s >= 0) sim.rpmHold = s < 12 ? car.idleRpm + (car.limiterRpm - car.idleRpm) * (s / 12) : car.limiterRpm + 40;
        }
        sim.step(STEP, input);

        const t = timer.current;
        if (sim.speed < 0.05) { t.running = false; t.t = 0; }
        // a sprint begins when you put your foot down from (nearly) standing; creeping alone does not count
        else if (!t.running && t.t === 0 && sim.speedKmh < 3 && sim.pedalInput > 0.5) t.running = true;
        if (t.running) {
          t.t += STEP;
          if (sim.speedKmh >= KMH_62MPH) { t.running = false; t.shown = t.t; t.best = Math.min(t.best ?? Infinity, t.t); }
          else if (t.t > 30) t.running = false;
        }
      }
      audio.update(sim, cabin.current);

      const h = history.current;
      h.push([clock, sim.rpm]);
      const heard = clock - audio.latency;
      while (h.length > 2 && h[1][0] <= heard) h.shift();
      live.rpm = h[0][1];
      live.timer = timer.current.shown;
      live.best = timer.current.best;
      if (now - lastUi.current >= 1000 / uiHz - 2) {
        lastUi.current = now;
        setSnap({
          state: sim.state, selector: sim.selector, mode: sim.mode, gear: sim.gear,
          needleRpm: h[0][1], speedKmh: sim.speedKmh, boost: sim.boost, throttle: sim.throttle, brake: sim.braking,
          limiter: sim.limiter, launch: sim.launchArmed, timer: timer.current.shown, best: timer.current.best,
          cruise: sim.cruiseOn, cruiseKmh: sim.cruiseTarget === null ? null : sim.cruiseTarget * 3.6, launchRpm: sim.launchRpm, launchSetting: sim.launchSetting,
          engineOn: sim.engineOn, motorKw: sim.motorKw, engineKw: sim.engineKw, soc: sim.soc, regen: sim.regen, exhaustOpen: sim.exhaustOpen,
          sweeping: sweep.current !== null, hold: sim.rpmHold, cabin: cabin.current, volume: audio.volume,
        });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', visibility);
      audio.silence(sim); // changing car: stop this one's sound
    };
  }, [actions, audio, cancelSweep, car, keys, live, pedals, sim, touch, uiHz]);

  return { snap, actions, audio, sim, live, pedals, enabled };
}

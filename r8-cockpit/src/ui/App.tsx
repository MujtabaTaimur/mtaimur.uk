import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { CARS } from '../cars/index.ts';
import type { Car } from '../cars/types.ts';
import type { EngineAudio } from '../audio/audio.ts';
import { LAUNCH_CHOICES } from '../sim/powertrain.ts';
import { cabin as cabinState } from '../three/state.ts';
import { useBench } from './useBench.ts';

const START_ANGLE = -135, SWEEP = 270;
const point = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
};
const arc = (from: number, to: number, r: number) => {
  const [x0, y0] = point(from, r), [x1, y1] = point(to, r);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`;
};

function Tacho({ car, rpm, children }: { car: Car; rpm: number; children: ReactNode }) {
  const max = car.dialMaxRpm, per = max > 10000 ? 2000 : 1000;
  const angle = (v: number) => START_ANGLE + (Math.min(v, max) / max) * SWEEP;
  const redline = car.kind === 'electric' ? max : car.redlineRpm;
  return (
    <div className="tacho">
      <svg viewBox="0 0 400 400" role="img" aria-label={`${car.kind === 'electric' ? 'Motor' : 'Engine'} speed ${Math.round(rpm)} rpm`}>
        <path d={arc(START_ANGLE, START_ANGLE + SWEEP, 180)} className="ring" />
        {redline < max && <path d={arc(angle(redline), START_ANGLE + SWEEP, 180)} className="ring red" />}
        <path d={arc(START_ANGLE, Math.max(START_ANGLE + 0.1, angle(rpm)), 180)} className={`ring fill${rpm > redline - 600 && redline < max ? ' hot' : ''}`} />
        {Array.from({ length: (max / per) * 5 + 1 }, (_, i) => {
          const v = (i * per) / 5, major = i % 5 === 0;
          const [x0, y0] = point(angle(v), 170), [x1, y1] = point(angle(v), major ? 152 : 162);
          return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className={`tick${major ? ' major' : ''}${v >= redline && redline < max ? ' red' : ''}`} />;
        })}
        {Array.from({ length: max / per + 1 }, (_, i) => {
          const [x, y] = point(angle(i * per), 132);
          return <text key={i} x={x} y={y} className={`num${i * per >= redline - 500 && redline < max ? ' red' : ''}`}>{(i * per) / 1000}</text>;
        })}
        <g transform={`rotate(${angle(rpm)} 200 200)`}><line x1="200" y1="104" x2="200" y2="24" className="needle" /></g>
      </svg>
      <div className="tacho-centre">{children}</div>
    </div>
  );
}

function Pedal({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const set = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onChange(Math.min(1, Math.max(0.05, (r.bottom - e.clientY) / (r.height * 0.85))));
  };
  return (
    <div
      className="pedal" role="slider" aria-label={label} aria-valuenow={Math.round(value * 100)}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e); }}
      onPointerUp={() => onChange(0)} onPointerCancel={() => onChange(0)} onLostPointerCapture={() => onChange(0)}
    >
      <i style={{ height: `${value * 100}%` }} />
      <span>{label}</span>
    </div>
  );
}

function Spectrum({ audio, top }: { audio: EngineAudio; top: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, g = canvas.getContext('2d')!;
    const data = new Uint8Array(4096);
    let raf = 0;
    // scrolling spectrogram: a smooth sweep shows as unbroken rising lines
    const draw = () => {
      const hz = audio.spectrum(data);
      if (hz && audio.ctx?.state === 'running') {
        g.drawImage(canvas, -2, 0);
        for (let y = 0; y < canvas.height; y++) {
          const v = data[Math.round(((canvas.height - y) / canvas.height) * top / hz)] / 255;
          g.fillStyle = `rgb(${Math.min(255, v * v * 380)},${v * v * v * 220},${v * 50})`;
          g.fillRect(canvas.width - 2, y, 2, 1);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [audio, top]);
  return <canvas ref={ref} width={900} height={110} className="spectrum" aria-label="Live spectrum of the sound" />;
}

function Segmented<T extends string>({ label, options, value, onPick }: { label: string; options: [T, string][]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      <small>{label}</small>
      <div>{options.map(([v, text]) => <button key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={(e) => { onPick(v); e.currentTarget.blur(); }}>{text}</button>)}</div>
    </div>
  );
}

function Bench({ car }: { car: Car }) {
  const { snap, actions, audio, sim } = useBench(car);
  const [unit, setUnit] = useState<'mph' | 'kmh'>(cabinState.unit);
  if (!snap) return null;
  cabinState.unit = unit; // the cruise buttons step in the unit shown
  const electric = car.kind === 'electric';
  const speed = unit === 'mph' ? snap.speedKmh / 1.609344 : snap.speedKmh;
  const setSpeed = snap.cruiseKmh === null ? null : Math.round(unit === 'mph' ? snap.cruiseKmh / 1.609344 : snap.cruiseKmh);
  const on = snap.state !== 'off';
  const status = snap.launch ? `Launch control armed${electric ? '' : ` at ${snap.launchRpm} rpm`}: release the brake` : snap.limiter ? 'Rev limiter'
    : snap.state === 'cranking' ? 'Starting' : snap.state === 'stopping' ? 'Shutting down' : !on ? 'Off'
    : snap.cruise ? `Cruise control: ${setSpeed}`
    : car.kind === 'hybrid' ? (snap.engineOn ? 'Petrol and electric' : 'Electric only: the engine starts when needed') : electric ? 'Ready' : 'Running';

  return (
    <main>
      <header>
        <div>
          <h1>{car.name}</h1>
          <p>Sound bench</p>
        </div>
      </header>

      <section className="controls">
        <a href="#" onClick={() => setTimeout(() => location.reload())}>← Cockpit</a>
      </section>

      <section className="cluster">
        <Pedal label="Brake" value={snap.brake} onChange={(v) => actions.touch('brake', v)} />
        <Tacho car={car} rpm={snap.needleRpm}>
          <div className="gear">{snap.selector === 'N' ? 'N' : electric ? 'D' : `${snap.selector}${snap.gear}`}</div>
          <div className="speed">{Math.round(speed)}</div>
          <button className="unit" onClick={() => setUnit(unit === 'mph' ? 'kmh' : 'mph')}>{unit === 'mph' ? 'mph' : 'km/h'} ⇄</button>
          <div className="rpm">{Math.round(snap.needleRpm / 10) * 10} {electric ? 'motor rpm' : 'rpm'}</div>
        </Tacho>
        <Pedal label={electric ? 'Accelerator' : 'Throttle'} value={snap.throttle} onChange={(v) => actions.touch('throttle', v)} />
      </section>

      <div className={`status${snap.launch || snap.limiter ? ' alert' : ''}`} aria-live="polite">{status}</div>
      <div className="readouts">
        {car.turbo && <span>Boost <b><i style={{ width: `${snap.boost * 100}%` }} /></b></span>}
        {car.kind !== 'petrol' && <span>Motor <strong>{Math.round(snap.motorKw)} kW</strong> · battery {Math.round(snap.soc * 100)}%</span>}
        <span>{unit === 'mph' ? '0–62 mph' : '0–100 km/h'} <strong>{snap.timer ? `${snap.timer.toFixed(2)} s` : '—'}</strong>{snap.best ? ` best ${snap.best.toFixed(2)}` : ''} (published {car.zeroTo100s})</span>
      </div>

      <section className="controls">
        <button className={`start${on ? ' running' : ''}`} onClick={(e) => { void actions.power(); e.currentTarget.blur(); }}>{on ? 'Stop' : 'Start'}</button>
        <Segmented label="Gearbox" value={snap.selector} onPick={actions.select} options={electric ? [['N', 'N'], ['D', 'D']] : [['N', 'N'], ['D', 'D'], ['M', 'M']]} />
        <div className="segmented"><small>{electric ? 'Recuperation' : 'Paddles'}</small><div>
          <button onClick={electric ? actions.up : actions.down} aria-label={electric ? 'Less recuperation' : 'Shift down'}>−</button>
          <button onClick={electric ? actions.down : actions.up} aria-label={electric ? 'More recuperation' : 'Shift up'}>+</button>
        </div></div>
        <Segmented label="Drive mode" value={snap.mode} onPick={actions.mode} options={car.modes.map((m) => [m.id, m.label])} />
        <Segmented label="Listen from" value={snap.cabin ? 'in' : 'out'} onPick={(v) => actions.cabin(v === 'in')} options={[['in', 'Cabin'], ['out', 'Outside']]} />
        <label className="range"><small>Volume</small><input type="range" min="0" max="1" step="0.01" value={snap.volume} onChange={(e) => actions.volume(+e.target.value)} /></label>
        {!electric && <Segmented label="Launch rpm" value={String(snap.launchSetting)} onPick={(v) => actions.launchRpm(v === 'null' ? null : +v)}
          options={LAUNCH_CHOICES.map((v) => [String(v), v === null ? `${car.launchRpm}` : `${v}`])} />}
        <div className="segmented"><small>Cruise control</small><div>
          <button className={snap.cruise ? 'on' : ''} onClick={(e) => { actions.cruise(); e.currentTarget.blur(); }}>{snap.cruise ? `On ${setSpeed}` : 'Set'}</button>
          <button onClick={actions.resume} disabled={snap.cruise || setSpeed === null}>Resume</button>
          <button onClick={() => actions.cruiseStep(-1)} disabled={setSpeed === null} aria-label="Cruise down 5">−5</button>
          <button onClick={() => actions.cruiseStep(1)} disabled={setSpeed === null} aria-label="Cruise up 5">+5</button>
        </div></div>
        {car.id === 'r8' && <button className={snap.exhaustOpen ? 'primary' : ''} onClick={() => { sim.exhaustOpen = !sim.exhaustOpen; }}>Exhaust {snap.exhaustOpen ? 'open' : 'normal'}</button>}
      </section>

      <section className="test">
        <button className="primary" onClick={(e) => { void actions.sweep(); e.currentTarget.blur(); }}>{snap.sweeping ? 'Stop' : electric ? 'Play a full-throttle run' : 'Play idle → redline sweep'}</button>
        {!electric && (
          <>
            <label className="range">
              <small>Hold rpm in neutral {snap.hold !== null ? `· ${Math.round(snap.hold)}` : ''}</small>
              <input type="range" min={car.idleRpm} max={car.limiterRpm + 40} step="1" value={snap.hold ?? car.idleRpm}
                disabled={snap.state !== 'running' || snap.selector !== 'N'} onChange={(e) => actions.hold(+e.target.value)} />
            </label>
            <button disabled={snap.hold === null} onClick={() => actions.hold(null)}>Release</button>
          </>
        )}
      </section>

      <Spectrum audio={audio} top={car.sound === 'v10' || car.sound === 'ev' ? 2400 : 1200} />

      <section className="help">
        <p><kbd>Enter</kbd> start/stop · <kbd>W</kbd>/<kbd>↑</kbd> {electric ? 'accelerator' : 'throttle'} (<kbd>Shift</kbd> for part) · <kbd>S</kbd>/<kbd>↓</kbd> brake · <kbd>Q</kbd>/<kbd>E</kbd> {electric ? 'recuperation' : 'paddles'} · <kbd>N</kbd> <kbd>D</kbd> {!electric && <kbd>M</kbd>} gearbox · <kbd>C</kbd> drive mode</p>
        <p>Gamepad: triggers are pedals, bumpers {electric ? 'set recuperation' : 'shift'}, Start button starts. Touch: drag up on a pedal.</p>
        <p>Launch control: a sporty mode and D, hold brake and full throttle, then release the brake.{!electric && <> <kbd>1</kbd>–<kbd>4</kbd> hold 1000–4000 rpm, <kbd>0</kbd> the car’s own.</>}</p>
        <p>Cruise control: <kbd>X</kbd> set or cancel · <kbd>[</kbd> <kbd>]</kbd> change by 5 · <kbd>Z</kbd> resume · braking cancels.</p>
        <details>
          <summary>Figures</summary>
          {car.facts.map((p) => <p key={p}>{p}</p>)}
        </details>
      </section>
    </main>
  );
}

/** The sound bench (#bench). */
export function App() {
  return <Bench car={CARS[0]} />;
}

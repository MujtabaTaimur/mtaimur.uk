import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as PE } from 'react';
import { CARS, carById } from '../cars/index.ts';
import type { Car, CarId, DriveMode } from '../cars/types.ts';
import { CockpitView, aim, homeView, newView } from '../photo/CockpitView.tsx';
import { COCKPITS, placedHotspots, type Cockpit } from '../photo/cockpits/index.ts';
import { LAUNCH_CHOICES } from '../sim/powertrain.ts';
import { cabin, resetCabinFor, setMode, type CabinActions } from '../three/state.ts';
import { useBench } from '../ui/useBench.ts';
import './experience.css';

function Hold({ label, className, onChange }: { label: string; className: string; onChange(v: number): void }) {
  // press harder by sliding up
  const set = (e: PE<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onChange(Math.min(1, Math.max(0.15, (r.bottom - e.clientY) / (r.height * 0.8))));
  };
  return (
    <button
      className={`pedal-pad ${className}`} aria-label={label}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e); }}
      onLostPointerCapture={() => onChange(0)}
      onContextMenu={(e) => e.preventDefault()}
    >{label}</button>
  );
}

/** One car: its simulation, its cockpit and its controls. Remounted when another car is chosen. */
function Drive({ car, cockpit: seated, active, onReady, onExit }: { car: Car; cockpit: Cockpit; active: boolean; onReady(): void; onExit(): void }) {
  const [whole, setWhole] = useState(false); // looking at the wider picture of the cabin, where there is one
  const cockpit = whole && seated.wide ? seated.wide : seated;
  const { snap, actions, sim, live, enabled } = useBench(car, 15);
  const view = useMemo(() => newView(cockpit.layout), [cockpit]);
  const hotspots = useMemo(() => placedHotspots(cockpit), [cockpit]);
  const markers = useRef<(HTMLButtonElement | null)[]>([]);
  const [spot, setSpot] = useState<number | null>(null);
  const [spots, setSpots] = useState(true);
  const [panel, setPanel] = useState<'info' | 'more' | null>(null);
  const [hover, setHover] = useState('');
  const lite = useMemo(() => matchMedia('(pointer: coarse)').matches || innerWidth < 760, []);
  const cabinActions = useMemo<CabinActions>(() => ({
    power: () => void actions.power(), up: actions.up, down: actions.down,
    select: actions.select, mode: actions.mode, touch: actions.touch,
  }), [actions]);
  const electric = car.kind === 'electric';
  const hasAmbient = cockpit.layout.ambient.length > 0;

  const resetView = useCallback(() => {
    homeView(view);
    setSpot(null);
  }, [view]);

  useEffect(() => { actions.cabin(true); }, [actions]); // start with the muffled, inside-the-car sound
  useEffect(() => { resetCabinFor(car); }, [car]);

  enabled.current = active;
  useEffect(() => {
    if (!active) return;
    resetView();
    view.now = { ...view.to, zoom: view.to.zoom * 1.18 };
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') { setPanel(null); resetView(); }
      if (k === 'r') resetView();
      if (k === 'h') setSpots((v) => !v);
      if (k === 'l') cabin.lights = ((cabin.lights + 1) % 3) as 0 | 1 | 2;
      if (k === 'u') cabin.unit = cabin.unit === 'mph' ? 'kmh' : 'mph';
      if (k === 'v') cabin.view = (cabin.view + 1) % 3;
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [active, resetView, view]);

  const open = (i: number) => {
    const h = hotspots[i];
    setSpot(i);
    setPanel(null);
    aim(view, h.aim, h.zoom);
    if (h.id === 'ambient') cabin.page = 'ambient';
    if (h.id === 'upper') cabin.page = 'monitor';
  };

  const leave = () => {
    if (sim.state !== 'off') sim.stop();
    setSpot(null);
    setPanel(null);
    setWhole(false); // you get back in at the driver's seat
    onExit();
  };

  const unitName = cabin.unit === 'mph' ? 'mph' : 'km/h';
  const inUnit = (kmh: number) => Math.round(cabin.unit === 'mph' ? kmh / 1.609344 : kmh);
  const setSpeed = !snap || snap.cruiseKmh === null ? null : inUnit(snap.cruiseKmh);
  const on = !!snap && snap.state !== 'off';
  const lc = (v: number | null) => `LC ${v ?? car.launchRpm}`;

  const line = () => {
    if (!snap) return '';
    if (snap.launch) return electric ? 'Launch armed: release brake' : `Launch armed at ${snap.launchRpm}: release brake`;
    const gear = snap.selector === 'N' ? 'N' : electric ? 'D' : snap.selector + snap.gear;
    const cruise = snap.cruise ? ` · cruise ${setSpeed}` : '';
    if (electric) return `${gear} · ${Math.round(snap.motorKw)} kW · ${Math.round(snap.soc * 100)}%${cruise}`;
    if (car.kind === 'hybrid') {
      if (on && !snap.engineOn) return `${gear} · electric ${Math.round(snap.motorKw)} kW · ${Math.round(snap.soc * 100)}%${cruise}`;
      return `${gear} · ${Math.round(snap.needleRpm / 10) * 10} rpm · e ${Math.round(snap.motorKw)} kW${cruise}`;
    }
    return `${gear} · ${Math.round(snap.needleRpm / 10) * 10} rpm${cruise}`;
  };

  return (
    <>
      <CockpitView key={whole ? 'whole' : 'seat'} cockpit={cockpit} sim={sim} live={live} actions={cabinActions} view={view} lite={lite} markers={markers} onHover={setHover} onReady={onReady} />
      {active && snap && (
        <>
          <div className={`markers${spots ? '' : ' off'}`}>
            {hotspots.map((h, i) => (
              <button key={h.id} ref={(el) => { markers.current[i] = el; }} className={spot === i ? 'on' : ''} aria-label={h.title} title={h.title} onClick={() => open(i)}><span>+</span></button>
            ))}
          </div>

          <header className="bar top">
            <button onClick={leave}>← Back</button>
            <div className="title">{car.name} · {car.badge}</div>
            {spot !== null || snap.state === 'off' ? null : <button onClick={resetView}>Reset view</button>}
            {seated.wide && <button onClick={() => { setSpot(null); setPanel(null); setHover(''); setWhole(!whole); }}>{whole ? 'Driver’s seat' : 'Whole cabin'}</button>}
            <button onClick={() => setPanel(panel === 'info' ? null : 'info')} aria-expanded={panel === 'info'}>Info</button>
          </header>

          {hover && <div className="tooltip">{hover}</div>}
          {snap.state === 'off' && spot === null && panel === null && (
            <div className="prompt">Press <b>Start</b> · drag to look around · scroll or pinch to zoom</div>
          )}

          {spot !== null && (
            <aside className="card" aria-live="polite">
              <button className="close" onClick={resetView} aria-label="Close">×</button>
              <small>{spot + 1} / {hotspots.length}</small>
              <h2>{hotspots[spot].title}</h2>
              {hotspots[spot].image && <figure><img src={`${import.meta.env.BASE_URL}${hotspots[spot].image}`} alt="Seat with honeycomb stitching" /><figcaption>{hotspots[spot].credit}</figcaption></figure>}
              <p>{hotspots[spot].text}</p>
              <div><button onClick={() => open((spot + hotspots.length - 1) % hotspots.length)}>Previous</button><button onClick={() => open((spot + 1) % hotspots.length)}>Next</button></div>
            </aside>
          )}

          {panel === 'info' && (
            <aside className="card">
              <button className="close" onClick={() => setPanel(null)} aria-label="Close">×</button>
              <h2>Controls</h2>
              <p>Drag to look, scroll or pinch to zoom. In the picture, tap the buttons, controls behind the wheel, screens and pedals that you can see.</p>
              <p><b>Keys:</b> Enter start · W/↑ {electric ? 'accelerator' : 'throttle'} (Shift: part) · S/↓ brake · Q/E {electric ? 'recuperation' : 'paddles'} · N D {electric ? '' : 'M '}gearbox · C drive mode · L lights · U units · V instrument view · H hotspots · R reset view</p>
              <p><b>Cruise control:</b> X sets your present speed or cancels, [ and ] change it by 5, Z resumes. It needs {inUnit(30)} {unitName} or more, and braking cancels it.</p>
              <p><b>Launch control:</b> a sporty mode, D, hold the brake and full {electric ? 'accelerator' : 'throttle'}, release the brake.{!electric && ` Keys 1 to 4 hold 1000 to 4000 rpm; 0 returns to the car’s ${car.launchRpm}.`}</p>
              <p><b>Gamepad:</b> triggers are pedals, bumpers {electric ? 'recuperation' : 'shift'}, Start starts, Y changes mode, A sets or cancels cruise, X resumes it.</p>
              <h2>Figures</h2>
              {car.facts.map((p) => <p key={p}>{p}</p>)}
              <p><a href={`#bench=${car.id}`} onClick={() => setTimeout(() => location.reload())}>Open the sound bench</a></p>
              {/* The one credit left: the photo's licence (CC BY) only allows its use with this. */}
              <p className="credit">Photo: <a href={cockpit.credit.url} target="_blank" rel="noreferrer">{cockpit.credit.title}</a> by {cockpit.credit.author}, <a href={cockpit.credit.licenceUrl} target="_blank" rel="noreferrer">{cockpit.credit.licence}</a>, edited</p>
            </aside>
          )}

          {panel === 'more' && (
            <div className="sheet">
              <button onClick={() => { cabin.lights = ((cabin.lights + 1) % 3) as 0 | 1 | 2; }}>Headlights: {['off', 'dipped', 'main'][cabin.lights]}</button>
              <button onClick={() => { cabin.night = !cabin.night; }}>Outside: {cabin.night ? 'night' : 'dusk'}</button>
              {hasAmbient && <button onClick={() => { cabin.ambientOn = !cabin.ambientOn; }}>Ambient light: {cabin.ambientOn ? 'on' : 'off'}</button>}
              <button onClick={() => { cabin.unit = cabin.unit === 'mph' ? 'kmh' : 'mph'; }}>Units: {unitName}</button>
              <button onClick={() => actions.cabin(!snap.cabin)}>Sound from: {snap.cabin ? 'cabin' : 'outside'}</button>
              <button onClick={() => actions.volume(snap.volume > 0 ? 0 : 0.8)}>Sound: {snap.volume > 0 ? 'on' : 'muted'}</button>
              <button onClick={() => { cabin.view = (cabin.view + 1) % 3; }}>Instrument view</button>
              <button onClick={() => setSpots(!spots)}>Hotspots: {spots ? 'on' : 'off'}</button>
              {car.id === 'r8' && <button onClick={() => { sim.exhaustOpen = !sim.exhaustOpen; }}>Exhaust: {snap.exhaustOpen ? 'open' : 'normal'}</button>}
              <button onClick={() => { resetView(); setPanel(null); }}>Reset view</button>
              <button className={`small${snap.cruise ? ' on' : ''}`} onClick={actions.cruise}>{snap.cruise ? `Cancel cruise ${setSpeed}` : 'Set cruise'}</button>
              <button className="small" onClick={actions.resume} disabled={snap.cruise || setSpeed === null}>Resume {setSpeed ?? ''}</button>
              <button className="small" onClick={() => actions.cruiseStep(-1)} disabled={setSpeed === null}>Cruise −5</button>
              <button className="small" onClick={() => actions.cruiseStep(1)} disabled={setSpeed === null}>Cruise +5</button>
              {!electric && <button className="small" onClick={() => actions.launchRpm(LAUNCH_CHOICES[(LAUNCH_CHOICES.indexOf(snap.launchSetting as 1000 | null) + 1) % LAUNCH_CHOICES.length])}>Launch rpm: {snap.launchRpm}</button>}
            </div>
          )}

          <footer className="bar bottom">
            <button className={`start${on ? ' running' : ''}`} onClick={(e) => { void actions.power(); e.currentTarget.blur(); }}>{on ? 'Stop' : 'Start'}</button>
            <div className="readout">
              <strong>{inUnit(snap.speedKmh)}</strong><span>{unitName}</span>
              <em className={snap.launch ? 'alert' : ''}>{line()}</em>
            </div>
            <div className="group">
              {(electric ? (['N', 'D'] as const) : (['N', 'D', 'M'] as const)).map((s) => <button key={s} className={snap.selector === s ? 'on' : ''} onClick={() => actions.select(s)}>{s}</button>)}
              {electric ? (
                <>
                  <button onClick={actions.up} aria-label="Less recuperation" disabled={snap.regen === 0}>Recup −</button>
                  <button onClick={actions.down} aria-label="More recuperation" disabled={snap.regen === 2}>Recup +</button>
                </>
              ) : (
                <>
                  <button onClick={actions.down} aria-label="Shift down">−</button>
                  <button onClick={actions.up} aria-label="Shift up">+</button>
                </>
              )}
            </div>
            <div className="group">
              <select aria-label="Drive mode" value={snap.mode} onChange={(e) => { setMode(cabinActions, e.target.value as DriveMode); e.target.blur(); }}>
                {car.modes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
              {!electric && (
                <select className="assist" aria-label="Launch control rpm" title="Launch control rpm" value={snap.launchSetting === null ? 'car' : String(snap.launchSetting)}
                  onChange={(e) => { actions.launchRpm(e.target.value === 'car' ? null : +e.target.value); e.target.blur(); }}>
                  {LAUNCH_CHOICES.map((v) => <option key={String(v)} value={v === null ? 'car' : String(v)}>{lc(v)}</option>)}
                </select>
              )}
              <button className={panel === 'more' ? 'on' : ''} aria-expanded={panel === 'more'} onClick={() => setPanel(panel === 'more' ? null : 'more')}>More</button>
            </div>
            <div className="group assist">
              <button className={snap.cruise ? 'on' : ''} title="Cruise control (X)" onClick={(e) => { actions.cruise(); e.currentTarget.blur(); }}>{snap.cruise ? `Cruise ${setSpeed}` : 'Cruise'}</button>
              {!snap.cruise && setSpeed !== null && <button onClick={(e) => { actions.resume(); e.currentTarget.blur(); }}>Resume {setSpeed}</button>}
              <button aria-label="Cruise speed down 5" disabled={setSpeed === null} onClick={(e) => { actions.cruiseStep(-1); e.currentTarget.blur(); }}>−5</button>
              <button aria-label="Cruise speed up 5" disabled={setSpeed === null} onClick={(e) => { actions.cruiseStep(1); e.currentTarget.blur(); }}>+5</button>
            </div>
          </footer>
          <Hold label="Brake" className="left" onChange={(v) => actions.touch('brake', v)} />
          <Hold label={electric ? 'Go' : 'Gas'} className="right" onChange={(v) => actions.touch('throttle', v)} />
        </>
      )}
    </>
  );
}

export function Experience() {
  const [carId, setCarId] = useState<CarId>('r8'); // the cockpit loaded behind the start screen
  const [wanted, setWanted] = useState(false); // the seat has been taken
  const [readyId, setReadyId] = useState<CarId | null>(null);
  const active = wanted && readyId === carId;
  const car = carById(carId);
  const onReady = useCallback(() => { setTimeout(() => setReadyId(carId), 250); }, [carId]);
  const onExit = useCallback(() => setWanted(false), []);
  const pick = (id: CarId) => {
    if (id !== carId) { setReadyId(null); setCarId(id); }
    setWanted(true);
  };

  return (
    <div className="experience">
      <Drive key={carId} car={car} cockpit={COCKPITS[carId]} active={active} onReady={onReady} onExit={onExit} />

      <div className={`curtain${active ? ' gone' : ''}`} inert={active}>
        <main className="column">
          <a className="home" href="/">← Home</a>
          <h1>R8 cockpit</h1>
          {wanted && !active && <div className="loading" role="status"><div className="loader"><i /></div>Preparing the cockpit</div>}
          <h2>The driver’s seat</h2>
          <ul className="garage">
            {CARS.map((c) => (
              <li key={c.id}>
                <button onClick={() => pick(c.id)}>
                  <strong>{c.name}</strong><span>{c.line}</span>
                  <em>Take the seat →</em>
                </button>
              </li>
            ))}
          </ul>
          <p className="note">Volume on. Headphones recommended.</p>
        </main>
      </div>
    </div>
  );
}

import { memo, useEffect, useMemo, useRef, type RefObject } from 'react';
import type { Powertrain } from '../sim/powertrain.ts';
import { createRoad } from '../three/road.ts';
import { AMBIENT, cabin, rsButton, setMode, type CabinActions } from '../three/state.ts';
import { placedHotspots, type Cockpit, type Control } from './cockpits/index.ts';
import { straighten } from './geometry.ts';
import { apply, cssMatrix, homography, invert, type Pt } from './homography.ts';
import { createScreens, drawCluster, drawHud, drawLower, drawMmi, drawPassenger, drawUpper, type Live, type Screen } from './screens.ts';

/** Matches the stylesheet: above this size the controls have their own column beside the picture. */
export const WIDE = '(min-width: 900px) and (min-height: 560px)';
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const points = (list: number[][]) => list as Pt[];

/** The finished picture the camera moves over. */
export interface Picture { width: number; height: number; seat: { wheelX: number; top: number; height: number; fit?: boolean; close?: boolean; wheelAt?: number; width?: number } }

/** Where the camera is looking, in picture pixels. The view eases from `now` towards `to`. */
export interface View {
  picture: Picture;
  now: { x: number; y: number; zoom: number };
  to: { x: number; y: number; zoom: number };
  size: { w: number; h: number };
  bar: number; // height of the controls overlapping the bottom, in screen pixels
}
export const newView = (picture: Picture): View => ({
  picture, now: { x: picture.width / 2, y: picture.height / 2, zoom: 1.15 }, to: { x: picture.width / 2, y: picture.height / 2, zoom: 1.15 },
  size: { w: 1200, h: 800 }, bar: 90,
});

const cover = (v: View) => Math.max(v.size.w / v.picture.width, v.size.h / v.picture.height); // zoom 1 fills the window
const minZoom = (v: View) => Math.min(v.size.w / v.picture.width, v.size.h / v.picture.height) / cover(v);

function limit(v: View, p: { x: number; y: number; zoom: number }) {
  const { width: W, height: H } = v.picture;
  p.zoom = clamp(p.zoom, minZoom(v), 3.6);
  const s = cover(v) * p.zoom;
  const hw = v.size.w / 2 / s, hh = v.size.h / 2 / s, extra = v.bar / s;
  p.x = hw * 2 >= W ? W / 2 : clamp(p.x, hw, W - hw);
  p.y = hh * 2 >= H + extra ? H / 2 : clamp(p.y, hh, H - hh + extra);
}

/**
 * The default view is from behind the wheel: the wheel in front, in the middle of the screen (or where
 * `wheelAt` says), with the road above it. It zooms so that `seat.height` of the picture fills the screen's
 * height, but on tall screens no further than keeps the whole wheel in. Pictures that are tall for their
 * width (`fit`) may leave dark sides rather than crop the wheel.
 */
export function homeView(view: View) {
  const { width: W, seat } = view.picture;
  const at = view.size.w > view.size.h ? seat.wheelAt ?? 0.5 : 0.5; // where across the view the wheel sits
  const placed = Math.max((at * view.size.w) / seat.wheelX, ((1 - at) * view.size.w) / (W - seat.wheelX));
  const fits = (view.size.h - view.bar) / seat.height;
  const wide = seat.width ? view.size.w / seat.width : Infinity; // `width` of the picture stays in view on tall screens
  // `close` pictures are framed by `seat.height` alone, even where that leaves less than the whole picture in view
  const s = seat.fit
    ? Math.min(fits, wide, seat.close ? Infinity : Math.max(placed, cover(view)))
    : Math.max(cover(view), Math.min(fits, view.size.w / (seat.height * 0.8)));
  view.to = { x: seat.wheelX + ((0.5 - at) * view.size.w) / s, y: seat.top + view.size.h / 2 / s, zoom: s / cover(view) };
  limit(view, view.to);
}

export function aim(view: View, point: [number, number], zoom: number) {
  // keep the same apparent size on narrow screens, where zoom 1 is already close
  const narrow = view.size.w / view.size.h < 1;
  view.to = { x: point[0], y: point[1], zoom: narrow ? Math.max(1, zoom * 0.7) : zoom };
}

const TITLES: Record<string, string> = {
  start: 'Start / stop', rs: 'RS MODE', view: 'VIEW: instrument layout', down: 'Left paddle: shift down', up: 'Right paddle: shift up',
  selector: 'Gear selector: D / M', park: 'Neutral', driveSelect: 'Drive select', esc: 'Performance monitor', brake: 'Brake (press and hold)',
  throttle: 'Throttle (press and hold)', lights: 'Light switch', reading: 'Reading light', cluster: 'Change instrument layout', exhaust: 'Exhaust',
};

interface Props {
  cockpit: Cockpit;
  sim: Powertrain;
  live: Live;
  actions: CabinActions;
  view: View;
  lite: boolean;
  markers: RefObject<(HTMLElement | null)[]>;
  onHover(title: string): void;
  onReady(): void;
}

export const CockpitView = memo(function CockpitView({ cockpit, sim, live, actions, view, lite, markers, onHover, onReady }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const roadCanvas = useRef<HTMLCanvasElement>(null);
  const screensHost = useRef<HTMLDivElement>(null);
  const hudHost = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLImageElement>(null);
  const ambient = useRef<HTMLCanvasElement>(null);
  const glow = useRef<Record<string, HTMLDivElement | null>>({});

  const layout = cockpit.layout;
  const W = layout.width, H = layout.height;
  const GEO = useMemo(() => straighten(layout), [layout]);
  const CONTROLS = useMemo(() => {
    const onWheel = ['rs', 'view', 'down', 'up'];
    return Object.fromEntries(Object.entries(layout.controls).map(([name, c]): [string, Control] => {
      const to = onWheel.includes(name) ? GEO.onWheel : GEO.body;
      if (c.circle) return [name, { circle: [...to([c.circle[0], c.circle[1]]), c.circle[2]] }];
      const [x, y, w, h] = c.rect!;
      const corners = points([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]).map(to);
      const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
      return [name, { rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] }];
    }));
  }, [layout, GEO]);

  useEffect(() => {
    const el = root.current!, st = stage.current!;
    const car = sim.car;
    const screens = createScreens(cockpit);
    const road = createRoad(roadCanvas.current!, layout, lite);
    const hotspots = placedHotspots(cockpit);
    const dirty = { panels: true };

    // place the screens on the photograph
    const place = (screen: Screen, host: HTMLElement, corners: Pt[], name: string) => {
      const m = homography(screen.w, screen.h, corners);
      Object.assign(screen.canvas.style, { position: 'absolute', left: '0', top: '0', width: `${screen.w}px`, height: `${screen.h}px`, transformOrigin: '0 0', transform: cssMatrix(m) });
      screen.canvas.dataset.screen = name;
      host.appendChild(screen.canvas);
      return invert(m);
    };
    const box = ([x, y, w, h]: number[]): Pt[] => points([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]).map(GEO.body);
    const quad = (name: string) => points(layout.screens[name] as number[][]).map(GEO.body);
    const placed: { name: string; screen: Screen; inverse: ReturnType<typeof invert> }[] = [
      { name: 'cluster', screen: screens.cluster, inverse: place(screens.cluster, screensHost.current!, box(layout.clusterRect), 'cluster') },
    ];
    for (const name of ['upper', 'lower', 'passenger'] as const) {
      const screen = screens[name];
      if (screen && layout.screens[name]) placed.push({ name, screen, inverse: place(screen, screensHost.current!, quad(name), name) });
    }
    if (screens.hud) place(screens.hud, hudHost.current!, box(layout.hudRect!), 'hud');

    // ---- sizing ----
    let roadWidth = 0, stageScale = 1;
    const measure = () => {
      const first = !el.dataset.sized;
      view.size = { w: el.clientWidth, h: el.clientHeight };
      view.bar = matchMedia(WIDE).matches ? 0 : window.innerWidth < 760 ? 150 : 90;
      el.dataset.sized = '1';
      homeView(view);
      if (first) view.now = { ...view.to, zoom: view.to.zoom * 1.12 };
      roadWidth = 0;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();

    const img = photo.current!;
    const ready = () => onReady();
    if (img.complete && img.naturalWidth) ready();
    else img.addEventListener('load', ready, { once: true });

    // ---- pointer: drag to look, pinch or wheel to zoom, tap the controls in the picture ----
    const toPhoto = (clientX: number, clientY: number): Pt => {
      const r = el.getBoundingClientRect(), s = cover(view) * view.now.zoom;
      return [view.now.x + (clientX - r.left - view.size.w / 2) / s, view.now.y + (clientY - r.top - view.size.h / 2) / s];
    };
    const find = ([x, y]: Pt): { control?: string; screen?: Screen; at?: Pt } => {
      const grow = 20 / (cover(view) * view.now.zoom); // keeps targets finger sized when zoomed out
      let best = '', bestArea = Infinity;
      for (const [name, c] of Object.entries(CONTROLS)) {
        let inside: boolean, area: number;
        if (c.circle) {
          const [px, py, r] = c.circle;
          const rr = Math.max(r, grow);
          inside = Math.hypot(x - px, y - py) <= rr;
          area = rr * rr;
        } else {
          const [px, py, w, h] = c.rect!;
          const gx = Math.max(0, grow * 2 - w) / 2, gy = Math.max(0, grow * 2 - h) / 2;
          inside = x >= px - gx && x <= px + w + gx && y >= py - gy && y <= py + h + gy;
          area = (w * h) / 4;
        }
        if (inside && area < bestArea) { best = name; bestArea = area; }
      }
      if (best) return { control: best };
      for (const { name, screen, inverse } of placed) {
        const at = apply(inverse, x, y);
        if (at[0] >= 0 && at[1] >= 0 && at[0] <= screen.w && at[1] <= screen.h) {
          return name === 'cluster' ? { control: 'cluster' } : { screen, at };
        }
      }
      return {};
    };

    const run = (control: string) => {
      switch (control) {
        case 'start': actions.power(); break;
        case 'up': actions.up(); break;
        case 'down': actions.down(); break;
        case 'selector': actions.select(sim.selector === 'D' ? 'M' : 'D'); break;
        case 'park': actions.select('N'); break;
        case 'rs': rsButton(actions, car, sim.mode); break;
        case 'exhaust': sim.exhaustOpen = !sim.exhaustOpen; break;
        case 'driveSelect': {
          const at = car.modes.findIndex((m) => m.id === sim.mode);
          setMode(actions, car.modes[(at + 1) % car.modes.length].id);
          cabin.page = 'drive';
          break;
        }
        case 'view': case 'cluster': cabin.view = (cabin.view + 1) % 3; break;
        case 'lights': cabin.lights = ((cabin.lights + 1) % 3) as 0 | 1 | 2; break;
        case 'esc': cabin.page = 'monitor'; break;
        case 'reading': cabin.reading = !cabin.reading; break;
      }
    };

    const pointers = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch = 0, held: 'throttle' | 'brake' | null = null;
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        moved = 0;
        const { control } = find(toPhoto(e.clientX, e.clientY));
        if (control === 'throttle' || control === 'brake') { held = control; actions.touch(held, 1); }
      } else {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
        moved = 99;
      }
    };
    const zoomAround = (clientX: number, clientY: number, factor: number) => {
      const r = el.getBoundingClientRect();
      const mx = clientX - r.left - view.size.w / 2, my = clientY - r.top - view.size.h / 2;
      const s0 = cover(view) * view.to.zoom;
      const px = view.to.x + mx / s0, py = view.to.y + my / s0;
      view.to.zoom = clamp(view.to.zoom * factor, minZoom(view), 3.6);
      const s1 = cover(view) * view.to.zoom;
      view.to.x = px - mx / s1;
      view.to.y = py - my / s1;
      limit(view, view.to);
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) {
        const hit = find(toPhoto(e.clientX, e.clientY));
        el.style.cursor = hit.control || hit.screen ? 'pointer' : 'grab';
        onHover(hit.control ? cockpit.titles?.[hit.control] ?? TITLES[hit.control] ?? '' : '');
        return;
      }
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        zoomAround((a.x + b.x) / 2, (a.y + b.y) / 2, d / Math.max(pinch, 1));
        pinch = d;
        return;
      }
      moved += Math.abs(dx) + Math.abs(dy);
      if (held || moved < 6) return;
      el.style.cursor = 'grabbing';
      const s = cover(view) * view.now.zoom;
      view.to.x -= dx / s;
      view.to.y -= dy / s;
      limit(view, view.to);
      view.now = { ...view.to, zoom: view.now.zoom };
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (held) { actions.touch(held, 0); held = null; return; }
      if (moved >= 6 || e.type !== 'pointerup' || pointers.size) return;
      const hit = find(toPhoto(e.clientX, e.clientY));
      if (hit.screen) hit.screen.press(hit.at![0], hit.at![1]);
      else if (hit.control) run(hit.control);
      dirty.panels = true;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAround(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });

    // ---- ambient light lines, redrawn only when the colour changes ----
    const drawAmbient = () => {
      const c = ambient.current!, g = c.getContext('2d')!;
      g.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
      g.clearRect(0, 0, W, H);
      if (!cabin.ambientOn || !layout.ambient.length) return;
      const colour = AMBIENT[cabin.ambient];
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = colour;
      g.shadowColor = colour;
      for (const [width, blur, alpha] of [[10, 30, 0.14], [4, 12, 0.4], [1.8, 3, 0.7]]) {
        g.lineWidth = width;
        g.shadowBlur = blur;
        g.globalAlpha = alpha;
        for (const line of layout.ambient) {
          g.beginPath();
          points(line).map(GEO.body).forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      if (layout.wheel) {
        // the wheel is in front of the trim, so no light may show across it
        g.shadowBlur = 0;
        g.globalCompositeOperation = 'destination-out';
        g.beginPath();
        for (const shape of [layout.wheel.outline, ...layout.wheel.openings]) {
          points(shape).map(GEO.onWheel).forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
          g.closePath();
        }
        g.fillStyle = '#000';
        g.fill('evenodd');
        g.globalCompositeOperation = 'source-over';
      }
    };

    // ---- every frame ----
    let raf = 0, last = performance.now(), distance = 0, nextCluster = 0, nextPanels = 0;
    let lastRoad = '', lastTransform = '', lastAmbient = '', lastFilter = '';
    const seen = { up: sim.events.upshift, down: sim.events.downshift };
    const flash = { up: 0, down: 0 };
    let settle = 0;
    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (time - last) / 1000));
      last = time;
      const t = time / 1000;

      // camera
      limit(view, view.to);
      const k = 1 - Math.exp(-dt * 7);
      view.now.x += (view.to.x - view.now.x) * k;
      view.now.y += (view.to.y - view.now.y) * k;
      view.now.zoom += (view.to.zoom - view.now.zoom) * k;
      stageScale = cover(view) * view.now.zoom;
      const running = sim.state === 'running', cranking = sim.state === 'cranking';
      // the cabin trembles with an engine, hardly at all without one
      const idle = !sim.engineOn ? 0 : cranking ? 1.4 : running ? (live.rpm < 1200 ? 0.28 : 0.12) : 0;
      const shake = idle + (running ? Math.min(sim.speed, 80) * 0.006 : 0);
      const tx = view.size.w / 2 - view.now.x * stageScale + Math.sin(t * 61) * shake;
      const ty = view.size.h / 2 - view.now.y * stageScale + Math.sin(t * 47) * shake;
      const transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${stageScale.toFixed(5)})`;
      if (transform !== lastTransform) { st.style.transform = transform; lastTransform = transform; }

      // road: only redrawn when something about it changes
      const want = W * stageScale * Math.min(window.devicePixelRatio, lite ? 1.25 : 1.75);
      if (!roadWidth || Math.abs(want - roadWidth) > roadWidth * 0.2) { roadWidth = want; road.resize(want); lastRoad = ''; }
      distance += sim.speed * dt;
      const pitch = clamp(sim.accel * 3.2, -34, 34);
      const key = `${distance.toFixed(2)}|${cabin.night}|${cabin.lights}|${pitch.toFixed(0)}`;
      if (key !== lastRoad) { road.render(distance, cabin.night, cabin.lights, pitch); lastRoad = key; }

      // screens
      if (t >= nextCluster) {
        nextCluster = t + (lite ? 1 / 20 : 1 / 40);
        drawCluster(screens.cluster, cockpit, sim, live, t);
        if (screens.hud) drawHud(screens.hud, sim, live);
      }
      if (dirty.panels || t >= nextPanels) {
        dirty.panels = false;
        nextPanels = t + 0.12;
        if (cockpit.centre === 'c8') {
          drawUpper(screens.upper!, sim, live, actions);
          drawLower(screens.lower!, sim);
        } else if (cockpit.centre === 'mmi') drawMmi(screens.upper!, sim, live, actions, layout.ambient.length > 0);
        if (screens.passenger) drawPassenger(screens.passenger, sim, live);
      }

      // light
      const ambientKey = `${cabin.ambient}|${cabin.ambientOn}`;
      if (ambientKey !== lastAmbient) { drawAmbient(); lastAmbient = ambientKey; }
      const light = (v: number) => (v * cockpit.brightness).toFixed(2);
      const filter = cabin.reading ? `brightness(${light(0.98)}) sepia(0.08)` : cabin.night ? `brightness(${light(0.58)}) saturate(0.85)` : `brightness(${light(0.7)}) saturate(0.92)`;
      if (filter !== lastFilter) { img.style.filter = filter; lastFilter = filter; }

      // the controls in the photograph respond
      const g = glow.current;
      if (g.start) g.start.dataset.state = sim.state === 'off' ? 'waiting' : 'on';
      if (sim.events.upshift !== seen.up) { seen.up = sim.events.upshift; flash.up = 1; }
      if (sim.events.downshift !== seen.down) { seen.down = sim.events.downshift; flash.down = 1; }
      flash.up *= Math.exp(-dt * 7);
      flash.down *= Math.exp(-dt * 7);
      if (g.up) g.up.style.opacity = flash.up.toFixed(2);
      if (g.down) g.down.style.opacity = flash.down.toFixed(2);
      if (g.throttle) g.throttle.style.opacity = sim.pedalInput.toFixed(2); // your foot, not cruise control
      if (g.brake) g.brake.style.opacity = sim.braking.toFixed(2);
      if (g.rs) g.rs.style.opacity = sim.mode === 'rs1' || sim.mode === 'rs2' ? '1' : '0';
      if (g.exhaust) g.exhaust.style.opacity = sim.exhaustOpen ? '1' : '0';

      // hotspot markers follow the picture
      hotspots.forEach((spot, i) => {
        const m = markers.current[i];
        if (!m) return;
        const x = tx + spot.marker[0] * stageScale, y = ty + spot.marker[1] * stageScale;
        const visible = x > 14 && x < view.size.w - 14 && y > 56 && y < view.size.h - view.bar;
        m.style.visibility = visible ? 'visible' : 'hidden';
        if (visible) m.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      });

      // lower the road resolution if this device cannot keep up
      if (dt > 1 / 45 && dt < 0.09) settle++; else settle = Math.max(0, settle - 1);
      if (settle > 90) { roadWidth *= 0.8; road.resize(roadWidth); lastRoad = ''; settle = 0; }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      img.removeEventListener('load', ready);
      screensHost.current?.replaceChildren();
      hudHost.current?.replaceChildren();
      road.dispose();
    };
  }, [actions, cockpit, layout, lite, live, markers, onHover, onReady, sim, view, CONTROLS, GEO, W, H]);

  const ys = points(layout.windscreen).map((p) => GEO.body(p)[1]);
  const roadTop = Math.max(0, Math.min(...ys)), roadHeight = Math.min(H, Math.max(...ys)) - roadTop;
  const at = (x: number, y: number, w: number, h: number) => ({ left: x, top: y, width: w, height: h });
  const lamp = (name: string, className: string) => {
    const c = CONTROLS[name];
    if (!c) return null;
    const style = c.circle ? at(c.circle[0] - c.circle[2], c.circle[1] - c.circle[2], c.circle[2] * 2, c.circle[2] * 2) : at(c.rect![0], c.rect![1], c.rect![2], c.rect![3]);
    return <div className={`glow ${className}`} ref={(e) => { glow.current[name] = e; }} style={style} />;
  };

  return (
    <div className="cockpit" ref={root}>
      <div className="stage" ref={stage} style={{ width: W, height: H }}>
        <canvas className="road" ref={roadCanvas} style={at(0, roadTop, W, roadHeight)} />
        <div ref={screensHost} />
        <img className="photo" ref={photo} alt={cockpit.alt} draggable={false} width={W} height={H}
          src={`${import.meta.env.BASE_URL}cockpit/${cockpit.image ?? sim.car.id}-${lite ? '2800' : 'full'}.webp?v=${cockpit.version}`} />
        <canvas className="ambient" ref={ambient} width={Math.round(W / 2)} height={Math.round(H / 2)} style={at(0, 0, W, H)} />
        <div className="hud" ref={hudHost} />
        {lamp('start', 'ring')}
        {lamp('up', 'flash')}
        {lamp('down', 'flash')}
        {lamp('throttle', 'pedal')}
        {lamp('brake', 'pedal')}
        {lamp('rs', 'button')}
        {lamp('exhaust', 'button')}
      </div>
    </div>
  );
});

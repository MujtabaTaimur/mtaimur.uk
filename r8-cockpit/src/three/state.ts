import type { Car, DriveMode } from '../cars/types.ts';

export type ScreenPage = 'drive' | 'monitor' | 'ambient' | 'lights';

/** Cabin settings. A plain object read every frame, so no React re-renders are needed. */
export const cabin = {
  lights: 1 as 0 | 1 | 2, // off, dipped, main beam
  ambientOn: true,
  ambient: 0,
  reading: false,
  night: true, // a black-and-white night, to match the website; dusk is a switch away
  unit: 'kmh' as 'mph' | 'kmh',
  page: 'drive' as ScreenPage,
  view: 0, // instrument layout 0, 1 or 2
  lastNonRs: 'auto' as DriveMode,
  climate: { left: 20, right: 20, fan: 2, seatLeft: 1, seatRight: 0 },
};

// 30 ambient colours, like the car's palette size (the exact shades are our own).
export const AMBIENT = ['#e0262f', ...Array.from({ length: 28 }, (_, i) => `hsl(${Math.round((i * 360) / 28)}, 85%, 55%)`), '#e8ecf2'];

export const modeLabel = (car: Car, id: DriveMode) => car.modes.find((m) => m.id === id)?.label ?? car.modes[0].label;
export const isRs = (id: DriveMode) => id === 'rs1' || id === 'rs2';

export interface CabinActions {
  power(): void;
  up(): void;
  down(): void;
  select(s: 'N' | 'D' | 'M'): void;
  mode(m: DriveMode): void;
  touch(which: 'throttle' | 'brake', v: number): void;
}

export function setMode(actions: CabinActions, m: DriveMode) {
  if (!isRs(m)) cabin.lastNonRs = m;
  else cabin.view = 0; // the RS modes bring up the RS layout
  actions.mode(m);
}

/** A fresh car starts on its own screens and mode memory. */
export function resetCabinFor(car: Car) {
  cabin.page = 'drive';
  cabin.view = 0;
  cabin.lastNonRs = car.startMode;
}

/** The RS MODE or performance button: each RS mode in turn, then back to the mode before. */
export function rsButton(actions: CabinActions, car: Car, current: DriveMode) {
  const rs = car.modes.filter((m) => isRs(m.id)).map((m) => m.id);
  if (!rs.length) return;
  const at = rs.indexOf(current);
  setMode(actions, at < 0 ? rs[0] : rs[at + 1] ?? cabin.lastNonRs);
}

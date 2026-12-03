export type CarId = 'r8';
export type DriveMode = 'efficiency' | 'comfort' | 'auto' | 'dynamic' | 'rs1' | 'rs2';

/** How one car's synthesised sound differs from the standard setting (see public/engine-worklet.js). */
export interface Voice { loud: number; depth: number; bright: number; pops: number; whistle: number; whistlePitch: number; release: number }

export interface Mode { id: DriveMode; label: string; hint: string }
export interface Link { name: string; url: string }

/** A plug-in hybrid's motor, between the engine and the gearbox. */
export interface Hybrid {
  peakKw: number; torqueNm: number;
  systemKw: number; systemNm: number; // engine and motor together
  batteryKwh: number; electricTopKmh: number; regenKw: number;
}

/** Two motors with no engine: the front through one ratio, the rear through two. */
export interface Electric {
  frontNm: number; rearNm: number;
  frontRatio: number; rearRatios: [number, number];
  powerKw: number; boostKw: number; launchKw: number;
  rearShiftKmh: number; motorMaxRpm: number; regenKw: number; batteryKwh: number;
}

export interface Car {
  id: CarId;
  name: string;
  short: string; // on the instrument cluster before starting
  badge: string; // power, shown with the name
  line: string; // on the selection card
  /** 'petrol' means an engine on its own, which includes a diesel. */
  kind: 'petrol' | 'hybrid' | 'electric';
  diesel?: boolean;
  /** v10s: a saloon’s V10 without turbos; v10t: a twin-turbo V10; v12d: a V12 diesel. */
  sound: 'v8' | 'v6' | 'v10' | 'v10s' | 'v10t' | 'w12' | 'v12d' | 'ev';
  voice: Voice;
  modes: Mode[];
  startMode: DriveMode;

  massKg: number; // with a 75 kg driver
  cd: number;
  frontalAreaM2: number;
  tyre: { widthMm: number; aspect: number; rimIn: number };
  tyreRollingFactor: number;
  crr: number;
  tractionMu: number;
  drivelineEfficiency: number;

  powerKw: number;
  torqueNm: number;
  zeroTo100s: number;
  zeroTo200s?: number;
  zeroTo300s?: number;
  publishedTopKmh: number;
  topSpeedKmh: number; // what the modelled limiter holds

  gears: number[]; // for the electric car: the rear motor's two ratios
  finalDrive: number;
  gearbox: 'converter' | 'dual-clutch' | 'two-speed';
  upshiftTimeS: number;
  downshiftTimeS: number;
  /** [upshift, downshift] engine speeds at light throttle, by drive mode character */
  shift: { gentle: [number, number]; normal: [number, number]; sport: [number, number] };
  shiftRpm: number; // upshift at full throttle

  idleRpm: number;
  coldIdleRpm: number;
  redlineRpm: number;
  limiterRpm: number;
  dialMaxRpm: number;
  launchRpm: number;
  engineInertia: number; // kg m^2
  converterStallRatio: number; // 1 for a dual clutch
  revRate: number; // how quickly it revs with no load, 1 = the V8
  turbo: { fromRpm: number; fullRpm: number; spoolS: number; barMax: number } | null;
  torqueCurve: [number, number][]; // [rpm, Nm]

  hybrid?: Hybrid;
  electric?: Electric;

  facts: string[]; // paragraphs for the Info panel
  sources: Link[];
  estimates: string[];
}

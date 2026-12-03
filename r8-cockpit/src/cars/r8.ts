// R8 Coupé V10 performance quattro (2019-2023), 5.2 naturally aspirated V10 and seven-speed dual clutch.
import type { Car } from './types.ts';

export const r8: Car = {
  id: 'r8',
  name: 'R8 V10 performance',
  short: 'R8',
  badge: '620 PS',
  line: '5.2 naturally aspirated V10 · 620 PS · 331 km/h',
  kind: 'petrol',
  sound: 'v10',
  voice: { loud: 1.05, depth: 1, bright: 1.2, pops: 1.1, whistle: 0, whistlePitch: 1, release: 0 },
  modes: [
    { id: 'comfort', label: 'Comfort', hint: 'quietest' },
    { id: 'auto', label: 'Auto', hint: 'balanced' },
    { id: 'dynamic', label: 'Dynamic', hint: 'exhaust open' },
    { id: 'rs1', label: 'Performance', hint: 'sharpest, loudest' },
  ],
  startMode: 'auto',

  // Audi press figures for the 620 PS coupé
  powerKw: 456, // at about 8000 rpm
  torqueNm: 580, // at 6600 rpm
  zeroTo100s: 3.1,
  zeroTo200s: 9.8,
  publishedTopKmh: 331,
  topSpeedKmh: 331,
  // overall ratios (gearbox times final drive) from Audi's sheet for the 570 PS coupé, which has the same gearbox;
  // they agree with the gear ratios auto motor und sport lists for the 620 PS car
  gears: [13.969, 9.287, 6.746, 5.08, 4.003, 3.171, 2.343],
  finalDrive: 1,
  gearbox: 'dual-clutch',
  massKg: 1670, // ADAC: EU kerb weight, which includes the driver
  cd: 0.35, // Audi sheet for the 570 PS coupé
  frontalAreaM2: 2.01,
  tyre: { widthMm: 305, aspect: 30, rimIn: 20 }, // rear, as on auto motor und sport's test car
  redlineRpm: 8500,
  limiterRpm: 8700, // Audi: revs to 8700

  // Estimates
  idleRpm: 850,
  coldIdleRpm: 1500,
  dialMaxRpm: 10000,
  shiftRpm: 8500,
  launchRpm: 4200,
  upshiftTimeS: 0.09,
  downshiftTimeS: 0.14,
  shift: { gentle: [2600, 1300], normal: [3200, 1700], sport: [5200, 3200] },
  crr: 0.012,
  drivelineEfficiency: 0.88,
  tyreRollingFactor: 0.97,
  tractionMu: 1.15,
  engineInertia: 0.17,
  converterStallRatio: 1,
  revRate: 1.55,
  turbo: null,
  torqueCurve: [
    [800, 320], [1500, 390], [2500, 450], [3500, 485], [4500, 520], [5500, 555], [6600, 580], [7500, 566],
    [8000, 544], [8300, 522], [8700, 490],
  ],

  facts: [
    '5.2 V10: 456 kW (620 PS) at about 8000 rpm, 580 Nm at 6600 rpm, revving to 8700. 1670 kg with driver.',
    '0–100 km/h 3.1 s, 0–200 km/h 9.8 s and 331 km/h.',
  ],
  sources: [
    { name: 'Audi: the R8 engine and figures', url: 'https://www.audi.com/en/the-audi-r8-until-2024-updated-dynamics-for-the-high-performance-sports-car-11734/engine-11738' },
    { name: 'Audi sheet, R8 V10 570 PS (ratios and drag)', url: 'https://uploads.audi-mediacenter.com/system/production/car_motorizations/335/file_en/824cd6b831b620f3969a43e61549348b22b8d6e6/eTechnische_Daten_Audi_R8V10_Coupe_419kW.pdf' },
    { name: 'auto motor und sport (gears and tyres)', url: 'https://www.auto-motor-und-sport.de/test/audi-r8-v10-performance/technische-daten/' },
    { name: 'ADAC (weight)', url: 'https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/audi/r8/4s-facelift/299927/' },
  ],
  estimates: [
    'Idle and cold idle, launch-control speed, shift times and points',
    'The torque curve away from its two published points',
    'Gear ratios and drag come from the 570 PS sister car; driveline losses, rolling resistance, tyre radius and grip, inertia',
    'The V10 sound, which is synthesised and not a recording of this car',
  ],
};

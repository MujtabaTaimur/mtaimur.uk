// Each car's cockpit: its photograph's layout, which screens it has, its hotspots, and what to say about the
// picture. Facts are in our own words; positions are pixels on the original photograph.
import type { CarId } from '../../cars/types.ts';
import { straighten, type Straighten } from '../geometry.ts';
import type { Pt } from '../homography.ts';
import r8 from './r8.json';

export type Control = { circle?: number[]; rect?: number[] };

/** The two dials and small display of an older car, in photograph pixels. `face`: draw a rim of this radius. */
export interface Dials {
  tach: { c: number[]; r: number; deg: number[]; face?: number };
  speed: { c: number[]; r: number; map: [number, number][]; face?: number }; // map: [km/h, degrees]
  info: number[]; // [x, y, width, height]
  backing?: number[][]; // a shape to darken behind them
}

export interface Layout extends Straighten {
  dials?: Dials;
  width: number;
  height: number;
  windscreen: number[][];
  screens: Record<string, number[][] | number[][][]>;
  clusterRect: number[];
  screenSizes: Record<string, number[]>;
  hudRect?: number[];
  controls: Record<string, Control>;
  ambient: number[][][];
  wheel?: Straighten['wheel'] & { outline: number[][]; openings: number[][][] };
  seat: { wheelX: number; top: number; height: number; fit?: boolean; close?: boolean; wheelAt?: number; width?: number };
  roadCamera: { centreX: number; horizonY: number; focal: number; eyeX: number };
  traffic: 'left' | 'right';
}

export interface Hotspot {
  id: string; title: string; text: string; marker: Pt; aim: Pt; zoom: number; source: string;
  image?: string; credit?: string;
  onWheel?: boolean; // moves with a straightened steering wheel
}

export interface Credit { author: string; title: string; url: string; licence: string; licenceUrl: string }

export interface Cockpit {
  layout: Layout;
  version: number; // bump when the images change
  image?: string; // picture files' name, when it is not the car's id
  wide?: Cockpit; // a second picture showing the whole cabin, where the driver's one cannot
  alt: string;
  stand: string; // one line for the selection card: what the photo shows
  brightness: number; // evens out how differently the photographs were exposed
  credit: Credit;
  picture: string[]; // paragraphs saying exactly what the photograph is and how it was edited
  cluster: 'c8' | 'r8' | 'rs5' | 'etron' | 'analog';
  /** Where the cluster design goes on this cluster's canvas, when not all of the glass is in sight: [x, y, width, height]. */
  clusterBox?: [number, number, number, number];
  centre: 'c8' | 'mmi' | 'none';
  hotspots: Hotspot[];
  titles?: Record<string, string>; // tooltips that differ from the usual ones
}

const CC = 'https://creativecommons.org/licenses/';
const COMMONS = 'https://commons.wikimedia.org/wiki/File:';
const R8_AUDI = 'https://www.audi.com/en/the-audi-r8-until-2024-updated-dynamics-for-the-high-performance-sports-car-11734/engine-11738';

type Spot = [id: string, title: string, marker: [number, number], aim: [number, number], zoom: number, source: string, text: string, extra?: Partial<Hotspot>];
const spots = (list: Spot[]): Hotspot[] => list.map(([id, title, marker, aim, zoom, source, text, extra]) => ({ id, title, marker, aim, zoom, source, text, ...extra }));

export const COCKPITS: Record<CarId, Cockpit> = {
  r8: {
    layout: r8 as unknown as Layout,
    version: 1,
    alt: 'Driver’s view of an R8 cockpit',
    stand: 'Photo: 2017 R8 driver’s seat',
    brightness: 0.95,
    credit: { author: 'KarleHorn', title: 'Audi R8 4S Cockpit', url: `${COMMONS}Audi_R8_4S_Cockpit.JPG`, licence: 'CC BY 3.0', licenceUrl: `${CC}by/3.0/` },
    picture: [
      'This is a photograph from the driver’s seat of a left-hand-drive R8 (2017), the generation that was updated in 2019 into the V10 performance; the cabin changed very little.',
      'Changed: windscreen and instrument display cut out, badges removed, the windscreen extended upward and margins added around the picture.',
    ],
    cluster: 'r8',
    centre: 'none',
    hotspots: spots([
      ['wheel', 'Steering wheel', [1900, 1780], [1140, 1400], 1.8, R8_AUDI, 'On the R8 the main controls are on the wheel: start and stop, drive select, performance mode and an exhaust button.'],
      ['cockpit', 'Virtual cockpit', [1660, 730], [1100, 800], 2, R8_AUDI, 'The R8 has no centre screen: everything is on this 12.3-inch display. Tap it, or VIEW, to change layout.'],
      ['paddles', 'Shift paddles', [1680, 1100], [1140, 1150], 2, R8_AUDI, 'Paddles for the seven-speed dual-clutch S tronic. Tap one, or press Q and E.'],
      ['start', 'Start button', [1532, 1470], [1450, 1560], 2.8, R8_AUDI, 'The red START ENGINE STOP button. The V10 starts behind you.'],
      ['driveSelect', 'Drive select', [736, 1490], [800, 1590], 2.8, R8_AUDI, 'Comfort, Auto, Dynamic and Performance here. Tap to step through them.'],
      ['rs', 'Performance mode', [822, 1790], [830, 1690], 2.8, R8_AUDI, 'The chequered-flag button switches the performance mode on and off.'],
      ['exhaust', 'Exhaust button', [1455, 1770], [1450, 1670], 2.8, R8_AUDI, 'Opens the exhaust for a louder, brighter sound.'],
    ]),
    titles: { rs: 'Performance mode', exhaust: 'Exhaust: louder' },
  },
};

/** Hotspot positions on the finished pictures. */
export function placedHotspots(cockpit: Cockpit): Hotspot[] {
  const geo = straighten(cockpit.layout);
  return cockpit.hotspots.map((spot) => {
    const to = spot.onWheel ? geo.onWheel : geo.body;
    return { ...spot, marker: to(spot.marker), aim: to(spot.aim) };
  });
}

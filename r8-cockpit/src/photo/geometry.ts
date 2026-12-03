// Layout positions are measured on each original photograph. These move them onto the finished picture:
// past any margin added around the photo, through levelling, and, for anything on a steering wheel that was
// photographed from one side, through the bend that shows that wheel face on.
import type { Pt } from './homography.ts';

export interface Straighten {
  pad?: number[]; // margin added [left, top, right, bottom]
  /** Matching points on a wheel: [x, y on the photo, x, y on the finished picture]. */
  wheel?: { points?: number[][] };
  level?: { angle: number; centre: number[] };
}

/** Rotates p about c; positive degrees turn clockwise on screen. */
export function rotate([x, y]: Pt, [cx, cy]: number[], degrees: number): Pt {
  const a = (degrees * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return [cx + cos * (x - cx) - sin * (y - cy), cy + sin * (x - cx) + cos * (y - cy)];
}

/**
 * A thin-plate spline: a smooth bend of the picture that carries each `from` point to its `to` point
 * (nearly: a little slack keeps small measuring errors from kinking it).
 */
export function spline(from: Pt[], to: Pt[], slack = 0.002): (p: Pt) => Pt {
  const n = from.length, m = n + 3, unit = 1 / 1000;
  const bend = (dx: number, dy: number) => {
    const r2 = dx * dx + dy * dy;
    return r2 > 0 ? r2 * Math.log(r2) : 0;
  };
  const centres = from.map(([x, y]): Pt => [x * unit, y * unit]);
  // [ K P ; P' 0 ] weights = targets, solved by elimination with pivoting
  const rows = Array.from({ length: m }, () => new Float64Array(m + 2));
  centres.forEach(([x, y], i) => {
    centres.forEach(([u, v], j) => { rows[i][j] = bend(x - u, y - v); });
    rows[i][i] += slack;
    rows[i][n] = rows[n][i] = 1;
    rows[i][n + 1] = rows[n + 1][i] = x;
    rows[i][n + 2] = rows[n + 2][i] = y;
    rows[i][m] = to[i][0];
    rows[i][m + 1] = to[i][1];
  });
  for (let col = 0; col < m; col++) {
    let best = col;
    for (let r = col + 1; r < m; r++) if (Math.abs(rows[r][col]) > Math.abs(rows[best][col])) best = r;
    [rows[col], rows[best]] = [rows[best], rows[col]];
    const pivot = rows[col][col];
    for (let r = 0; r < m; r++) {
      const f = r === col ? 0 : rows[r][col] / pivot;
      if (f) for (let k = col; k < m + 2; k++) rows[r][k] -= f * rows[col][k];
    }
  }
  const wx = rows.map((row, i) => row[m] / row[i]), wy = rows.map((row, i) => row[m + 1] / row[i]);
  return ([px, py]) => {
    const x = px * unit, y = py * unit;
    let u = wx[n] + wx[n + 1] * x + wx[n + 2] * y, v = wy[n] + wy[n + 1] * x + wy[n + 2] * y;
    for (let i = 0; i < n; i++) {
      const b = bend(x - centres[i][0], y - centres[i][1]);
      u += wx[i] * b;
      v += wy[i] * b;
    }
    return [u, v];
  };
}

export function straighten({ pad, wheel, level }: Straighten) {
  const body = ([x, y]: Pt): Pt => {
    const p: Pt = pad ? [x + pad[0], y + pad[1]] : [x, y];
    return level ? rotate(p, level.centre, level.angle) : p;
  };
  const points = wheel?.points;
  const photo = points?.map(([x, y]): Pt => [x, y]), shown = points?.map(([, , x, y]): Pt => [x, y]);
  let back: ((p: Pt) => Pt) | undefined;
  return {
    /** Original photo position to finished picture, for everything but a bent wheel. */
    body,
    /** The same, for things on the steering wheel. */
    onWheel: photo && shown ? spline(photo, shown) : body,
    /** Finished picture back to the levelled photo's position before levelling. */
    unlevel: (p: Pt) => (level ? rotate(p, level.centre, -level.angle) : p),
    /** A finished position back to where that part of the wheel is in the photo. */
    unwheel: (p: Pt): Pt => {
      if (!photo || !shown) return p;
      back ??= spline(shown, photo);
      return back(p);
    },
  };
}

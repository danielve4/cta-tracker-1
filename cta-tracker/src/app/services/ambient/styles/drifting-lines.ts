// Demo style: Drifting Lines. Faint contour lines, like a map of the lake bed, that turn about a
// degree a day and get wavier toward summer: a day is invisible, a month is a clear turn.
// Angular-free and self-contained: delete this file and its line in index.ts to drop it.

import { AmbientLayer, AmbientMoment, AmbientStyle, dayOfYear, summerness } from '../ambient';
import { markTile, n } from './marks';

/** The tile's side. Lines of any listed slope close up on a square tile (see `directions`). */
const L = 360;
/** Distance between neighbouring lines, in pixels. */
const SPACING = 26;
/** Points along a line, in pixels. */
const STEP = 6;

/**
 * Line directions that repeat on the tile: a line along (p, q), with p and q whole and sharing no
 * factor, comes back to where it started after p tiles across and q tiles down, so the pattern has
 * no seam at any of these angles. Up to 12 that gives a direction every few degrees.
 */
const directions: { p: number; q: number; angle: number }[] = (() => {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
  const out: { p: number; q: number; angle: number }[] = [{ p: 1, q: 0, angle: 0 }];
  for (let q = 1; q <= 12; q++) {
    for (let p = -12; p <= 12; p++) {
      if (gcd(p, q) === 1) {
        out.push({ p, q, angle: (Math.atan2(q, p) * 180) / Math.PI });
      }
    }
  }
  return out;
})();

/** The tile direction nearest an angle, lines having no front or back (so 0 and 180 are the same). */
export function nearestDirection(angle: number): { p: number; q: number; angle: number } {
  const target = ((angle % 180) + 180) % 180;
  const off = (a: number) => {
    const d = Math.abs(a - target) % 180;
    return Math.min(d, 180 - d);
  };
  return directions.reduce((best, d) => (off(d.angle) < off(best.angle) ? d : best));
}

/** The angle a day's lines aim for: one degree a day, round the year. */
export const driftAngle = (dayIndex: number) => dayIndex % 180;

/** The contour lines for a day, as SVG paths on one tile. */
export function contourMarks(angle: number, waviness: number): string {
  const { p, q } = nearestDirection(angle);
  const norm = Math.hypot(p, q);
  // On the tile, every line q·x − p·y = c with c a whole step of L/m repeats; m sets the spacing.
  const m = Math.max(1, Math.round(L / (SPACING * norm)));
  const ux = p / norm;
  const uy = q / norm;
  const nx = q / norm;
  const ny = -p / norm;
  const length = L * norm;
  const waves = Math.max(1, Math.round(length / 150));
  const amp = 1.5 + 7 * waviness;

  let d = '';
  for (let k = 0; k < m; k++) {
    // A point on line k: c / |n| along the normal.
    const c = (k * L) / m;
    const bx = (nx * c) / norm;
    const by = (ny * c) / norm;
    const phase = k * 0.55;
    let ox = Math.floor(bx / L) * L;
    let oy = Math.floor(by / L) * L;
    let px = bx;
    let py = by;
    d += `M${n(px - ox)},${n(py - oy)}`;
    for (let t = STEP; t <= length + 0.01; t += STEP) {
      const w = amp * Math.sin((2 * Math.PI * waves * t) / length + phase);
      const x = bx + ux * t + nx * w;
      const y = by + uy * t + ny * w;
      const wx = x - ox;
      const wy = y - oy;
      d += `L${n(wx)},${n(wy)}`;
      if (wx < 0 || wx >= L || wy < 0 || wy >= L) {
        // Left the tile: carry on from the matching point on the opposite edge.
        ox = Math.floor(x / L) * L;
        oy = Math.floor(y / L) * L;
        d += `M${n(px - ox)},${n(py - oy)}L${n(x - ox)},${n(y - oy)}`;
      }
      px = x;
      py = y;
    }
  }
  return `<path stroke-width='1' d='${d}'/>`;
}

const ALPHA = { light: 0.07, dark: 0.08 } as const;

/** Memoised by day: the tile only changes once a day. */
let cached: { key: string; marks: string } | null = null;

export function driftLayers({ day, ink }: AmbientMoment): AmbientLayer[] {
  const index = dayOfYear(day);
  const key = `${day.year}-${index}`;
  if (cached?.key !== key) {
    cached = { key, marks: contourMarks(driftAngle(index), summerness(day)) };
  }
  const image = markTile(L, cached.marks, ALPHA[ink], ink);
  return image ? [{ image }] : [];
}

export const DRIFTING_LINES_STYLE: AmbientStyle = {
  id: 'drifting-lines',
  name: 'Drifting Lines',
  about: 'Faint contour lines that turn about a degree a day and get wavier toward summer',
  layers: driftLayers
};

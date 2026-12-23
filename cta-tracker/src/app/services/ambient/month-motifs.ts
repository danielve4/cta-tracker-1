// Month Motifs, the background's style: each month has a faint pattern of its own, drawn from
// Chicago that month, and over the month one fades into the next on the same day-by-day step as the
// colour. Off with the Months switch. Angular-free.

import { AmbientLayer, AmbientMoment, AmbientStyle } from './ambient';
import { seededRandom, seedFrom } from '../texture/seeded-random';
import { MarkFinish, markTile, n } from './marks';

const S = 240;

/**
 * One month's marks. `lean` is the wind, -1 to 1 (left to right): each motif gives way to it in its
 * own way, and at 0 it is drawn exactly as on a still day.
 */
type Draw = (random: () => number, lean: number) => string;

const line = (points: [number, number][], width = 1) =>
  `<path stroke-width='${width}' d='M${points.map(([x, y]) => `${n(x)},${n(y)}`).join('L')}'/>`;

/** A wavy line across the whole tile, with whole waves so it meets itself at the edges. */
const waveAcross = (y: number, amp: number, waves: number, phase: number, width = 1) => {
  const pts: [number, number][] = [];
  for (let x = 0; x <= S; x += 8) {
    pts.push([x, y + amp * Math.sin((2 * Math.PI * waves * x) / S + phase)]);
  }
  return line(pts, width);
};

/** Short streaks of something light carried along the ground, longer and more of them the harder it blows. */
const streaks = (r: () => number, lean: number, count: number) => {
  let out = '';
  for (let k = 0; k < Math.round(Math.abs(lean) * count); k++) {
    const x = r() * S;
    const y = r() * S;
    const len = (10 + r() * 26) * Math.sign(lean);
    out += `<path stroke-width='${n(0.5 + r() * 0.5)}' d='M${n(x)},${n(y)}q${n(len / 2)},${n(-1.5 - r() * 2)} ${n(len)},${n(r() * 2)}'/>`;
  }
  return out;
};

/** The twelve motifs, January first. Each is drawn from its own fixed seed, so a month looks the same every year. */
const MOTIFS: readonly Draw[] = [
  // January, shelf ice: a crazed sheet, cracks joining jittered points with smaller cracks off them.
  // Ice does not bend, so the wind blows loose snow across it.
  (r, lean) => {
    const cells = 4;
    const step = S / cells;
    const pt: [number, number][][] = [];
    for (let i = 0; i <= cells; i++) {
      pt.push([]);
      for (let j = 0; j <= cells; j++) {
        // The last row and column repeat the first, so the cracks meet across the tile edge.
        const src = pt[i % cells]?.[j % cells];
        pt[i].push(i === cells || j === cells
          ? [(src ?? pt[i % cells][j % cells])[0] + (i === cells ? S : 0), (src ?? pt[i % cells][j % cells])[1] + (j === cells ? S : 0)]
          : [i * step + (r() - 0.5) * step * 0.6, j * step + (r() - 0.5) * step * 0.6]);
      }
    }
    for (let i = 0; i <= cells; i++) {
      for (let j = 0; j <= cells; j++) {
        if (i === cells && j === cells) { continue; }
        const base = i === cells ? [pt[0][j][0] + S, pt[0][j][1]] : j === cells ? [pt[i][0][0], pt[i][0][1] + S] : pt[i][j];
        pt[i][j] = base as [number, number];
      }
    }
    const jag = (a: [number, number], b: [number, number]): [number, number][] => [
      a,
      [a[0] + (b[0] - a[0]) / 3 + (r() - 0.5) * 6, a[1] + (b[1] - a[1]) / 3 + (r() - 0.5) * 6],
      [a[0] + (2 * (b[0] - a[0])) / 3 + (r() - 0.5) * 6, a[1] + (2 * (b[1] - a[1])) / 3 + (r() - 0.5) * 6],
      b
    ];
    let out = '';
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < cells; j++) {
        out += line(jag(pt[i][j], pt[i + 1][j]), 0.9);
        out += line(jag(pt[i][j], pt[i][j + 1]), 0.9);
        const [x, y] = pt[i][j];
        const a = r() * Math.PI * 2;
        out += line([[x, y], [x + Math.cos(a) * 14, y + Math.sin(a) * 14]], 0.6);
      }
    }
    return out + streaks(r, lean, 22);
  },
  // February, early dusk: long low bands of sky, falling gently to the right.
  (_, lean) => {
    const widths = [0.6, 1.8, 0.8, 1.2];
    let out = '';
    for (let i = 0; i < 16; i++) {
      const c = i * 15;
      const pts: [number, number][] = lean ? [] : [[0, c], [S, c + S / 4]];
      for (let x = 0; lean && x <= S; x += 8) {
        pts.push([x, c + x / 4 + 5 * lean * Math.sin((4 * Math.PI * x) / S + i * 0.5 * Math.PI)]);
      }
      out += line(pts, widths[i % 4]);
    }
    return out;
  },
  // March, river ripples: broken rings spreading out on the water, pushed downwind.
  (r, lean) => {
    let out = '';
    for (let k = 0; k < 4; k++) {
      const cx = r() * S;
      const cy = r() * S;
      for (let ring = 1; ring <= 4; ring++) {
        const rx = ring * 9;
        const dash = `${n(6 + r() * 18)} ${n(4 + r() * 10)}`;
        out += `<ellipse cx='${n(cx + lean * ring * 5)}' cy='${n(cy)}' rx='${n(rx * (1 + Math.abs(lean) * 0.25))}' ry='${n(rx * 0.42)}' stroke-width='0.9' stroke-dasharray='${dash}'/>`;
      }
    }
    return out;
  },
  // April, first leaves: small leaves scattered every which way, until the wind points them all one way.
  (r, lean) => {
    let out = '';
    for (let k = 0; k < 16; k++) {
      const len = 9 + r() * 6;
      const w = len * 0.45;
      const [x, y, turn] = [r() * S, r() * S, r() * 360];
      const downwind = ((90 * Math.sign(lean) - turn + 540) % 360) - 180;
      out += `<g transform='translate(${n(x)} ${n(y)}) rotate(${n(turn + downwind * Math.abs(lean) * 0.85)})'>`
        + `<path stroke-width='0.9' d='M0,0Q${n(w)},${n(-len / 2)} 0,${n(-len)}Q${n(-w)},${n(-len / 2)} 0,0M0,${n(-len * 0.15)}L0,${n(-len * 0.85)}'/></g>`;
    }
    return out;
  },
  // May, lilac: clusters of tiny florets, longer than they are wide, the tips nodding downwind.
  (r, lean) => {
    let out = '';
    for (let k = 0; k < 7; k++) {
      const cx = r() * S;
      const cy = r() * S;
      for (let f = 0; f < 14; f++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r());
        out += `<circle cx='${n(cx + Math.cos(a) * d * 8 + lean * 13 * (0.5 - (Math.sin(a) * d) / 2) ** 1.4 * 2)}' cy='${n(cy + Math.sin(a) * d * 15)}' r='${n(1.3 + r() * 1.1)}' stroke-width='0.8'/>`;
      }
    }
    return out;
  },
  // June, lake turquoise: low waves rolling in, higher when it blows.
  (r, lean) => {
    let out = '';
    for (let i = 0; i < 10; i++) {
      out += waveAcross(i * 24 + r() * 6, (2.5 + r() * 2.5) * (1 + Math.abs(lean) * 1.3), r() < 0.5 ? 2 : 3, r() * Math.PI * 2, 0.6 + r() * 0.8);
    }
    return out + streaks(r, lean, 18);
  },
  // July, sunset coral: suns going down, rings over a short horizon that turns choppy.
  (r, lean) => {
    let out = '';
    for (let k = 0; k < 3; k++) {
      const cx = (k + 0.5) * (S / 3) + (r() - 0.5) * 30;
      const cy = r() * S;
      for (let ring = 1; ring <= 5; ring++) {
        const rr = ring * 7;
        out += `<path stroke-width='0.9' d='M${n(cx - rr)},${n(cy)}A${rr},${rr} 0 0 1 ${n(cx + rr)},${n(cy)}'/>`;
      }
      out += line([[cx - 48, cy + 4], [cx + 48, cy + 4]], 0.7);
      for (let row = 1; row <= Math.round(Math.abs(lean) * 4); row++) {
        const x0 = cx - 44 + row * 7 * Math.sign(lean);
        out += `<path stroke-width='0.7' d='M${n(x0)},${n(cy + 4 + row * 5)}${'q5.5,-4 11,0'.repeat(8 - row)}'/>`;
      }
    }
    return out;
  },
  // August, prairie grass: blades leaning, and laid over by a real wind.
  (r, lean) => {
    let out = '';
    for (let k = 0; k < 46; k++) {
      const x = r() * S;
      const y = r() * S;
      const tall = 14 + r() * 18;
      const rest = 3 + r() * 9;
      const h = tall * (1 - Math.abs(lean) * 0.35);
      const over = rest * (1 - Math.abs(lean)) + lean * (tall * 0.75 + rest);
      out += `<path stroke-width='${n(0.6 + r() * 0.6)}' d='M${n(x)},${n(y)}Q${n(x + over * 0.3)},${n(y - h * (0.5 + Math.abs(lean) * 0.35))} ${n(x + over)},${n(y - h)}'/>`;
    }
    return out;
  },
  // September, ivy: tendrils curling, drawn out downwind.
  (r, lean) => {
    let out = '';
    for (let k = 0; k < 7; k++) {
      const cx = r() * S;
      const cy = r() * S;
      const dir = r() < 0.5 ? 1 : -1;
      const start = r() * Math.PI * 2;
      const pts: [number, number][] = [];
      for (let s = 0; s <= 30; s++) {
        const a = start + dir * s * 0.32;
        const rr = 13 - s * 0.38;
        pts.push([cx + Math.cos(a) * rr + lean * s * 0.9, cy + Math.sin(a) * rr]);
      }
      out += line(pts, 0.9);
      const [x, y] = pts[0];
      out += `<circle cx='${n(x)}' cy='${n(y)}' r='3.2' stroke-width='0.8'/>`;
    }
    return out;
  },
  // October, rust: speckle in drifts, like flaking paint, trailing off downwind.
  (r, lean) => {
    let out = '';
    for (let k = 0; k < 6; k++) {
      const cx = r() * S;
      const cy = r() * S;
      for (let d = 0; d < 18; d++) {
        const a = r() * Math.PI * 2;
        const dist = r() * r() * 34;
        out += `<circle fill='currentColor' stroke='none' cx='${n(cx + Math.cos(a) * dist + lean * dist * 2.2)}' cy='${n(cy + Math.sin(a) * dist * (1 - Math.abs(lean) * 0.4))}' r='${n(0.5 + r() * 1.3)}'/>`;
      }
    }
    return out;
  },
  // November, oak grain: the grain of a board, swerving round a knot, more wayward in a gale.
  (r, lean) => {
    const kx = r() * S;
    const ky = r() * S;
    const wrap = (d: number) => ((d + S * 1.5) % S) - S / 2;
    let out = '';
    for (let i = 0; i < 16; i++) {
      const c = i * 15 + r() * 4;
      const pts: [number, number][] = [];
      for (let y = 0; y <= S; y += 6) {
        const dx = wrap(c - kx);
        const dy = wrap(y - ky);
        const push = 16 * Math.exp(-(dx * dx) / 500 - (dy * dy) / 1400) * Math.sign(dx || 1);
        pts.push([c + 2.5 * Math.sin((4 * Math.PI * y) / S + i * 0.4) + 9 * lean * Math.sin((2 * Math.PI * y) / S + 1) + push, y]);
      }
      out += line(pts, 0.8);
    }
    for (let ring = 1; ring <= 3; ring++) {
      out += `<ellipse cx='${n(kx)}' cy='${n(ky)}' rx='${ring * 2.5}' ry='${ring * 5.5}' stroke-width='0.8'/>`;
    }
    return out;
  },
  // December, fir: sprigs of needles, bending from the stem up.
  (r, lean) => {
    let out = '';
    for (let k = 0; k < 9; k++) {
      const x = r() * S;
      const y = r() * S;
      const a = -Math.PI / 2 + (r() - 0.5) * 0.9;
      // The stem from its foot, a step at a time, turning further downwind the higher it goes.
      const stem: { x: number; y: number; a: number }[] = [{ x, y, a }];
      for (let s = 2; s <= 30; s += 2) {
        const last = stem[stem.length - 1];
        const turned = a + lean * 1.15 * (s / 30);
        stem.push({ x: last.x + Math.cos(turned) * 2, y: last.y + Math.sin(turned) * 2, a: turned });
      }
      out += line(lean ? stem.map(p => [p.x, p.y]) : [[x, y], [stem[15].x, stem[15].y]], 0.8);
      for (let s = 4; s <= 28; s += 4) {
        const p = stem[s / 2];
        const len = 7 - s * 0.12;
        for (const side of [1, -1]) {
          const na = p.a + side * 2.4;
          out += line([[p.x, p.y], [p.x + Math.cos(na) * len, p.y + Math.sin(na) * len]], 0.6);
        }
      }
    }
    return out;
  }
];

/** How strong a motif is at its truest, by which way the marks go. Dark marks need more to show on a pale ground. */
const ALPHA = { light: 0.11, dark: 0.12 } as const;

/** The lean is drawn in tenths, so a gust does not redraw the page for a change nobody could see. */
export const leanStep = (lean: number) => Math.round(lean * 10) / 10 || 0;

/** One month's motif as a tile. Memoised: there are only 12 drawings, and a few leans of each. */
const drawings = new Map<string, string>();
function motif(month: number, lean: number): string {
  const key = `${month}|${lean}`;
  let drawn = drawings.get(key);
  if (drawn === undefined) {
    drawn = MOTIFS[month](seededRandom(seedFrom(`motif-${month}`)), lean);
    drawings.set(key, drawn);
  }
  return drawn;
}

/** What the weather does to the month's marks. */
export interface MotifMood extends MarkFinish {
  /** The wind, -1 to 1. */
  lean?: number;
  /** Share of the marks' usual strength. */
  strength?: number;
}

export function motifLayers({ weights, ink, options }: AmbientMoment, mood: MotifMood = {}): AmbientLayer[] {
  const layers: AmbientLayer[] = [];
  if (!options.months) {
    return layers;
  }
  for (const [month, share] of [[weights.to, weights.t], [weights.from, 1 - weights.t]] as const) {
    const image = markTile(S, motif(month, leanStep(mood.lean ?? 0)), ALPHA[ink] * share * (mood.strength ?? 1), ink, mood);
    if (image) {
      layers.push({ image });
    }
  }
  return layers;
}

export const MONTH_MOTIFS_STYLE: AmbientStyle = { layers: moment => motifLayers(moment) };

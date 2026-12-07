// Demo style: Month Motifs. Each month has a faint pattern of its own, drawn from Chicago that
// month, and over the month one fades into the next on the same day-by-day step as the colour.
// Angular-free and self-contained: delete this file and its line in index.ts to drop it.

import { AmbientLayer, AmbientMoment, AmbientStyle } from '../ambient';
import { seededRandom, seedFrom } from '../../texture/seeded-random';
import { markTile, n } from './marks';

const S = 240;

type Draw = (random: () => number) => string;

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

/** The twelve motifs, January first. Each is drawn from its own fixed seed, so a month looks the same every year. */
const MOTIFS: readonly Draw[] = [
  // January, shelf ice: a crazed sheet, cracks joining jittered points with smaller cracks off them.
  r => {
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
    return out;
  },
  // February, early dusk: long low bands of sky, falling gently to the right.
  () => {
    const widths = [0.6, 1.8, 0.8, 1.2];
    let out = '';
    for (let i = 0; i < 16; i++) {
      const c = i * 15;
      out += line([[0, c], [S, c + S / 4]], widths[i % 4]);
    }
    return out;
  },
  // March, river ripples: broken rings spreading out on the water.
  r => {
    let out = '';
    for (let k = 0; k < 4; k++) {
      const cx = r() * S;
      const cy = r() * S;
      for (let ring = 1; ring <= 4; ring++) {
        const rx = ring * 9;
        const dash = `${n(6 + r() * 18)} ${n(4 + r() * 10)}`;
        out += `<ellipse cx='${n(cx)}' cy='${n(cy)}' rx='${rx}' ry='${n(rx * 0.42)}' stroke-width='0.9' stroke-dasharray='${dash}'/>`;
      }
    }
    return out;
  },
  // April, first leaves: small leaves scattered every which way.
  r => {
    let out = '';
    for (let k = 0; k < 16; k++) {
      const len = 9 + r() * 6;
      const w = len * 0.45;
      out += `<g transform='translate(${n(r() * S)} ${n(r() * S)}) rotate(${n(r() * 360)})'>`
        + `<path stroke-width='0.9' d='M0,0Q${n(w)},${n(-len / 2)} 0,${n(-len)}Q${n(-w)},${n(-len / 2)} 0,0M0,${n(-len * 0.15)}L0,${n(-len * 0.85)}'/></g>`;
    }
    return out;
  },
  // May, lilac: clusters of tiny florets, longer than they are wide.
  r => {
    let out = '';
    for (let k = 0; k < 7; k++) {
      const cx = r() * S;
      const cy = r() * S;
      for (let f = 0; f < 14; f++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r());
        out += `<circle cx='${n(cx + Math.cos(a) * d * 8)}' cy='${n(cy + Math.sin(a) * d * 15)}' r='${n(1.3 + r() * 1.1)}' stroke-width='0.8'/>`;
      }
    }
    return out;
  },
  // June, lake turquoise: low waves rolling in.
  r => {
    let out = '';
    for (let i = 0; i < 10; i++) {
      out += waveAcross(i * 24 + r() * 6, 2.5 + r() * 2.5, r() < 0.5 ? 2 : 3, r() * Math.PI * 2, 0.6 + r() * 0.8);
    }
    return out;
  },
  // July, sunset coral: suns going down, rings over a short horizon.
  r => {
    let out = '';
    for (let k = 0; k < 3; k++) {
      const cx = (k + 0.5) * (S / 3) + (r() - 0.5) * 30;
      const cy = r() * S;
      for (let ring = 1; ring <= 5; ring++) {
        const rr = ring * 7;
        out += `<path stroke-width='0.9' d='M${n(cx - rr)},${n(cy)}A${rr},${rr} 0 0 1 ${n(cx + rr)},${n(cy)}'/>`;
      }
      out += line([[cx - 48, cy + 4], [cx + 48, cy + 4]], 0.7);
    }
    return out;
  },
  // August, prairie grass: blades leaning in the wind.
  r => {
    let out = '';
    for (let k = 0; k < 46; k++) {
      const x = r() * S;
      const y = r() * S;
      const h = 14 + r() * 18;
      const lean = 3 + r() * 9;
      out += `<path stroke-width='${n(0.6 + r() * 0.6)}' d='M${n(x)},${n(y)}Q${n(x + lean * 0.3)},${n(y - h / 2)} ${n(x + lean)},${n(y - h)}'/>`;
    }
    return out;
  },
  // September, ivy: tendrils curling.
  r => {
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
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
      out += line(pts, 0.9);
      const [x, y] = pts[0];
      out += `<circle cx='${n(x)}' cy='${n(y)}' r='3.2' stroke-width='0.8'/>`;
    }
    return out;
  },
  // October, rust: speckle in drifts, like flaking paint.
  r => {
    let out = '';
    for (let k = 0; k < 6; k++) {
      const cx = r() * S;
      const cy = r() * S;
      for (let d = 0; d < 18; d++) {
        const a = r() * Math.PI * 2;
        const dist = r() * r() * 34;
        out += `<circle fill='currentColor' stroke='none' cx='${n(cx + Math.cos(a) * dist)}' cy='${n(cy + Math.sin(a) * dist)}' r='${n(0.5 + r() * 1.3)}'/>`;
      }
    }
    return out;
  },
  // November, oak grain: the grain of a board, swerving round a knot.
  r => {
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
        pts.push([c + 2.5 * Math.sin((4 * Math.PI * y) / S + i * 0.4) + push, y]);
      }
      out += line(pts, 0.8);
    }
    for (let ring = 1; ring <= 3; ring++) {
      out += `<ellipse cx='${n(kx)}' cy='${n(ky)}' rx='${ring * 2.5}' ry='${ring * 5.5}' stroke-width='0.8'/>`;
    }
    return out;
  },
  // December, fir: sprigs of needles.
  r => {
    let out = '';
    for (let k = 0; k < 9; k++) {
      const x = r() * S;
      const y = r() * S;
      const a = -Math.PI / 2 + (r() - 0.5) * 0.9;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      out += line([[x, y], [x + ux * 30, y + uy * 30]], 0.8);
      for (let s = 4; s <= 28; s += 4) {
        const px = x + ux * s;
        const py = y + uy * s;
        const len = 7 - s * 0.12;
        for (const side of [1, -1]) {
          const na = a + side * 2.4;
          out += line([[px, py], [px + Math.cos(na) * len, py + Math.sin(na) * len]], 0.6);
        }
      }
    }
    return out;
  }
];

/** How strong a motif is at its truest, by which way the marks go. Dark marks need more to show on a pale ground. */
const ALPHA = { light: 0.075, dark: 0.085 } as const;

/** One month's motif as a tile, at a share of its full strength. Memoised: there are only 12 drawings. */
const drawings = new Map<number, string>();
function motif(month: number): string {
  let drawn = drawings.get(month);
  if (drawn === undefined) {
    drawn = MOTIFS[month](seededRandom(seedFrom(`motif-${month}`)));
    drawings.set(month, drawn);
  }
  return drawn;
}

export function motifLayers({ weights, ink }: AmbientMoment): AmbientLayer[] {
  const layers: AmbientLayer[] = [];
  for (const [month, share] of [[weights.to, weights.t], [weights.from, 1 - weights.t]] as const) {
    const image = markTile(S, motif(month), ALPHA[ink] * share, ink);
    if (image) {
      layers.push({ image });
    }
  }
  return layers;
}

export const MONTH_MOTIFS_STYLE: AmbientStyle = {
  id: 'month-motifs',
  name: 'Month Motifs',
  about: 'A faint pattern for each month, like shelf ice, ripples or prairie grass, fading into the next',
  layers: motifLayers
};

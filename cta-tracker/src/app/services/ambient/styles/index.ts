// The background demos Settings offers, so the owner can compare them and keep one. Once one is
// picked the rest go: delete their files and their lines here.
//
// A demo is anything with an id, a name and a `page(ms, theme, options)` that returns what <html>
// wears (`AmbientPage`). Styles built from hooks (`AmbientStyle`, see ambient.ts) become demos
// through `fromStyle`, which runs them through `ambientPage` with the usual wash, plaster and fill.

import { AmbientOptions, AmbientPage, AmbientStyle, AmbientTheme, PLAIN_STYLE, ambientPage } from '../ambient';
import { DRIFTING_LINES_STYLE } from './drifting-lines';
import { MONTH_MOTIFS_STYLE } from './month-motifs';
import { RISING_TIDE_STYLE } from './rising-tide';
import { SEASONAL_GRAIN_STYLE } from './seasonal-grain';
import { SEASON_STYLES } from '../seasons/seasons';

export interface AmbientDemo {
  /** Stable id, saved under `ambient-style`. */
  id: string;
  /** What Settings calls it. */
  name: string;
  /** One line on what changes, for Settings. */
  about?: string;
  /** What <html> wears at an instant on a theme. `options` carries the Month Colours and Daylight switches. */
  page(ms: number, theme: AmbientTheme, options: AmbientOptions): AmbientPage;
}

/** A hook-based style as a demo. */
export function fromStyle(style: AmbientStyle): AmbientDemo {
  return {
    id: style.id,
    name: style.name,
    about: style.about,
    page: (ms, theme, options) => ambientPage(ms, theme, options, style)
  };
}

/** What Settings lists, in order. The first is the default. */
export const AMBIENT_DEMOS: readonly AmbientDemo[] = [
  fromStyle(PLAIN_STYLE),
  fromStyle(MONTH_MOTIFS_STYLE),
  fromStyle(DRIFTING_LINES_STYLE),
  fromStyle(RISING_TIDE_STYLE),
  fromStyle(SEASONAL_GRAIN_STYLE),
  ...SEASON_STYLES.map(fromStyle)
];

export const DEFAULT_AMBIENT_DEMO = AMBIENT_DEMOS[0].id;

/** The demo with this id, or the default for an id from a build that offered other demos. */
export function ambientDemo(id: string | null): AmbientDemo {
  return AMBIENT_DEMOS.find(d => d.id === id) ?? AMBIENT_DEMOS[0];
}

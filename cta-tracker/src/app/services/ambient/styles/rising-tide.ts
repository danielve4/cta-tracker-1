// Demo style: Rising Tide. Next month's colour fills the screen from the bottom, its edge a little
// higher every day, so where the edge sits says how far into the month it is. On the 15th the
// screen is this month's colour; by the next 15th the tide has reached the top.
// Angular-free and self-contained: delete this file and its line in index.ts to drop it.

import { AmbientLayer, AmbientMoment, AmbientStyle, Oklab, hex, monthGround, oklabToRgb } from '../ambient';

/** The tide's two colours are a little stronger than the plain month colours, so its edge can be seen. */
const BOOST = 1.6;

const boosted = (month: number, moment: AmbientMoment): Oklab => {
  const { l, a, b } = monthGround(month, moment.theme, moment.nightShift);
  return { l, a: a * BOOST, b: b * BOOST };
};

/** Half the height of the soft band between the two colours, in percent of the screen. */
const EDGE = 9;

/**
 * Where the tide's edge is, in percent from the top: 100 when it has only just started, 0 when it
 * has filled the screen.
 */
export const tideLine = (t: number) => Math.round((1 - t) * 1000) / 10;

/** The ground is next month's colour, so a long page carries on in it below the first screen. */
function tideGround(moment: AmbientMoment): Oklab {
  return moment.options.months ? boosted(moment.weights.to, moment) : moment.ground;
}

/** This month's colour over the top of the screen, fading out at the tide's edge. */
function tideLayers(moment: AmbientMoment): AmbientLayer[] {
  const { weights, options } = moment;
  if (!options.months) {
    return [];
  }
  const above = hex(oklabToRgb(boosted(weights.from, moment)));
  const edge = tideLine(weights.t);
  const clear = `${above}00`;
  return [{
    image: `linear-gradient(to bottom, ${above} 0%, ${above} ${Math.max(0, edge - EDGE)}%, ${clear} ${edge + EDGE}%, ${clear} 100%)`,
    repeat: 'no-repeat',
    size: '100% 100%'
  }];
}

export const RISING_TIDE_STYLE: AmbientStyle = {
  id: 'rising-tide',
  name: 'Rising Tide',
  about: 'Next month\'s colour rises from the bottom, a little higher every day',
  ground: tideGround,
  layers: tideLayers
};

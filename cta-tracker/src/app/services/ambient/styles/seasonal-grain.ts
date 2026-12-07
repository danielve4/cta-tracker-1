// Demo style: Seasonal Grain. The plaster changes character through the year: fine and frosty,
// with a sparkle, in January; soft, broad and cloudy in July. It moves a step a day between the two.
// Angular-free and self-contained: delete this file and its line in index.ts to drop it.

import { AmbientMoment, AmbientStyle, summerness } from '../ambient';
import { Ink } from '../../texture/surface-texture';
import { seededRandom, seedFrom, svgImage } from '../../texture/seeded-random';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const f = (value: number, digits = 3) => +value.toFixed(digits);

/**
 * The grain for a point in the year: `summer` is 0 in mid January and 1 in mid July. Frost is a
 * fine grain whose alpha ramp is steep, so only its peaks show, as glints; summer is a coarse,
 * gentle grain over wide cloudy mottling.
 */
export function seasonalGrain(seed: number, ink: Ink, summer: number): string {
  const random = seededRandom(seed);
  const c = ink === 'light' ? 1 : 0;
  const noiseSeed = () => Math.floor(random() * 9000) + 1;
  // Dark marks on a pale ground need a little more to be seen.
  const k = ink === 'dark' ? 1.15 : 1;

  const grainFreq = f(lerp(1.25, 0.42, summer));
  const grainOctaves = summer < 0.5 ? 1 : 2;
  // Steep (glints) in winter, shallow (an even tooth) in summer. Centre on the noise's mean of 0.5.
  const grainScale = lerp(0.85, 0.34, summer) * k;
  const grainOffset = -grainScale * lerp(0.6, 0.36, summer);

  const mottleFreq = f(lerp(0.02, 0.0055, summer), 4);
  const mottleScale = lerp(0.06, 0.22, summer) * k;
  const mottleOffset = -mottleScale * 0.42;

  const size = 320;
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>`
    + `<filter id='g' x='0' y='0' width='100%' height='100%'>`
    + `<feTurbulence type='fractalNoise' baseFrequency='${grainFreq}' numOctaves='${grainOctaves}' seed='${noiseSeed()}' stitchTiles='stitch'/>`
    + `<feColorMatrix values='0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 ${f(grainScale)} ${f(grainOffset, 4)}'/></filter>`
    + `<filter id='m' x='0' y='0' width='100%' height='100%'>`
    + `<feTurbulence type='fractalNoise' baseFrequency='${mottleFreq}' numOctaves='3' seed='${noiseSeed()}' stitchTiles='stitch'/>`
    + `<feColorMatrix values='0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 ${f(mottleScale)} ${f(mottleOffset, 4)}'/></filter>`
    + `<rect width='${size}' height='${size}' filter='url(#m)'/>`
    + `<rect width='${size}' height='${size}' filter='url(#g)'/></svg>`
  );
}

export const SEASONAL_GRAIN_STYLE: AmbientStyle = {
  id: 'seasonal-grain',
  name: 'Seasonal Grain',
  about: 'The texture turns fine and frosty in winter, soft and broad in summer',
  plaster: ({ day, ink }: AmbientMoment) => seasonalGrain(seedFrom(`grain-${day.year}`), ink, summerness(day))
};

// Builds src/assets/art/catalog.json: the public-domain Art Institute of Chicago works the arrivals
// screens draw from. Run by hand (`npm run art:catalog`), never as part of the build, so the app
// makes no search calls at runtime and a museum API outage cannot break a deploy.
//
// Three sources:
//   - one pool per train line, chosen by hue so the art sits with the line's colour
//   - one pool for buses, which have no line colour: works made in or about Chicago
//   - scripts/art/art-places.json, hand-curated works tied to a particular stop
//
// The API's `color` is one notable colour, not always the dominant one, and nothing here looks at
// the images. So the script also writes tmp/art-review.html, a contact sheet to check by eye; ids
// struck there go in scripts/art/art-rejected.json and the next run leaves them out.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLACES_PATH = resolve(ROOT, 'scripts/art/art-places.json');
const REJECTED_PATH = resolve(ROOT, 'scripts/art/art-rejected.json');
const CATALOG_PATH = resolve(ROOT, 'src/assets/art/catalog.json');
const REVIEW_PATH = resolve(ROOT, 'tmp/art-review.html');

const API = 'https://api.artic.edu/api/v1/artworks';
// The museum asks automated clients to identify themselves; a generic name, no contact details.
const HEADERS = { 'Content-Type': 'application/json', 'AIC-User-Agent': 'cta-tracker-catalog-script' };
const FIELDS = [
  'id', 'title', 'artist_title', 'date_display', 'image_id', 'color', 'thumbnail',
  'artwork_type_title', 'subject_titles', 'place_of_origin', 'is_public_domain'
];

const PER_LINE = 12;
const BUS_POOL = 24;
const MAX_PER_ARTIST = 2;
/**
 * Works with no named maker are mostly textile fragments, which the hue search loves (a red
 * damask is nothing but red). A few are welcome; a pool of them is a wall of swatches.
 */
const MAX_ANONYMOUS = 3;
/** How many of the museum's own top-ranked matches to consider per line before filtering. */
const CANDIDATES = 100;

/**
 * Hue windows around each line's CTA colour, keyed by the line codes the app uses (`rt`).
 * `h` may wrap past 360. Saturation and lightness keep close hues apart: Orange from Brown,
 * Pink from Red.
 *
 * `rare` marks colours the collection barely holds. Purple is the extreme: about a dozen
 * public-domain works carry it over even 1% of the image. Those lines take a wider window, any
 * type of work, and one further coverage step.
 */
const LINES = {
  Red:  { h: [340, 365], s: [50, 100], l: [25, 55] },
  Blue: { h: [185, 215], s: [40, 100], l: [30, 65] },
  Brn:  { h: [15, 35],   s: [30, 100], l: [15, 45] },
  G:    { h: [85, 165],  s: [30, 100], l: [20, 60] },
  Org:  { h: [8, 28],    s: [65, 100], l: [46, 70] },
  P:    { h: [235, 300], s: [20, 100], l: [15, 65], rare: true },
  Pink: { h: [320, 350], s: [35, 100], l: [55, 80], rare: true },
  Y:    { h: [42, 62],   s: [60, 100], l: [45, 70] }
};
// Never down to zero: with no floor the tag can be a speck, like the purple ink of an inventory
// number on an orange textile. A short pool is better than a wrong one.
const COVER_STEPS = [0.05, 0.02, 0.01];
const RARE_COVER_STEP = 0.004;

const WORK_TYPES = ['Painting', 'Print', 'Drawing and Watercolor', 'Textile', 'Photograph'];

/**
 * A text-only screen for a transit app opened in public. It reads titles, subjects and alt text,
 * so it is a first pass; the review sheet is the real check.
 */
const DENY = /\b(nude|nudes|naked|corpse|execution|beheading|martyrdom|crucifixion|massacre|rape|suicide|skull|slave|slaves|slavery|war|scaffold|[eé]chafaud)\b/i;

async function search(body) {
  const response = await fetch(`${API}/search`, {
    method: 'POST', headers: HEADERS, body: JSON.stringify({ fields: FIELDS, ...body })
  });
  if (!response.ok) {
    throw new Error(`Search failed: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

function hueRanges([from, to]) {
  return to <= 360
    ? [{ range: { 'color.h': { gte: from, lte: to } } }]
    : [{ range: { 'color.h': { gte: from, lte: 360 } } }, { range: { 'color.h': { gte: 0, lte: to - 360 } } }];
}

function lineQuery(spec, minCover) {
  return {
    limit: CANDIDATES,
    query: {
      bool: {
        filter: [
          { term: { is_public_domain: true } },
          { exists: { field: 'image_id' } },
          ...(spec.rare ? [] : [{ terms: { 'artwork_type_title.keyword': WORK_TYPES } }]),
          { bool: { should: hueRanges(spec.h), minimum_should_match: 1 } },
          { range: { 'color.s': { gte: spec.s[0], lte: spec.s[1] } } },
          { range: { 'color.l': { gte: spec.l[0], lte: spec.l[1] } } },
          { range: { 'color.percentage': { gte: minCover } } }
        ]
      }
    }
  };
}

/** Whether a raw API record has everything the app shows and passes the text screen. */
function usable(raw, rejected) {
  const thumb = raw.thumbnail;
  if (!raw.is_public_domain || !raw.image_id || !raw.title || !raw.color) return false;
  if (!thumb?.lqip || !thumb.alt_text || !thumb.width || !thumb.height) return false;
  if (rejected.has(raw.id)) return false;
  // The plate and the gallery view both struggle with scrolls and friezes.
  const ratio = thumb.width / thumb.height;
  if (ratio < 0.5 || ratio > 2.2) return false;
  const text = [raw.title, thumb.alt_text, ...(raw.subject_titles ?? [])].join(' ');
  return !DENY.test(text);
}

function toWork(raw) {
  return {
    id: raw.id,
    title: raw.title,
    artist: raw.artist_title ?? null,
    // Some dates are several lines (built, demolished, reconstructed).
    date: raw.date_display?.replace(/\s+/g, ' ').trim() ?? null,
    imageId: raw.image_id,
    width: raw.thumbnail.width,
    height: raw.thumbnail.height,
    alt: raw.thumbnail.alt_text,
    lqip: raw.thumbnail.lqip,
    color: { h: raw.color.h, s: raw.color.s, l: raw.color.l }
  };
}

/**
 * Takes from `candidates` in order (the museum's own ranking), keeping the pool varied: at most
 * MAX_PER_ARTIST by one artist, MAX_ANONYMOUS with no named maker, and no title twice.
 */
function takeVaried(candidates, count, taken = []) {
  const picked = [];
  const perArtist = new Map();
  const titles = new Set();
  const add = raw => {
    if (picked.length >= count || picked.some(p => p.id === raw.id) || titles.has(raw.title)) return;
    const artist = raw.artist_title ?? '';
    const seen = perArtist.get(artist) ?? 0;
    if (seen >= (artist ? MAX_PER_ARTIST : MAX_ANONYMOUS)) return;
    perArtist.set(artist, seen + 1);
    titles.add(raw.title);
    picked.push(raw);
  };
  taken.forEach(add);
  candidates.forEach(add);
  return picked;
}

async function buildLinePool(spec, rejected) {
  let picked = [];
  for (const minCover of spec.rare ? [...COVER_STEPS, RARE_COVER_STEP] : COVER_STEPS) {
    const { data } = await search(lineQuery(spec, minCover));
    picked = takeVaried(data.filter(raw => usable(raw, rejected)), PER_LINE, picked);
    if (picked.length >= PER_LINE) break;
  }
  return picked;
}

async function buildBusPool(rejected) {
  // The "Chicago" subject alone also tags works for their donors or exhibition history, so a work
  // must also have been made here or name the city.
  const candidates = [];
  for (let page = 1; page <= 3; page++) {
    const { data } = await search({
      limit: 100, page,
      query: {
        bool: {
          filter: [
            { term: { is_public_domain: true } },
            { exists: { field: 'image_id' } },
            { term: { 'subject_titles.keyword': 'Chicago' } }
          ]
        }
      }
    });
    candidates.push(...data);
    if (data.length < 100) break;
  }
  const local = candidates.filter(raw =>
    usable(raw, rejected) && (raw.place_of_origin === 'Chicago' || /chicago/i.test(raw.title)));
  return takeVaried(local, BUS_POOL);
}

async function fetchPlaceWorks(places, rejected) {
  const ids = [...new Set([...Object.values(places.train), ...Object.values(places.bus)].map(p => p.artworkId))];
  if (ids.length === 0) return [];
  const response = await fetch(`${API}?ids=${ids.join(',')}&limit=${ids.length}&fields=${FIELDS.join(',')}`, { headers: HEADERS });
  if (!response.ok) {
    throw new Error(`Place lookup failed: ${response.status}`);
  }
  const { data } = await response.json();
  for (const id of ids) {
    const raw = data.find(work => work.id === id);
    // A curated pick is deliberate: skip the aspect and text screens, but never the licence.
    if (!raw?.is_public_domain || !raw.image_id || !raw.thumbnail?.lqip || !raw.thumbnail?.alt_text) {
      throw new Error(`art-places.json: artwork ${id} is missing, not public domain, or has no image`);
    }
    if (rejected.has(id)) {
      throw new Error(`art-places.json: artwork ${id} is also in art-rejected.json`);
    }
  }
  return data;
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

function reviewPage(catalog, sections) {
  const figure = id => {
    const work = catalog.works[id];
    return `<figure><img loading="lazy" src="${catalog.iiifUrl}/${work.imageId}/full/400,/0/default.jpg" alt="">
      <figcaption><b>${work.id}</b> ${escapeHtml(work.title)}<br>${escapeHtml(work.artist ?? 'Unknown')}, ${escapeHtml(work.date ?? '')}
      <span class="swatch" style="background:hsl(${work.color.h} ${work.color.s}% ${work.color.l}%)"></span></figcaption></figure>`;
  };
  const blocks = sections.map(({ title, swatch, ids }) =>
    `<h2>${swatch ? `<span class="swatch" style="background:${swatch}"></span>` : ''}${escapeHtml(title)} (${ids.length})</h2>
     <div class="grid">${ids.map(figure).join('')}</div>`);
  return `<!doctype html><meta charset="utf-8"><title>Art catalog review</title>
<style>
  body { font: 14px system-ui; margin: 24px; background: #111; color: #eee; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; }
  figure { margin: 0; } img { width: 100%; height: 200px; object-fit: contain; background: #222; }
  figcaption { font-size: 12px; margin-top: 4px; }
  .swatch { display: inline-block; width: 14px; height: 14px; border-radius: 50%; vertical-align: -2px; margin: 0 6px; }
</style>
<h1>Art catalog review</h1>
<p>Each caption starts with the artwork id and ends with the colour the museum tagged. To strike a
work, add its id to scripts/art/art-rejected.json and run <code>npm run art:catalog</code> again.</p>
${blocks.join('\n')}`;
}

const LINE_SWATCHES = {
  Red: 'rgb(198,12,48)', Blue: 'rgb(0,161,222)', Brn: 'rgb(98,54,27)', G: 'rgb(0,155,58)',
  Org: 'rgb(249,70,28)', P: 'rgb(82,35,152)', Pink: 'rgb(226,126,166)', Y: 'rgb(249,227,0)'
};

async function main() {
  const places = JSON.parse(await readFile(PLACES_PATH, 'utf8'));
  const rejected = new Set(JSON.parse(await readFile(REJECTED_PATH, 'utf8')).ids);

  const works = {};
  const keep = raws => raws.map(raw => {
    works[raw.id] = toWork(raw);
    return raw.id;
  });

  const lines = {};
  for (const [line, spec] of Object.entries(LINES)) {
    lines[line] = keep(await buildLinePool(spec, rejected));
    console.log(`${line.padEnd(5)} ${lines[line].length} works`);
    if (lines[line].length === 0) {
      throw new Error(`No works found for the ${line} line`);
    }
  }

  const bus = keep(await buildBusPool(rejected));
  console.log(`Bus   ${bus.length} works`);
  if (bus.length === 0) {
    throw new Error('No works found for the bus pool');
  }

  keep(await fetchPlaceWorks(places, rejected));
  const placeIds = group => Object.fromEntries(
    Object.entries(group).map(([stopId, place]) => [stopId, place.artworkId]));
  const catalog = {
    source: 'Art Institute of Chicago, public domain (CC0)',
    iiifUrl: 'https://www.artic.edu/iiif/2',
    works,
    lines,
    bus,
    places: { train: placeIds(places.train), bus: placeIds(places.bus) }
  };

  await mkdir(dirname(CATALOG_PATH), { recursive: true });
  await writeFile(CATALOG_PATH, JSON.stringify(catalog) + '\n');

  const placeWorkIds = [...new Set([...Object.values(catalog.places.train), ...Object.values(catalog.places.bus)])];
  await mkdir(dirname(REVIEW_PATH), { recursive: true });
  await writeFile(REVIEW_PATH, reviewPage(catalog, [
    { title: 'Place matches', ids: placeWorkIds },
    ...Object.entries(lines).map(([line, ids]) => ({ title: `${line} line`, swatch: LINE_SWATCHES[line], ids })),
    { title: 'Bus (Chicago)', ids: bus }
  ]));

  console.log(`${Object.keys(works).length} works -> ${CATALOG_PATH}`);
  console.log(`Review sheet -> ${REVIEW_PATH}`);
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});

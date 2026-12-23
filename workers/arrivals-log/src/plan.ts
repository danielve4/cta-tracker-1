// Which stops the log watches, worked out from CTA's own lists rather than written down: every
// station of each train line, and stops spread evenly along each bus route, both ways.

/** One call to the API proxy, and the stops its answer covers. */
export interface Batch {
  kind: 'train' | 'bus';
  route: string;
  stops: string[];
}

export interface Plan {
  madeAt: number;
  /** The settings it was made from, so a change to them makes a new one. */
  settings: string;
  batches: Batch[];
}

export interface Settings {
  trainLines: string[];
  busRoutes: string[];
  busStopsPerDirection: number;
}

interface TrainData {
  stopSequences?: Record<string, { stops?: string[] }>;
}

interface BusPattern {
  rtdir: string;
  dtrid?: string;
  pt?: { seq: number; typ: string; stpid?: string | number }[];
}

interface PatternsAnswer {
  ptr?: BusPattern[];
}

/** Train Tracker's `mapid` takes four stations, Bus Tracker's `stpid` ten stops. */
const STATIONS_PER_CALL = 4;
const STOPS_PER_CALL = 10;
/** Calls a run may make, well inside what one Worker run is allowed. */
export const MAX_BATCHES = 24;

const LINE_NAMES: Record<string, string> = {
  Red: 'Red Line',
  Blue: 'Blue Line',
  Brn: 'Brown Line',
  G: 'Green Line',
  Org: 'Orange Line',
  P: 'Purple Line',
  Pink: 'Pink Line',
  Y: 'Yellow Line'
};

export function settingsKey(settings: Settings): string {
  return `${settings.trainLines.join(',')}|${settings.busRoutes.join(',')}|${settings.busStopsPerDirection}`;
}

export function trainBatches(data: unknown, line: string): Batch[] {
  const stations = (data as TrainData | null)?.stopSequences?.[LINE_NAMES[line] ?? line]?.stops ?? [];
  return chunk([...new Set(stations.map(String))], STATIONS_PER_CALL).map(stops => ({ kind: 'train', route: line, stops }));
}

export function busBatches(data: unknown, route: string, perDirection: number): Batch[] {
  const patterns = (data as PatternsAnswer | null)?.ptr ?? [];
  const directions = [...new Set(patterns.map(pattern => pattern.rtdir))];
  const stops = directions.flatMap(direction => {
    // The longest regular pattern covers the most buses; a detour's only when there is no other.
    const longest = patterns
      .filter(pattern => pattern.rtdir === direction)
      .map(pattern => ({ detour: !!pattern.dtrid, stops: stopsOf(pattern) }))
      .sort((a, b) => Number(a.detour) - Number(b.detour) || b.stops.length - a.stops.length)[0];
    return spread(longest?.stops ?? [], perDirection);
  });
  return chunk([...new Set(stops)], STOPS_PER_CALL).map(part => ({ kind: 'bus', route, stops: part }));
}

/** A pattern's stop numbers in the order the bus serves them. */
function stopsOf(pattern: BusPattern): string[] {
  return [...(pattern.pt ?? [])]
    .sort((a, b) => a.seq - b.seq)
    .filter(point => point.typ === 'S' && point.stpid !== undefined && point.stpid !== null)
    .map(point => String(point.stpid));
}

/** `count` entries spread evenly over the list, each in the middle of its share of it. */
export function spread(list: string[], count: number): string[] {
  if (list.length <= count) {
    return list;
  }
  return Array.from({ length: count }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / count)]);
}

function chunk<T>(list: T[], size: number): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < list.length; i += size) {
    parts.push(list.slice(i, i + size));
  }
  return parts;
}

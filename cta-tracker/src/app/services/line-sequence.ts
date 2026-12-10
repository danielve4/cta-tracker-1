// A train line's stations in order, for counting or drawing the stops between two of them.
//
// `stops` lists every station on the line once, so on a line with two branches (the Green Line south
// of Garfield) one branch follows the other and the stations between a trunk station and the second
// branch would take in the first branch too. The line's patterns are real runs of stations, so the
// busiest one that serves every station asked about is used; the merged list only when none does,
// or when the data predates patterns.
//
// Angular-free and unit-tested.

import { CTAComprehensiveData, TRAIN_ROUTE_ID_TO_LINE_NAME } from '../trainResponse';

export function lineSequence(
  data: CTAComprehensiveData | null | undefined,
  routeId: string,
  ...stationIds: string[]
): string[] | undefined {
  const sequence = data?.stopSequences?.[TRAIN_ROUTE_ID_TO_LINE_NAME[routeId]];
  if (!sequence) {
    return undefined;
  }
  const wanted = stationIds.filter(Boolean);
  if (wanted.length) {
    const pattern = (sequence.patterns ?? []).find(p => wanted.every(id => p.stops?.includes(id)));
    if (pattern) {
      return pattern.stops;
    }
  }
  return sequence.stops;
}

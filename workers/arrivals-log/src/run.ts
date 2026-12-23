import { chicagoOffsetSeconds, readBuses, readTrains } from './cta';
import { busBatches, busCalls, labelOf, MAX_BATCHES, settingsKey, trainBatches, type Batch, type Plan, type Settings } from './plan';
import type { LogState, Store } from './store';
import { BLIND_S, track, type Answer } from './tracker';

/** Asks the API proxy for a path such as `/busstoparrivals?stopId=1,2`. */
export type AskCta = (path: string) => Promise<Response>;

export interface RunDeps {
  store: Store;
  ask: AskCta;
  settings: Settings;
  keepDays: number;
  /** Epoch seconds. */
  now: () => number;
}

export interface RunResult {
  asked: number;
  failed: number;
  saved: number;
  onTheWay: number;
}

const DAY_S = 86_400;

/** One minute's look: ask for every watched stop, save the visits that ended, remember the rest. */
export async function run(deps: RunDeps): Promise<RunResult> {
  const { store, now } = deps;
  const startedAt = now();
  const loaded = await store.load();
  const problems: string[] = [];
  const plan = await currentPlan(deps, loaded.plan, startedAt, problems);

  const offset = chicagoOffsetSeconds(startedAt);
  const answers = await Promise.all(plan.batches.map(batch => askBatch(deps.ask, batch, offset, problems)));
  const answered = answers.filter((answer): answer is Answer => answer !== null);
  const lookedAt = now();

  const previous = loaded.state;
  const gap = previous ? startedAt - previous.lastRunAt : 0;
  // After a long gap nobody can say when the vehicles on their way came, so the log starts over.
  const pending = previous && gap <= BLIND_S ? previous.pending : {};
  const tracked = track(pending, answered, lookedAt);

  const saved = { arrived: 0, vanished: 0, canceled: 0, scheduled: 0, ...previous?.saved };
  for (const visit of tracked.visits) {
    saved[visit.outcome] += 1;
  }
  const state: LogState = {
    startedAt: previous?.startedAt ?? startedAt,
    lastRunAt: startedAt,
    pending: tracked.pending,
    saved,
    missedMinutes: (previous?.missedMinutes ?? 0) + Math.max(0, Math.round(gap / 60) - 1)
      + (plan.batches.length > 0 && answered.length === 0 ? 1 : 0),
    lastProblem: problems.length ? { at: startedAt, what: problems[0] } : previous?.lastProblem ?? null
  };
  await store.save(state, tracked.visits);
  return {
    asked: plan.batches.length,
    failed: plan.batches.length - answered.length,
    saved: tracked.visits.length,
    onTheWay: Object.keys(tracked.pending).length
  };
}

/** The saved plan, made again once a day (CTA moves stops) and when the settings change. */
async function currentPlan(deps: RunDeps, saved: Plan | null, now: number, problems: string[]): Promise<Plan> {
  const settings = settingsKey(deps.settings);
  const usable = saved?.settings === settings ? saved : null;
  if (usable && now - usable.madeAt < DAY_S) {
    return usable;
  }
  // Named stops first: they are the ones asked for by number, so they are never the ones over the limit.
  const batches: Batch[] = busCalls(deps.settings.busStops, null);
  try {
    if (deps.settings.trainLines.length) {
      const data = await askJson(deps.ask, '/traindata');
      for (const line of deps.settings.trainLines) {
        batches.push(...required(trainBatches(data, line), `stations for ${line}`));
      }
    }
    for (const route of deps.settings.busRoutes) {
      const data = await askJson(deps.ask, `/buspatterns?route=${encodeURIComponent(route)}`);
      batches.push(...required(busBatches(data, route, deps.settings.busStopsPerDirection), `stops for ${route}`));
    }
  } catch (error) {
    // Yesterday's list is still right for nearly every stop. Without one there is nothing to watch.
    problems.push(`plan: ${message(error)}`);
    return usable ?? { madeAt: 0, settings, batches: [] };
  }
  if (batches.length > MAX_BATCHES) {
    problems.push(`plan: ${batches.length} calls a minute is over the limit of ${MAX_BATCHES}, so some stops are not watched`);
  }
  const plan = { madeAt: now, settings, batches: batches.slice(0, MAX_BATCHES) };
  await deps.store.savePlan(plan);
  const stops = new Set([...batches, ...(saved?.batches ?? [])].flatMap(batch => batch.stops));
  await deps.store.prune([...stops], now - deps.keepDays * DAY_S);
  return plan;
}

function required(batches: Batch[], what: string): Batch[] {
  if (!batches.length) {
    throw new Error(`no ${what}`);
  }
  return batches;
}

async function askBatch(ask: AskCta, batch: Batch, offset: number, problems: string[]): Promise<Answer | null> {
  const path = batch.kind === 'train' ? '/trainstoparrivals' : '/busstoparrivals';
  try {
    const body = await askJson(ask, `${path}?stopId=${batch.stops.join(',')}`);
    const answer = batch.kind === 'train'
      ? readTrains(body, batch.stops, batch.route, offset)
      : readBuses(body, batch.stops, batch.route, offset);
    if (!answer) {
      problems.push(`${labelOf(batch)}: ${ctaError(body)}`);
    }
    return answer;
  } catch (error) {
    problems.push(`${labelOf(batch)}: ${message(error)}`);
    return null;
  }
}

async function askJson(ask: AskCta, path: string): Promise<unknown> {
  const response = await ask(path);
  if (!response.ok) {
    throw new Error(`${path.split('?')[0]} answered ${response.status}`);
  }
  return response.json();
}

function ctaError(body: unknown): string {
  const answer = body as { ctatt?: { errNm?: string }; error?: { msg?: string }[] } | null;
  return answer?.ctatt?.errNm || answer?.error?.[0]?.msg || 'CTA sent no answer';
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

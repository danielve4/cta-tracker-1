// Saves what CTA predicted and when each bus and train really came, so the app can one day say how far
// off a prediction usually is. Nothing here is shown to riders as live data and nothing is cached:
// it is a record of the past. The app does not call this Worker yet.

import { labelOf, type Plan, type Settings } from './plan';
import { run } from './run';
import { D1Store, type Database, type LogState, type Store } from './store';

export interface Env {
  DB: Database;
  /** The API proxy, by service binding: it holds CTA's keys. */
  CTA: { fetch(input: string): Promise<Response> };
  TRAIN_LINES?: string;
  BUS_ROUTES?: string;
  BUS_STOPS_PER_DIRECTION?: string;
  /** A secret, not in wrangler.toml: this repo is public, and the stops may be somebody's own. */
  BUS_STOPS?: string;
  KEEP_DAYS?: string;
}

export function settingsFrom(env: Pick<Env, 'TRAIN_LINES' | 'BUS_ROUTES' | 'BUS_STOPS_PER_DIRECTION' | 'BUS_STOPS'>): Settings {
  return {
    trainLines: list(env.TRAIN_LINES),
    busRoutes: list(env.BUS_ROUTES),
    busStopsPerDirection: positive(env.BUS_STOPS_PER_DIRECTION, 10),
    busStops: list(env.BUS_STOPS)
  };
}

function list(value: string | undefined): string[] {
  return (value ?? '').split(',').map(part => part.trim()).filter(Boolean);
}

function positive(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return parsed > 0 ? parsed : fallback;
}

/** GET /status: whether the log is running, what it watches and how much it has saved. */
export async function handleRequest(request: Request, store: Pick<Store, 'load'>): Promise<Response> {
  if (new URL(request.url).pathname !== '/status') {
    return json({ error: 'Not found.' }, 404);
  }
  if (request.method !== 'GET') {
    return json({ error: 'Method not allowed.' }, 405);
  }
  const { state, plan } = await store.load();
  return json(state ? status(state, plan) : { running: false });
}

function status(state: LogState, plan: Plan | null) {
  const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
  const watching: Record<string, number> = {};
  for (const batch of plan?.batches ?? []) {
    watching[labelOf(batch)] = (watching[labelOf(batch)] ?? 0) + batch.stops.length;
  }
  return {
    running: true,
    startedAt: iso(state.startedAt),
    lastRunAt: iso(state.lastRunAt),
    missedMinutes: state.missedMinutes,
    /** Stops watched, per line and route. */
    watching,
    onTheWay: Object.keys(state.pending).length,
    saved: state.saved,
    lastProblem: state.lastProblem && { at: iso(state.lastProblem.at), what: state.lastProblem.what }
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, new D1Store(env.DB));
  },

  async scheduled(_event: unknown, env: Env): Promise<void> {
    const result = await run({
      store: new D1Store(env.DB),
      // The host is never looked up: a service binding goes straight to the Worker.
      ask: path => env.CTA.fetch(`https://cta-api-proxy${path}`),
      settings: settingsFrom(env),
      keepDays: positive(env.KEEP_DAYS, 120),
      now: () => Math.floor(Date.now() / 1000)
    });
    console.log(JSON.stringify({ message: 'arrivals run', ...result }));
  }
};

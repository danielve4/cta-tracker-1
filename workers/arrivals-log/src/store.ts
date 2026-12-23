import type { Plan } from './plan';
import { HORIZONS_MIN, type PendingByKey, type Visit } from './tracker';

export type Counts = Record<Visit['outcome'], number>;

/** Kept between runs: the vehicles on their way, and what /status answers. */
export interface LogState {
  startedAt: number;
  lastRunAt: number;
  pending: PendingByKey;
  /** Visits saved since the log started. */
  saved: Counts;
  /** Minutes the log did not look, in total: a stopped Worker, or CTA down. */
  missedMinutes: number;
  /** The newest call that failed, if any did. */
  lastProblem: { at: number; what: string } | null;
}

export interface Store {
  load(): Promise<{ state: LogState | null; plan: Plan | null }>;
  /** Saves the run's visits and its state together, so neither can land without the other. */
  save(state: LogState, visits: Visit[]): Promise<void>;
  savePlan(plan: Plan): Promise<void>;
  /** Deletes these stops' visits that ended before this, epoch seconds. */
  prune(stops: string[], before: number): Promise<void>;
}

/** The few D1 calls this Worker makes, so its tests can stand in for them with SQLite. */
export interface Statement {
  bind(...values: unknown[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown>;
}

const COLUMNS = [
  'stop', 'ended_at', 'route', 'dir', 'vehicle', 'trip', 'dest', 'outcome', 'arrived_at', 'last_eta',
  ...HORIZONS_MIN.map(minutes => `eta_${minutes}`), 'live_since', 'delayed'
];
// One statement takes a whole run's visits as JSON: D1 allows 100 values a statement and, on the free
// plan, 50 statements a run.
const INSERT_VISITS = `INSERT OR REPLACE INTO visits (${COLUMNS.join(', ')})
  SELECT ${COLUMNS.map((_, i) => `json_extract(value, '$[${i}]')`).join(', ')} FROM json_each(?1) WHERE true`;
const PUT_STATE = 'INSERT OR REPLACE INTO log_state (key, value) VALUES (?, ?)';

export class D1Store implements Store {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async load(): Promise<{ state: LogState | null; plan: Plan | null }> {
    const { results } = await this.db.prepare('SELECT key, value FROM log_state').all<{ key: string; value: string }>();
    const read = <T>(key: string): T | null => {
      const row = results.find(result => result.key === key);
      return row ? JSON.parse(row.value) as T : null;
    };
    return { state: read<LogState>('state'), plan: read<Plan>('plan') };
  }

  async save(state: LogState, visits: Visit[]): Promise<void> {
    const rows = visits.map(visit => [
      visit.stop, visit.endedAt, visit.route, visit.dir, visit.vehicle, visit.trip, visit.dest,
      visit.outcome, visit.arrivedAt, visit.lastEta, ...visit.etas, visit.liveSince, visit.delayed ? 1 : 0
    ]);
    await this.db.batch([
      ...(rows.length ? [this.db.prepare(INSERT_VISITS).bind(JSON.stringify(rows))] : []),
      this.db.prepare(PUT_STATE).bind('state', JSON.stringify(state))
    ]);
  }

  async savePlan(plan: Plan): Promise<void> {
    await this.db.prepare(PUT_STATE).bind('plan', JSON.stringify(plan)).run();
  }

  async prune(stops: string[], before: number): Promise<void> {
    // The table is keyed by stop first, so naming the stops spares reading every row.
    await this.db.prepare(
      'DELETE FROM visits WHERE stop IN (SELECT value FROM json_each(?1)) AND ended_at < ?2'
    ).bind(JSON.stringify(stops), before).run();
  }
}

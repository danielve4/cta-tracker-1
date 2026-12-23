-- What CTA predicted and what happened, one row per bus or train per watched stop. Public CTA data
-- only: nothing about who rides or which stops anyone opened.

CREATE TABLE IF NOT EXISTS visits (
  -- Bus Tracker stop number or Train Tracker station id (4xxxx).
  stop TEXT NOT NULL,
  -- When the stop stopped listing it, epoch seconds.
  ended_at INTEGER NOT NULL,
  -- Bus route ("77") or train line code ("Blue").
  route TEXT NOT NULL,
  -- "Eastbound", or Train Tracker's trDr ("1", "5").
  dir TEXT NOT NULL,
  -- Bus fleet number or train run number.
  vehicle TEXT NOT NULL,
  -- Bus Tracker's trip id; empty for trains.
  trip TEXT NOT NULL,
  dest TEXT NOT NULL,
  -- arrived, vanished (dropped before its time came), canceled, or scheduled (never tracked live at
  -- the end, so nobody knows whether it came).
  outcome TEXT NOT NULL,
  -- Epoch seconds, good to about a minute. Null unless it arrived.
  arrived_at INTEGER,
  -- The last arrival time CTA gave.
  last_eta INTEGER NOT NULL,
  -- The arrival time CTA gave when it was about 20, 15, 10, 5 and 2 minutes away. Null when it was
  -- never listed that far out. A prediction's error is arrived_at minus one of these.
  eta_20 INTEGER,
  eta_15 INTEGER,
  eta_10 INTEGER,
  eta_5 INTEGER,
  eta_2 INTEGER,
  -- When it was first seen tracked live here, from 21 minutes out. A prediction given before this came
  -- from the timetable. Null when it never was.
  live_since INTEGER,
  -- 1 when CTA ever marked it delayed.
  delayed INTEGER NOT NULL,
  PRIMARY KEY (stop, ended_at, route, dir, vehicle, trip)
) WITHOUT ROWID;

-- What the log needs between two runs, as JSON: what it watches, and the buses and trains on their way.
CREATE TABLE IF NOT EXISTS log_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

export interface Error {
  stpid: string;
  msg: string;
}

export interface Prd {
  tmstmp: string;
  typ: string;
  stpnm: string;
  stpid: string;
  vid: string;
  dstp: number;
  rt: string;
  rtdd: string;
  rtdir: string;
  des: string;
  prdtm: string;
  tablockid: string;
  tatripid: string;
  /** v3: when the trip leaves its first stop, seconds from the start of its service day. */
  stst?: number;
  dly: boolean;
  prdctdn: string;
  zone: string;
  /** v3 only: CTA's dynamic action (0 none, 1 canceled, 4 expressed, 9 partial trip, ...). */
  dyn?: number;
  /** v3 only: -1 unknown, 0 normal stop, 1 pickup and discharge, 2 discharge only. */
  flagstop?: number;
}

export interface Stop {
  stpid: string;
  stpnm: string;
  lat: number;
  lon: number;
  /** Bus Tracker v3: ids of detours that add this stop for a while. */
  dtradd?: string[];
  /** Bus Tracker v3: ids of detours that route buses around this stop. */
  dtrrem?: string[];
}

/**
 * Bus Tracker v3 names a direction twice: `id` goes back to CTA (getstops' `dir`) and into URLs,
 * `name` is what riders read. For CTA both are the English name ("Northbound"). v2 sent only
 * `dir`, and lists cached in localStorage before the move still have that shape;
 * `BusService.directions` turns either into this.
 */
export interface Direction {
  id: string;
  name: string;
}

export interface Route {
  rt: string;
  rtnm: string;
  rtclr: string;
  rtdd: string;
}

export interface BustimeResponse {
  error?: Error[];
  prd?: Prd[];
  stops?: Stop[];
  directions?: Direction[];
  routes?: Route[];
}


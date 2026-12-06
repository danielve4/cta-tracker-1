export interface Favorite {
  route: string,
  stopId: number,
  stopName: string,
  direction: string,
  type?: 'bus' | 'train',
  /**
   * The stop picked for the destination ETA: a station's mapid for a train, a stop's stpid for a
   * bus. Kept under its first name so favorites saved before buses had one still read.
   */
  destStationId?: string
}

import { Injectable, signal, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  ArrivalsLayout, ColumnStyle, DEFAULT_ARRIVALS_LAYOUT, DEFAULT_COLUMN_STYLE,
  TRAIN_ARRIVALS_COLUMN_STYLE_KEY, TRAIN_ARRIVALS_LAYOUT_KEY, TRAIN_ARRIVALS_SWAPPED_LINES_KEY,
  parseArrivalsLayout, parseColumnStyle, parseSwappedLines
} from './arrivals-layout';
import { ARRIVALS_ALERT_STYLE_KEY, AlertStyle, DEFAULT_ALERT_STYLE, parseAlertStyle } from './alerts/alert-styles';
import { DEFAULT_STOP_ORDER, STOP_LIST_ORDER_KEY, StopOrder, parseStopOrder } from './stop-order';
import { DEFAULT_ETA_SWING_MINUTES, ETA_SWING_MINUTES_KEY, EtaSwingMinutes, parseEtaSwingMinutes } from './eta-swing';

export const SHOW_API_TIMESTAMP_KEY = 'show-api-timestamp';
export const SHOW_DISTANCE_KEY = 'show-distance';
/** Whether stops show their artwork. On unless the rider turned it off. */
export const SHOW_ART_KEY = 'arrivals-art';
/** Whether the Line Status page (GTFS Realtime, beta) is offered. Off unless the rider turned it on. */
export const SHOW_LINE_STATUS_KEY = 'line-status-page';
export { TRAIN_ARRIVALS_LAYOUT_KEY, TRAIN_ARRIVALS_COLUMN_STYLE_KEY, TRAIN_ARRIVALS_SWAPPED_LINES_KEY, ARRIVALS_ALERT_STYLE_KEY, STOP_LIST_ORDER_KEY, ETA_SWING_MINUTES_KEY };
export type { ArrivalsLayout, ColumnStyle, AlertStyle, StopOrder, EtaSwingMinutes };

@Injectable({ providedIn: 'root' })
export class DisplayPreferencesService {
  // Must be initialized before the signals below, which read localStorage.
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly showApiTimestamp = signal<boolean>(this.load(SHOW_API_TIMESTAMP_KEY));
  readonly showDistance = signal<boolean>(this.load(SHOW_DISTANCE_KEY));
  readonly showArt = signal<boolean>(this.load(SHOW_ART_KEY));
  readonly showLineStatus = signal<boolean>(this.loadOptIn(SHOW_LINE_STATUS_KEY));
  readonly arrivalsLayout = signal<ArrivalsLayout>(this.loadLayout());
  readonly columnStyle = signal<ColumnStyle>(this.loadColumnStyle());
  /** Route ids whose columns show trDr '5' on the left instead of '1'. */
  readonly swappedLines = signal<ReadonlySet<string>>(this.loadSwappedLines());
  /** How both arrivals screens draw service alerts. */
  readonly alertStyle = signal<AlertStyle>(this.loadAlertStyle());
  /** How the Stops and Stations lists are ordered; one choice for both. */
  readonly stopOrder = signal<StopOrder>(this.loadStopOrder());
  /** How many minutes an arrival time must move since first shown before it is marked; 0 is off. */
  readonly etaSwingMinutes = signal<EtaSwingMinutes>(
    this.isBrowser ? parseEtaSwingMinutes(localStorage.getItem(ETA_SWING_MINUTES_KEY)) : DEFAULT_ETA_SWING_MINUTES);

  setShowApiTimestamp(show: boolean): void {
    this.showApiTimestamp.set(show);
    this.store(SHOW_API_TIMESTAMP_KEY, show);
  }

  toggleApiTimestamp(): void {
    this.setShowApiTimestamp(!this.showApiTimestamp());
  }

  setShowDistance(show: boolean): void {
    this.showDistance.set(show);
    this.store(SHOW_DISTANCE_KEY, show);
  }

  toggleDistance(): void {
    this.setShowDistance(!this.showDistance());
  }

  toggleArt(): void {
    this.showArt.update(show => !show);
    this.store(SHOW_ART_KEY, this.showArt());
  }

  toggleLineStatus(): void {
    this.showLineStatus.update(show => !show);
    this.store(SHOW_LINE_STATUS_KEY, this.showLineStatus());
  }

  setArrivalsLayout(layout: ArrivalsLayout): void {
    this.arrivalsLayout.set(layout);
    this.storeString(TRAIN_ARRIVALS_LAYOUT_KEY, layout);
  }

  setColumnStyle(style: ColumnStyle): void {
    this.columnStyle.set(style);
    this.storeString(TRAIN_ARRIVALS_COLUMN_STYLE_KEY, style);
  }

  setAlertStyle(style: AlertStyle): void {
    this.alertStyle.set(style);
    this.storeString(ARRIVALS_ALERT_STYLE_KEY, style);
  }

  setStopOrder(order: StopOrder): void {
    this.stopOrder.set(order);
    this.storeString(STOP_LIST_ORDER_KEY, JSON.stringify(order));
  }

  setEtaSwingMinutes(minutes: EtaSwingMinutes): void {
    this.etaSwingMinutes.set(minutes);
    this.storeString(ETA_SWING_MINUTES_KEY, String(minutes));
  }

  isLineSwapped(route: string): boolean {
    return this.swappedLines().has(route);
  }

  toggleLineSwapped(route: string): void {
    const next = new Set(this.swappedLines());
    if (!next.delete(route)) {
      next.add(route);
    }
    this.swappedLines.set(next);
    this.storeString(TRAIN_ARRIVALS_SWAPPED_LINES_KEY, JSON.stringify([...next]));
  }

  private store(key: string, show: boolean): void {
    if (this.isBrowser) {
      localStorage.setItem(key, String(show));
    }
  }

  private storeString(key: string, value: string): void {
    if (this.isBrowser) {
      localStorage.setItem(key, value);
    }
  }

  private load(key: string): boolean {
    if (!this.isBrowser) {
      return true;
    }
    // Defaults to on, so only an explicit opt-out sticks.
    return localStorage.getItem(key) !== 'false';
  }

  private loadOptIn(key: string): boolean {
    // Off on the server and by default; only an explicit opt-in sticks.
    return this.isBrowser && localStorage.getItem(key) === 'true';
  }

  private loadLayout(): ArrivalsLayout {
    // The server render has no stored preference, so it draws the default layout; the browser
    // picks the stored one up on hydration.
    if (!this.isBrowser) {
      return DEFAULT_ARRIVALS_LAYOUT;
    }
    return parseArrivalsLayout(localStorage.getItem(TRAIN_ARRIVALS_LAYOUT_KEY));
  }

  private loadColumnStyle(): ColumnStyle {
    if (!this.isBrowser) {
      return DEFAULT_COLUMN_STYLE;
    }
    return parseColumnStyle(localStorage.getItem(TRAIN_ARRIVALS_COLUMN_STYLE_KEY));
  }

  private loadAlertStyle(): AlertStyle {
    if (!this.isBrowser) {
      return DEFAULT_ALERT_STYLE;
    }
    return parseAlertStyle(localStorage.getItem(ARRIVALS_ALERT_STYLE_KEY));
  }

  private loadStopOrder(): StopOrder {
    if (!this.isBrowser) {
      return DEFAULT_STOP_ORDER;
    }
    return parseStopOrder(localStorage.getItem(STOP_LIST_ORDER_KEY));
  }

  private loadSwappedLines(): ReadonlySet<string> {
    if (!this.isBrowser) {
      return new Set();
    }
    return parseSwappedLines(localStorage.getItem(TRAIN_ARRIVALS_SWAPPED_LINES_KEY));
  }
}

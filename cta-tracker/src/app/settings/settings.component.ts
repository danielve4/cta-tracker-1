import { Component, inject, injectAsync, onIdle, afterNextRender, ChangeDetectionStrategy, DestroyRef, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ThemeToggleComponent } from '../theme-toggle/theme-toggle.component';
import { ToggleSwitchComponent } from '../toggle-switch/toggle-switch.component';
import { ThemeService } from '../services/theme.service';
import { DisplayPreferencesService, SHOW_API_TIMESTAMP_KEY, SHOW_DISTANCE_KEY, SHOW_ART_KEY, SHOW_LINE_STATUS_KEY, TRAIN_ARRIVALS_COLUMN_STYLE_KEY, TRAIN_ARRIVALS_LAYOUT_KEY, TRAIN_ARRIVALS_SWAPPED_LINES_KEY, ARRIVALS_ALERT_STYLE_KEY, STOP_LIST_ORDER_KEY, ETA_SWING_MINUTES_KEY } from '../services/display-preferences.service';
import { ETA_SWING_CHOICES, etaSwingChoiceTitle } from '../services/eta-swing';
import { ALERT_STYLES } from '../services/alerts/alert-styles';
import { AlertStyleThumbComponent } from '../alerts-banner/styles/alert-style-thumb.component';
import { ARRIVALS_LAYOUTS, COLUMN_STYLES } from '../services/arrivals-layout';
import {
  COLLECT_STOP_HISTORY_KEY, DID_YOU_MEAN_KEY, PredictionPreferencesService, SUGGESTION_MODE_KEY, USE_LOCATION_KEY
} from '../services/prediction/prediction-preferences.service';
import { SUGGESTION_MODES, SuggestionMode } from '../services/prediction/auto-open';
import { EventLogStore } from '../services/prediction/event-log.store';
import { LocationService } from '../services/prediction/location.service';
import { LAST_ACTIVITY_KEY, SESSION_KEY } from '../services/prediction/session.service';
import { AccuracyStats, DID_YOU_MEAN_SESSION_KEY, PredictorService, SuppressionReason } from '../services/prediction/predictor.service';
import type { FavoritesService } from '../services/favorites.service';
import type { Favorite } from '../services/Favorite';
import { HttpResponse, HttpErrorResponse } from '@angular/common/http';
import { version as packageVersion } from '../../../package.json';
import changelogText from '../../../CHANGELOG.md';
import { formatReleaseDate, parseChangelog } from '../services/changelog/changelog';
import { AppUpdateService } from '../services/app-update.service';
import { AMBIENT_DAYLIGHT_KEY, AMBIENT_MONTHS_KEY, AmbientService } from '../services/ambient.service';
import { AMBIENT_WEATHER_KEY, WeatherService } from '../services/weather.service';
import { formatClockTime } from '../services/arrival-time';
import { WEATHER_SAMPLES, weatherWords } from '../services/weather/weather';
import { daylightWords, monthSwatches, monthWords, yearPosition } from '../services/ambient/ambient';
import { ACTIVE_RIDE_KEY } from '../services/trip/trip';

/** Read once at build time: the version is package.json's, the entries are CHANGELOG.md's. */
const RELEASES = parseChangelog(changelogText).map(entry => ({ ...entry, label: formatReleaseDate(entry.date) }));

/**
 * Plain-language version of each gate in PredictorService.
 *
 * Worth the screen space because the suggestion not appearing has half a dozen legitimate causes
 * and no visible difference between them — the first real user report of "I've never seen it" cost
 * an event-log export and an offline replay to answer.
 */
const SUPPRESSION_TEXT: Record<SuppressionReason, string> = {
  'ok': 'Ready. A suggestion will appear the next time you open the app after a few hours away.',
  'below-auto-confidence': 'Not sure enough to open a stop automatically this visit, so it was suggested instead.',
  'not-evaluated': '',
  'collection-off': 'Suggestions are off because stop history is not being recorded.',
  'not-cold-start': 'No suggestion right now: you used the app less than 2 hours ago.',
  'already-viewed-stop': 'No suggestion right now: you have already opened a stop this visit.',
  'too-few-events': 'Still learning. A few more stop views are needed before suggesting anything.',
  'too-few-candidates': 'Still learning. Stops from more than one place are needed to choose between.',
  'below-confidence': 'Nothing confident enough to suggest from this visit.'
};

/** 'ok' is the one reason whose wording depends on what the app will do about it. */
function suppressionText(reason: SuppressionReason, mode: SuggestionMode): string {
  if (reason === 'ok' && mode === 'auto') {
    return 'Ready. Your usual stop will open the next time you open the app after a few hours away, ' +
      'or be suggested when it is a close call.';
  }
  return SUPPRESSION_TEXT[reason];
}

/** Keys that survive "Clear Cache" — user preferences and data, not cached API payloads. */
const PRESERVED_KEYS = [
  'favorites', 'theme-preference', SHOW_API_TIMESTAMP_KEY, SHOW_DISTANCE_KEY, SHOW_ART_KEY, SHOW_LINE_STATUS_KEY,
  TRAIN_ARRIVALS_LAYOUT_KEY, TRAIN_ARRIVALS_COLUMN_STYLE_KEY, TRAIN_ARRIVALS_SWAPPED_LINES_KEY, ARRIVALS_ALERT_STYLE_KEY, STOP_LIST_ORDER_KEY, ETA_SWING_MINUTES_KEY, COLLECT_STOP_HISTORY_KEY,
  AMBIENT_MONTHS_KEY, AMBIENT_DAYLIGHT_KEY, AMBIENT_WEATHER_KEY,
  USE_LOCATION_KEY, SUGGESTION_MODE_KEY, DID_YOU_MEAN_KEY, DID_YOU_MEAN_SESSION_KEY, LAST_ACTIVITY_KEY, SESSION_KEY,
  ACTIVE_RIDE_KEY
];

@Component({
  selector: 'app-settings',
  templateUrl: './settings.component.html',
  styleUrls: ['./settings.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ThemeToggleComponent, ToggleSwitchComponent, AlertStyleThumbComponent]
})
export class SettingsComponent {
  protected readonly theme = inject(ThemeService);
  protected readonly prefs = inject(DisplayPreferencesService);
  protected readonly ambient = inject(AmbientService);

  // ---- Background: the month's colour and the day's light ----
  protected readonly monthLine = computed(() => monthWords(this.ambient.state().weights));
  protected readonly daylightLine = computed(() => daylightWords(this.ambient.state().sun));
  protected readonly weather = inject(WeatherService);
  /** The weather on the page in words, and when Midway or O'Hare read it. */
  protected readonly weatherLine = computed(() => {
    if (!this.weather.on()) {
      return 'Off';
    }
    if (!this.ambient.months() && !this.ambient.daylight()) {
      return 'Shows with Months or Daylight on';
    }
    const now = this.weather.current();
    const at = this.weather.takenAt();
    return now && at !== null ? `${weatherWords(now)}. Read at ${formatClockTime(at)}` : 'No reading right now';
  });
  protected readonly weatherSamples = WEATHER_SAMPLES;
  protected readonly swatches = computed(() => monthSwatches(this.theme.resolvedTheme()));
  /** The marker over the strip: each swatch is centred on its month's 15th, so the strip starts at January's 1st. */
  protected readonly yearMarker = computed(() =>
    `${(((yearPosition(this.ambient.state().weights) + 1 / 24) % 1) * 100).toFixed(1)}%`);
  /** The preview's two sliders: days from today, and minutes after midnight. */
  protected readonly previewDay = signal(0);
  protected readonly previewMinute = signal(this.minuteOfDay());
  protected readonly previewLabel = computed(() => new Date(this.ambient.at()).toLocaleString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  }));
  protected readonly predictionPrefs = inject(PredictionPreferencesService);
  private readonly eventLog = inject(EventLogStore);
  private readonly location = inject(LocationService);
  private readonly predictor = inject(PredictorService);
  private readonly appUpdate = inject(AppUpdateService);
  private readonly ambientCleanup = inject(DestroyRef).onDestroy(() => {
    this.ambient.previewAt.set(null);
    this.ambient.previewWeather.set(null);
  });
  /** True from the press until the reload takes the page away. */
  protected readonly refreshing = signal(false);
  private readonly loadFavoritesService = injectAsync(
    () => import('../services/favorites.service').then(m => m.FavoritesService),
    { prefetch: onIdle }
  );

  syncStatus = signal('');
  cacheCleared = signal(false);
  historyStatus = signal('');
  historyCleared = signal(false);
  accuracy = signal('');
  actionStats = signal('');
  private suggestionReason = signal<SuppressionReason>('not-evaluated');
  /** Computed so switching the mode rewords the readout without re-querying the log. */
  suggestionState = computed(() => suppressionText(this.suggestionReason(), this.predictionPrefs.suggestionMode()));

  readonly appVersion = packageVersion;
  readonly releases = RELEASES;
  /** What's New shows the latest release open; older ones wait behind a toggle. */
  readonly showOlderReleases = signal(false);
  readonly arrivalsLayouts = ARRIVALS_LAYOUTS;
  readonly etaSwingChoices = ETA_SWING_CHOICES;
  readonly etaSwingChoiceTitle = etaSwingChoiceTitle;
  readonly columnStyles = COLUMN_STYLES;
  readonly alertStyles = ALERT_STYLES;
  readonly suggestionModes = SUGGESTION_MODES;

  constructor() {
    // Deferred to after the first render for the same reason as everywhere else in the app: this
    // route is client-rendered, but the store is browser-only and must not be touched during
    // hydration.
    afterNextRender(() => void this.refreshAccuracy());
  }

  /**
   * Shows how the shipped heuristic is doing against the most-recently-used floor. It is the number
   * that decides whether an actual model is worth building — if MRU is already winning, it isn't.
   */
  private async refreshAccuracy(): Promise<void> {
    const [stats, count, reason] = await Promise.all([
      this.predictor.accuracy(),
      this.eventLog.countEvents(),
      this.predictor.explain()
    ]);
    this.suggestionReason.set(reason);
    this.actionStats.set(this.describeActions(stats));
    if (!stats.resolved) {
      this.accuracy.set(`${count} stop views recorded, no suggestions scored yet`);
      return;
    }
    this.accuracy.set(
      `${count} stop views · ${stats.top1}/${stats.resolved} correct ` +
      `(top-3: ${stats.top3}, most-recent-stop baseline: ${stats.mruTop1})`
    );
  }

  /**
   * Auto-open and "did you mean" are scored apart from the chip: each is resolved differently, and
   * pooling them would flatter the chip's hit rate. See `PredictionRecord.action`.
   */
  private describeActions(stats: AccuracyStats): string {
    const parts: string[] = [];
    if (stats.autoOpened) {
      parts.push(`Opened automatically ${stats.autoOpened}× (switched away ${stats.autoCorrected}×)`);
    }
    if (stats.didYouMeanShown) {
      parts.push(`"Did you mean" asked ${stats.didYouMeanShown}× (taken ${stats.didYouMeanAccepted}×)`);
    }
    return parts.join(' · ');
  }

  toggleDidYouMean(): void {
    this.predictionPrefs.setDidYouMean(!this.predictionPrefs.didYouMean());
  }

  toggleHistory(): void {
    this.predictionPrefs.setCollectHistory(!this.predictionPrefs.collectHistory());
  }

  /**
   * Enabling is what triggers the browser permission prompt — nothing else in the app asks for
   * location. If the user declines, the toggle stays off rather than showing an "on" switch that
   * silently does nothing.
   */
  async toggleLocation(): Promise<void> {
    if (this.predictionPrefs.useLocation()) {
      this.location.disable();
      return;
    }
    const granted = await this.location.enable();
    if (!granted) {
      this.historyStatus.set('Location permission denied');
      setTimeout(() => this.historyStatus.set(''), 3000);
    }
  }

  /**
   * The escape hatch out of the device. Iterating on features is far faster in a notebook than in
   * a browser, and this log is only useful if it can be taken somewhere that has one.
   */
  async exportHistory(): Promise<void> {
    const json = await this.eventLog.exportJson();
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `cta-stop-history-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async clearHistory(): Promise<void> {
    await this.eventLog.clear();
    this.historyCleared.set(true);
    await this.refreshAccuracy();
    setTimeout(() => this.historyCleared.set(false), 3000);
  }

  async saveFavorites(phone: string): Promise<void> {
    if (!/^[0-9]{10}$/.test(phone.trim())) {
      this.syncStatus.set('Enter a valid 10-digit phone number');
      return;
    }
    this.syncStatus.set('Saving...');
    let favoritesService: FavoritesService;
    try {
      favoritesService = await this.loadFavoritesService();
    } catch {
      this.syncStatus.set('Error: could not load favorites');
      return;
    }
    favoritesService.getFavorites().subscribe((favorites: Array<Favorite>) => {
      favoritesService.saveFavorites(phone.trim(), favorites).subscribe({
        next: (response: HttpResponse<string>) => {
          this.syncStatus.set(response.status === 202 ? 'Favorites saved' : 'Error saving favorites');
        },
        error: (error: HttpErrorResponse) => {
          this.syncStatus.set('Error: ' + (error.error || 'Could not save'));
        }
      });
    });
  }

  async syncFavorites(phone: string): Promise<void> {
    if (!/^[0-9]{10}$/.test(phone.trim())) {
      this.syncStatus.set('Enter a valid 10-digit phone number');
      return;
    }
    this.syncStatus.set('Syncing...');
    let favoritesService: FavoritesService;
    try {
      favoritesService = await this.loadFavoritesService();
    } catch {
      this.syncStatus.set('Error: could not load favorites');
      return;
    }
    favoritesService.syncFavorites(phone.trim()).subscribe({
      next: (response: HttpResponse<string>) => {
        this.syncStatus.set(response.status === 200 ? 'Favorites synced' : 'Error syncing favorites');
      },
      error: (error: HttpErrorResponse) => {
        this.syncStatus.set('Error: ' + (error.error || 'Could not sync'));
      }
    });
  }

  forceRefresh(): void {
    if (this.refreshing()) {
      return;
    }
    this.refreshing.set(true);
    void this.appUpdate.forceRefresh();
  }

  clearCache(): void {
    const preserved = PRESERVED_KEYS.map(key => [key, localStorage.getItem(key)] as const);
    localStorage.clear();
    for (const [key, value] of preserved) {
      if (value !== null) {
        localStorage.setItem(key, value);
      }
    }
    this.cacheCleared.set(true);
    setTimeout(() => this.cacheCleared.set(false), 3000);
  }

  protected setPreviewDay(value: string): void {
    this.previewDay.set(Number(value));
    this.applyPreview();
  }

  protected setPreviewMinute(value: string): void {
    this.previewMinute.set(Number(value));
    this.applyPreview();
  }

  protected backToNow(): void {
    this.previewDay.set(0);
    this.previewMinute.set(this.minuteOfDay());
    this.ambient.previewAt.set(null);
    this.ambient.previewWeather.set(null);
  }

  /** One of the samples by its place in the list, or '' for the weather outside. */
  protected setPreviewWeather(value: string): void {
    this.ambient.previewWeather.set(value === '' ? null : WEATHER_SAMPLES[Number(value)]?.weather ?? null);
  }

  /** Today's midnight on this device, moved on by the two sliders. Not saved, and gone on leaving Settings. */
  private applyPreview(): void {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    midnight.setDate(midnight.getDate() + this.previewDay());
    this.ambient.previewAt.set(midnight.getTime() + this.previewMinute() * 60_000);
  }

  private minuteOfDay(): number {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}

import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DisplayPreferencesService } from '../services/display-preferences.service';
import { formatClockTime } from '../services/arrival-time';
import {
  StripGap, StripTick, assignLanes, headwayStrip
} from '../train-arrivals/arrival-visuals';
import {
  HeadwayArrival, HeadwayPanelGroup, arrivalFigure, arrivalReason, heroMeta, labelParts, usualDestination
} from './stacked-headway';

interface StackedPanel {
  group: HeadwayPanelGroup;
  ticks: Array<StripTick<HeadwayArrival> & { lane: number }>;
  gaps: Array<StripGap & { labelled: boolean }>;
  /** Where this panel's arrivals normally go; one going elsewhere is marked. Null marks none. */
  usual: string | null;
}

/**
 * The strip's width, assumed rather than measured, as in the Headway column style: a full-width
 * panel at the narrowest common phone. Erring narrow only lifts a label a row sooner.
 */
const STRIP_WIDTH_PX = 300;
/** Mono 9.5px: about 6px a character, plus a little air. */
const labelPercent = (text: string) => (text.length * 6 + 4) / STRIP_WIDTH_PX * 100;

/**
 * The Stacked layout, for bus and train arrivals: the Headway column style's header band and
 * strip (how the next half hour is spaced), then every arrival in one shape, the first bigger:
 * minutes, the time here and the status on the left; where it goes, the rider's destination, why it
 * may not come as shown, and how far it is on the right. Each direction is full width, one above the
 * other.
 *
 * It reuses the Headway style's stylesheet for the band, the strip and the footnotes; the arrivals
 * are its own. The screens build the panels with
 * `trainHeadwayGroups` / `busHeadwayGroups`, so this component knows nothing of either API.
 */
@Component({
  selector: 'app-stacked-headway',
  templateUrl: './stacked-headway.component.html',
  styleUrls: [
    '../train-arrivals/columns/columns-shared.css',
    '../train-arrivals/columns/headway.component.css',
    './stacked-headway.component.css'
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink]
})
export class StackedHeadwayComponent {
  readonly groups = input<HeadwayPanelGroup[] | null>(null);
  /** Render the skeleton rather than data. */
  readonly loading = input(false);
  /** Dims the arrivals while a background refresh is in flight. */
  readonly refreshing = input(false);
  /** "train" or "bus": only the footnote's wording changes. */
  readonly vehicle = input<'train' | 'bus'>('train');
  /** The footnote's source line, when it is not the vehicle's live tracker (a timetable). */
  readonly source = input<string | null>(null);

  protected readonly prefs = inject(DisplayPreferencesService);

  readonly skeletonPanels = [[0, 1, 2], [0, 1]];
  /** Clock times read the way riders say them: 11:19 PM. */
  readonly clock = formatClockTime;
  readonly arrivalFigure = arrivalFigure;
  readonly reason = arrivalReason;
  readonly labelParts = labelParts;

  readonly panels = computed<StackedPanel[]>(() =>
    (this.groups() ?? []).map(group => {
      const { ticks, gaps } = headwayStrip(group.arrivals);
      const lanes = assignLanes(ticks.map(tick => ({
        percent: tick.percent,
        widthPercent: labelPercent(this.tickLabel(tick))
      })), [], 2);
      return {
        group,
        ticks: ticks.map((tick, i) => ({ ...tick, lane: lanes[i] })),
        gaps: gaps.map(gap => ({ ...gap, labelled: gap.width >= labelPercent(this.gapLabel(gap)) })),
        usual: usualDestination(group.label, [...group.arrivals, ...group.canceled])
      };
    }));

  /** Whether any panel shows a line from CTA's timetable, which the footnote then names. */
  readonly hasService = computed(() => (this.groups() ?? []).some(group =>
    group.service || group.arrivals.some(arrival => arrival.schedule)));

  /** Whether any arrival shows the time it was first shown crossed out, which the footnote explains. */
  readonly hasSwing = computed(() => (this.groups() ?? []).some(group =>
    group.arrivals.some(arrival => arrival.firstShownEpochMs !== undefined)));

  /** "1.4 mi away, 17 min ride" under the first arrival; empty when neither is known or shown. */
  heroMeta(arrival: HeadwayArrival): string {
    return heroMeta(arrival, this.prefs.showDistance());
  }

  /** Going somewhere other than where this panel's arrivals normally go. */
  isOffRoute(panel: StackedPanel, arrival: HeadwayArrival): boolean {
    return panel.usual !== null && arrival.destNm !== panel.usual;
  }

  tickLabel(tick: StripTick<HeadwayArrival>): string {
    return tick.overflow ? '▸' : String(tick.minutes);
  }

  gapLabel(gap: StripGap): string {
    return `${gap.wide ? 'GAP ' : ''}+${gap.minutes}`;
  }
}

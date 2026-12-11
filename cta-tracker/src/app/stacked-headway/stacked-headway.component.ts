import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DisplayPreferencesService } from '../services/display-preferences.service';
import { formatClockTime } from '../services/arrival-time';
import { swingLabel } from '../services/eta-swing';
import {
  StripGap, StripTick, WIDE_GAP_MIN, assignLanes, hasMixedDestinations, headwayStrip
} from '../train-arrivals/arrival-visuals';
import {
  HeadwayArrival, HeadwayPanelGroup, countdownDigits, gapBeforeLater, heroDistance, labelParts, usualDestination
} from './stacked-headway';

interface StackedPanel {
  group: HeadwayPanelGroup;
  hero: HeadwayArrival | null;
  later: HeadwayArrival[];
  ticks: Array<StripTick<HeadwayArrival> & { lane: number }>;
  gaps: Array<StripGap & { labelled: boolean }>;
  mixed: boolean;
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
 * The Stacked layout, for bus and train arrivals: the Headway column style's look (an inverted
 * header band, a T– countdown, one strip per direction showing how the next half hour is spaced,
 * then a table of the rest), with each direction full width, one above the other.
 *
 * It reuses the Headway style's stylesheet as it is, so the two always look alike; only the
 * stacking and the bigger countdown are its own. The screens build the panels with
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
  readonly wideGapMin = WIDE_GAP_MIN;
  /** Clock times read the way riders say them: 11:19 PM. */
  readonly clock = formatClockTime;
  readonly countdownDigits = countdownDigits;
  readonly labelParts = labelParts;
  /** `+4` later, `−3` sooner, beside the clock time of an arrival whose time has moved. */
  readonly swingLabel = swingLabel;

  readonly panels = computed<StackedPanel[]>(() =>
    (this.groups() ?? []).map(group => {
      const { ticks, gaps } = headwayStrip(group.arrivals);
      const lanes = assignLanes(ticks.map(tick => ({
        percent: tick.percent,
        widthPercent: labelPercent(this.tickLabel(tick))
      })), [], 2);
      return {
        group,
        hero: group.arrivals[0] ?? null,
        later: group.arrivals.slice(1),
        ticks: ticks.map((tick, i) => ({ ...tick, lane: lanes[i] })),
        gaps: gaps.map(gap => ({ ...gap, labelled: gap.width >= labelPercent(this.gapLabel(gap)) })),
        mixed: hasMixedDestinations([...group.arrivals, ...group.canceled]),
        usual: usualDestination(group.label, [...group.arrivals, ...group.canceled])
      };
    }));

  /** Whether any panel shows a line from CTA's timetable, which the footnote then names. */
  readonly hasService = computed(() => (this.groups() ?? []).some(group =>
    group.service || group.arrivals.some(arrival => arrival.schedule)));

  /** Whether any arrival is marked as moved, which the footnote then explains. */
  readonly hasSwing = computed(() => (this.groups() ?? []).some(group =>
    group.arrivals.some(arrival => arrival.swing !== undefined)));

  heroDistance(arrival: HeadwayArrival): string {
    return heroDistance(arrival, this.prefs.showDistance());
  }

  /** Going somewhere other than where this panel's arrivals normally go. */
  isOffRoute(panel: StackedPanel, arrival: HeadwayArrival): boolean {
    return panel.usual !== null && arrival.destNm !== panel.usual;
  }

  /** A later row names its destination when it differs, or when the panel has no usual one. */
  showsDestination(panel: StackedPanel, arrival: HeadwayArrival): boolean {
    return panel.mixed && (panel.usual === null || arrival.destNm !== panel.usual);
  }

  tickLabel(tick: StripTick<HeadwayArrival>): string {
    return tick.overflow ? '▸' : String(tick.minutes);
  }

  gapLabel(gap: StripGap): string {
    return `${gap.wide ? 'GAP ' : ''}+${gap.minutes}`;
  }

  gapBefore(panel: StackedPanel, index: number): number | null {
    return gapBeforeLater(panel.group.arrivals, index);
  }
}

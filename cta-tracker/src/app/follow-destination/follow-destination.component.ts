import { Component, ChangeDetectionStrategy, computed, input, output } from '@angular/core';
import { DestinationPickerComponent } from '../destination-picker/destination-picker.component';
import { DestinationOption } from '../services/destination-search';
import { DestinationState, stopsBeforeWords } from '../services/follow-number';

/** What the follow screen knows about the destination right now, for the summary under the header. */
export interface FollowDestination {
  name: string;
  state: DestinationState;
  /** The countdown at the destination ("12" or "DUE"), when it is timed. */
  countdown?: string;
  /** The clock time there ("11:17 PM"), when it is timed. */
  clock?: string;
}

/**
 * The Destination chip on the two follow screens and, once a stop is picked, a line saying when the
 * bus or train gets there, how far off it is in stops, or that it has gone past. The screen works
 * all of that out; this only draws it and passes the pick back.
 */
@Component({
  selector: 'app-follow-destination',
  templateUrl: './follow-destination.component.html',
  styleUrls: ['./follow-destination.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DestinationPickerComponent]
})
export class FollowDestinationComponent {
  readonly options = input.required<readonly DestinationOption[]>();
  readonly selectedId = input<string | null>(null);
  readonly noun = input<'stop' | 'station'>('stop');
  /** "bus" or "train", for the sentences. */
  readonly vehicle = input<'bus' | 'train'>('bus');
  readonly destination = input<FollowDestination | null>(null);
  readonly picked = output<string | null>();

  protected readonly chipText = computed(() => {
    const name = this.destination()?.name;
    return name ? `To ${name}` : 'Destination';
  });

  protected readonly stopsWords = computed(() => {
    const state = this.destination()?.state;
    if (state?.kind === 'timed') {
      return stopsBeforeWords(state.index);
    }
    if (state?.kind === 'untimed') {
      return stopsBeforeWords(state.stopsAway);
    }
    return '';
  });

  protected readonly minutes = computed(() => {
    const countdown = this.destination()?.countdown ?? '';
    return /^\d+$/.test(countdown) ? countdown : '';
  });
}

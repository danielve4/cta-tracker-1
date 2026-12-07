import { Component, ChangeDetectionStrategy, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { DestinationOption, searchDestinations } from '../services/destination-search';

let nextPickerId = 0;

/**
 * The Destination chip in a stop header and the searchable list it opens, for trains (the line's
 * stations) and buses (the route's stops in this direction). It only picks: the screen owns the
 * choice, saves it on a favorite and works out the arrival times.
 */
@Component({
  selector: 'app-destination-picker',
  templateUrl: './destination-picker.component.html',
  styleUrls: ['./destination-picker.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DestinationPickerComponent {
  readonly options = input.required<readonly DestinationOption[]>();
  readonly selectedId = input<string | null>(null);
  /** The chip's words: "Destination", or "To Belmont" once one is picked. */
  readonly chipText = input('Destination');
  /** "station" or "stop", for the search box and the empty result. */
  readonly noun = input<'station' | 'stop'>('station');
  /** False hides the chip, for a screen that opens the list from a control of its own (`openPicker`). */
  readonly showChip = input(true);
  readonly picked = output<string | null>();

  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('picker');
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('search');

  protected readonly uid = `destination-picker-${nextPickerId++}`;
  protected readonly open = signal(false);
  protected readonly query = signal('');

  protected readonly selected = computed(() => {
    const id = this.selectedId();
    return id ? this.options().find(option => option.id === id) ?? null : null;
  });
  /** Only rendered while open: a bus route lists a hundred stops. */
  protected readonly results = computed(() => this.open() ? searchDestinations(this.options(), this.query()) : []);

  openPicker(): void {
    this.query.set('');
    const search = this.searchBox()?.nativeElement;
    if (search) {
      search.value = '';
    }
    this.open.set(true);
    // showModal puts the dialog in the top layer and traps focus; the search box has autofocus.
    this.dialog()?.nativeElement.showModal();
  }

  protected close(): void {
    this.dialog()?.nativeElement.close();
  }

  protected pick(id: string | null): void {
    this.picked.emit(id);
    this.close();
  }

  /** Enter in the search box takes the first match, so a typed name and Enter is a pick. */
  protected pickFirst(event: Event): void {
    event.preventDefault();
    const first = this.results()[0];
    if (first) {
      this.pick(first.id);
    }
  }

  /** A click on the dialog element itself is a click on its backdrop; its content is in `.picker-body`. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.close();
    }
  }
}

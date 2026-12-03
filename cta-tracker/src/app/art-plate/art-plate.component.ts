import {
  Component, ChangeDetectionStrategy, ElementRef, computed, effect, inject, input, signal, viewChild
} from '@angular/core';
import { ArtService } from '../services/art.service';
import { artworkByline, artworkImageUrl, artworkPageUrl } from '../services/art/art-catalog';
import { ArtPick } from '../services/art/art-picker';
import {
  ArtVehicle, NextArrival, nextArrivalLine, nextArtShowing, reasonLine, waitLine
} from '../services/art/art-moment';

/**
 * The stop's artwork: a small framed plate on the stop's label that opens into a gallery view.
 *
 * It sits inside `.stop-header`, above the alerts banner (which must stay the last child). The
 * plate is scaled to the wait: `nextArtShowing` brings it in when the next arrival is a few
 * minutes off and takes it away when the vehicle is close. The gallery view is a native
 * `<dialog>` with the next arrival pinned at its top, and it does not close itself: a rider who
 * chose to look keeps looking, with the countdown still in view.
 *
 * Nothing loads until the plate shows, and the large image only when the gallery opens. If an
 * image fails, the frame keeps the work's placeholder as its background.
 *
 * Both images need `referrerpolicy="no-referrer"`: the museum's image server answers 403 to any
 * request whose Referer is localhost, so without it nothing loads under `ng serve`. It also keeps
 * the museum from learning which stop was open. `crossorigin` makes the request a CORS one, which
 * the service worker can cache; an opaque response it cannot.
 */
@Component({
  selector: 'app-art-plate',
  templateUrl: './art-plate.component.html',
  styleUrls: ['./art-plate.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.showing]': 'showing()' }
})
export class ArtPlateComponent {
  readonly pick = input.required<ArtPick | null>();
  /** The soonest listed arrival, or null when nothing is listed. */
  readonly next = input.required<NextArrival | null>();
  /** False while the first arrivals request is in flight, so the plate does not flash up and vanish. */
  readonly settled = input.required<boolean>();
  readonly vehicle = input.required<ArtVehicle>();
  /** "Red Line", for the caption's reason. Empty for a bus. */
  readonly lineName = input('');

  private readonly art = inject(ArtService);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('gallery');

  /** Carries the previous answer, which the show/hide gap depends on. */
  protected readonly showing = signal(false);
  protected readonly open = signal(false);
  /** Once shown, the plate stays in the DOM so it can animate out and back without reloading its image. */
  protected readonly everShown = signal(false);

  protected readonly work = computed(() => this.pick()?.work ?? null);
  protected readonly byline = computed(() => {
    const work = this.work();
    return work ? artworkByline(work) : '';
  });
  /** Empty under data saver: the frame then shows the placeholder alone. */
  protected readonly thumbUrl = computed(() => this.art.saveData ? '' : this.imageUrl(200));
  protected readonly fullUrl = computed(() => this.imageUrl(843));
  protected readonly pageUrl = computed(() => {
    const work = this.work();
    return work ? artworkPageUrl(work) : '';
  });
  protected readonly source = computed(() => this.art.catalog()?.source ?? '');
  protected readonly waitLine = computed(() => waitLine(this.vehicle(), this.next()));
  protected readonly nextLine = computed(() => nextArrivalLine(this.vehicle(), this.next()));
  protected readonly reason = computed(() => {
    const pick = this.pick();
    return pick ? reasonLine(pick.reason, this.lineName()) : '';
  });

  constructor() {
    effect(() => {
      const ready = this.settled() && this.work() !== null;
      const next = this.next();
      this.showing.update(was => ready && nextArtShowing(was, next));
      if (this.showing()) {
        this.everShown.set(true);
      }
    });
  }

  private imageUrl(width: 200 | 843): string {
    const catalog = this.art.catalog();
    const work = this.work();
    return catalog && work ? artworkImageUrl(catalog, work, width) : '';
  }

  protected openGallery(): void {
    this.open.set(true);
    // The dialog is always in the template; showModal puts it in the top layer and traps focus.
    this.dialog()?.nativeElement.showModal();
  }

  protected closeGallery(): void {
    this.dialog()?.nativeElement.close();
  }

  /** A click on the dialog element itself is a click on its backdrop; its content is in `.gallery-body`. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeGallery();
    }
  }
}

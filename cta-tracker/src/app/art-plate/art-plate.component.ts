import {
  Component, ChangeDetectionStrategy, ElementRef, computed, inject, input, signal, viewChild
} from '@angular/core';
import { ArtService } from '../services/art.service';
import { ArtImageWidth, artworkByline, artworkImageUrl, artworkPageUrl } from '../services/art/art-catalog';
import { ArtPick } from '../services/art/art-picker';
import { ArtVehicle, NextArrival, hungSize, nextArrivalLine, reasonLine } from '../services/art/art-moment';
import { GalleryFrameComponent } from './gallery-frame.component';

/**
 * The stop's artwork, hung beside the stop's name: a small framed picture at the work's own
 * proportions that opens into a gallery view.
 *
 * It is on the wall for as long as the stop is open. It used to appear only when the next arrival
 * was a few minutes off, which moved the arrivals every time it came or went; now it never moves
 * and never covers anything, and that is what keeps it out of the way.
 *
 * It is a grid item of `.stop-header` (arrivals-gallery.css places it in the first column). With
 * no work the host is `display: none`, so the stop's name takes the full width. The gallery view is
 * a native `<dialog>` with the next arrival pinned at its top, and it does not close itself: a
 * rider who chose to look keeps looking, with the countdown still in view.
 *
 * In the gallery view the work hangs in a 3D version of the same frame (`GalleryFrameComponent`),
 * which exists only while the gallery is open.
 *
 * The small image loads with the screen; the large one only when the gallery opens. If an image
 * fails, the frame keeps the work's placeholder as its background.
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
  imports: [GalleryFrameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.hung]': 'work() !== null' }
})
export class ArtPlateComponent {
  readonly pick = input.required<ArtPick | null>();
  /** The soonest listed arrival, or null when nothing is listed. Pinned over the gallery view. */
  readonly next = input.required<NextArrival | null>();
  readonly vehicle = input.required<ArtVehicle>();
  /** "Red Line", for the caption's reason. Empty for a bus. */
  readonly lineName = input('');
  /** Pinned over the gallery view in place of the next arrival, for a screen that is not a stop's. */
  readonly pinned = input<string | null>(null);
  /** The gallery's close button. */
  readonly closeLabel = input('Back to arrivals');

  private readonly art = inject(ArtService);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('gallery');

  protected readonly open = signal(false);

  protected readonly work = computed(() => this.pick()?.work ?? null);
  protected readonly size = computed(() => {
    const work = this.work();
    return work ? hungSize(work.width, work.height) : null;
  });
  protected readonly byline = computed(() => {
    const work = this.work();
    return work ? artworkByline(work) : '';
  });
  /** "Look at Water Lilies by Claude Monet, 1906": the picture is the button, so it needs a name. */
  protected readonly label = computed(() => {
    const work = this.work();
    return work ? `Look at ${work.title}${this.byline() ? ` by ${this.byline()}` : ''}` : '';
  });
  /** Empty under data saver: the frame then shows the placeholder alone. */
  protected readonly thumbUrl = computed(() => this.art.saveData ? '' : this.imageUrl(200));
  /** The picture hangs at about 100 px, so a phone's dense screen wants the 400 px rendering. */
  protected readonly thumbSet = computed(() =>
    this.thumbUrl() ? `${this.imageUrl(200)} 200w, ${this.imageUrl(400)} 400w` : '');
  protected readonly fullUrl = computed(() => this.imageUrl(843));
  protected readonly pageUrl = computed(() => {
    const work = this.work();
    return work ? artworkPageUrl(work) : '';
  });
  protected readonly source = computed(() => this.art.catalog()?.source ?? '');
  protected readonly nextLine = computed(() => this.pinned() ?? nextArrivalLine(this.vehicle(), this.next()));
  protected readonly reason = computed(() => {
    const pick = this.pick();
    return pick ? reasonLine(pick.reason, this.lineName()) : '';
  });

  private imageUrl(width: ArtImageWidth): string {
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

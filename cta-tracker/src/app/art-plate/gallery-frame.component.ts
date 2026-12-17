import {
  Component, ChangeDetectionStrategy, DestroyRef, ElementRef, afterNextRender, computed, inject, input,
  signal, viewChild
} from '@angular/core';
import { galleryFrame, galleryRoom } from '../services/art/art-frame';

/** How far a drag turns the frame, in degrees. */
const MAX_TURN = 28;
const MAX_TIP = 18;

/**
 * The gallery view's picture in a 3D frame: the hung picture's thin black moulding and white mat,
 * with depth, swaying slowly side to side so its edges show. A drag turns it further; letting go
 * eases it back.
 *
 * It is CSS alone, so nothing loads for it, and it exists only while the gallery is open (the
 * parent's `@if (open())`), so nothing runs while it is closed. Under `prefers-reduced-motion` it
 * holds still at a slight angle. The drag listeners are added by hand rather than bound in the
 * template, so a pointer move restyles one element and never runs change detection. On touch only a
 * sideways drag turns it, and `touch-action: pan-y` leaves the caption free to scroll.
 *
 * The frame is sized from the work's proportions and the screen (`galleryFrame`), and sized again
 * when the window changes.
 */
@Component({
  selector: 'app-gallery-frame',
  template: `
    <div class="stage" #stage>
      <div class="tilt" #tilt>
        <div class="frame" [style]="frameStyle()">
          <div class="shadow"></div>
          <div class="edge top"></div><div class="edge bottom"></div>
          <div class="edge left"></div><div class="edge right"></div>
          <div class="face">
            <div class="mat"><div class="bevel"><div class="picture"><ng-content /></div></div></div>
            <div class="strip s-top"></div><div class="strip s-bottom"></div>
            <div class="strip s-left"></div><div class="strip s-right"></div>
          </div>
        </div>
      </div>
    </div>
  `,
  styleUrls: ['./gallery-frame.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class GalleryFrameComponent {
  readonly workWidth = input.required<number>();
  readonly workHeight = input.required<number>();

  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly tilt = viewChild.required<ElementRef<HTMLElement>>('tilt');
  /** A phone's size until the first render reads the real window. */
  private readonly viewport = signal({ width: 390, height: 844 });

  protected readonly frame = computed(() => {
    const room = galleryRoom(this.viewport().width, this.viewport().height);
    return galleryFrame(this.workWidth(), this.workHeight(), room.width, room.height);
  });

  /** The sizes the stylesheet draws from, as custom properties. */
  protected readonly frameStyle = computed(() => {
    const f = this.frame();
    return {
      '--fw': `${f.width}px`, '--fh': `${f.height}px`, '--w': `${f.mould}px`,
      '--m': `${f.mat}px`, '--bev': `${f.bevel}px`, '--d': `${f.depth}px`
    };
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const measure = () => this.viewport.set({ width: innerWidth, height: innerHeight });
      measure();
      const stage = this.stage().nativeElement;
      const tilt = this.tilt().nativeElement;
      let down: { x: number; y: number } | null = null;
      const onDown = (event: PointerEvent) => {
        down = { x: event.clientX, y: event.clientY };
        tilt.classList.add('drag');
        stage.setPointerCapture(event.pointerId);
      };
      const onMove = (event: PointerEvent) => {
        if (!down) return;
        const turn = clamp((event.clientX - down.x) / 5, MAX_TURN);
        const tip = event.pointerType === 'touch' ? 0 : clamp(-(event.clientY - down.y) / 6, MAX_TIP);
        tilt.style.setProperty('--ty', `${turn}deg`);
        tilt.style.setProperty('--tx', `${tip}deg`);
      };
      const onUp = () => {
        down = null;
        tilt.classList.remove('drag');
        tilt.style.setProperty('--ty', '0deg');
        tilt.style.setProperty('--tx', '0deg');
      };
      stage.addEventListener('pointerdown', onDown);
      stage.addEventListener('pointermove', onMove);
      stage.addEventListener('pointerup', onUp);
      stage.addEventListener('pointercancel', onUp);
      addEventListener('resize', measure, { passive: true });
      destroyRef.onDestroy(() => {
        stage.removeEventListener('pointerdown', onDown);
        stage.removeEventListener('pointermove', onMove);
        stage.removeEventListener('pointerup', onUp);
        stage.removeEventListener('pointercancel', onUp);
        removeEventListener('resize', measure);
      });
    });
  }
}

function clamp(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

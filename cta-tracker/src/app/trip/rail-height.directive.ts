import { Directive, ElementRef, DestroyRef, afterNextRender, inject, output } from '@angular/core';

/** Tells the trip screen how tall a ride's line is drawn, so it knows how many stops fit on it. */
@Directive({ selector: '[appRailHeight]' })
export class RailHeightDirective {
  readonly appRailHeight = output<number>();

  constructor() {
    const element = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') {
        this.appRailHeight.emit(element.getBoundingClientRect().height);
        return;
      }
      const observer = new ResizeObserver(entries => this.appRailHeight.emit(entries[0]?.contentRect.height ?? 0));
      observer.observe(element);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}

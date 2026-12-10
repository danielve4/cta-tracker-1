import { Component, ChangeDetectionStrategy, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { VehicleKind, followCommands, looksLikeCarNumber, readVehicleNumber } from '../services/follow-number';

/**
 * Follow a bus or train by the number on it: the fleet number painted on a bus, or a train's run
 * number from the small window at the front of its first car. It only opens the follow screen;
 * a destination is picked there, from the stops the vehicle still has to reach.
 */
@Component({
  selector: 'app-follow-number',
  templateUrl: './follow-number.component.html',
  styleUrls: ['./follow-number.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FollowNumberComponent {
  private readonly router = inject(Router);

  protected readonly kind = signal<VehicleKind>('bus');
  protected readonly typed = signal('');

  protected readonly number = computed(() => readVehicleNumber(this.kind(), this.typed()));
  protected readonly carNumber = computed(() => {
    const number = this.number();
    return this.kind() === 'train' && !!number && looksLikeCarNumber(number);
  });

  protected pickKind(kind: VehicleKind): void {
    this.kind.set(kind);
  }

  protected follow(event: Event): void {
    event.preventDefault();
    const number = this.number();
    if (number) {
      this.router.navigate(followCommands(this.kind(), number));
    }
  }
}

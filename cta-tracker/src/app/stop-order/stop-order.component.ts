import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DisplayPreferencesService } from '../services/display-preferences.service';
import { StopOrderBy } from '../services/stop-order';

/**
 * The order chips under the Stops and Stations search box: along the route or by name, and a
 * Reverse chip that flips either. One choice for both lists, remembered on the phone.
 */
@Component({
  selector: 'app-stop-order',
  templateUrl: './stop-order.component.html',
  styleUrls: ['./stop-order.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class StopOrderComponent {
  private readonly prefs = inject(DisplayPreferencesService);

  /** What the route order is called here: "Route order" for a bus, "Line order" for a train. */
  readonly routeLabel = input('Route order');

  protected readonly order = this.prefs.stopOrder;
  protected readonly nameLabel = computed(() =>
    this.order().by === 'name' && this.order().reversed ? 'Z to A' : 'A to Z');

  protected pick(by: StopOrderBy): void {
    if (this.order().by !== by) {
      this.prefs.setStopOrder({ by, reversed: false });
    }
  }

  protected reverse(): void {
    this.prefs.setStopOrder({ ...this.order(), reversed: !this.order().reversed });
  }
}

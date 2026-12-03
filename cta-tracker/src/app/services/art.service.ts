import { Injectable, PLATFORM_ID, computed, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ART_CATALOG_URL, parseArtCatalog } from './art/art-catalog';
import { ArtPick, ArtStop, pickArtwork } from './art/art-picker';
import { DisplayPreferencesService } from './display-preferences.service';

/**
 * The art catalog, fetched once and shared by both arrivals screens.
 *
 * Art is a side channel, like alerts: a failed or malformed fetch leaves `catalog` null, every
 * pick comes back null, and the screens fall back to a bare wall with no picture. Nothing here
 * can reach the arrivals request.
 *
 * Settings > Art turns it off. Off means the catalog is never fetched and every pick is null, so
 * there is no picture, the wall is unpainted and a bus is painted in slate; the room itself stays.
 */
@Injectable({ providedIn: 'root' })
export class ArtService {
  private readonly prefs = inject(DisplayPreferencesService);
  private readonly resource = httpResource<unknown>(() => this.prefs.showArt() ? ART_CATALOG_URL : undefined);

  /**
   * The browser's data-saver flag. With it on the picture shows only the work's placeholder, which
   * ships in the catalog, and the museum is asked for nothing until the rider opens the gallery.
   */
  readonly saveData = isPlatformBrowser(inject(PLATFORM_ID))
    && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

  readonly catalog = computed(() => {
    // The resource keeps its last value when its request goes away, so the setting is checked here too.
    if (!this.prefs.showArt() || !this.resource.hasValue()) {
      return null;
    }
    return parseArtCatalog(this.resource.value());
  });

  /**
   * The piece for a stop today. Reads the date when called, so a screen left open over midnight
   * keeps yesterday's piece until its inputs next change; that is fine for a wall.
   */
  pick(stop: ArtStop): ArtPick | null {
    return pickArtwork(this.catalog(), stop, new Date());
  }
}

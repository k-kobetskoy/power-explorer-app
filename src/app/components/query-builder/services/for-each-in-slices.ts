import { NgZone } from '@angular/core';
import { Observable } from 'rxjs';

/** After this long a slice ends, so that the app can take input and draw */
export const SLICE_MS = 40;

/**
 * Calls `visit` for every item, a slice of time after a slice, and then emits. The first slice runs at once, so a
 * short list is done on subscribing. Unsubscribing stops the work.
 *
 * The next slice is asked for by a message: timers and frames slow down in a hidden window. The slices run outside
 * of Angular's zone, so change detection does not run after each of them.
 */
export function forEachInSlices<T>(items: readonly T[], visit: (item: T) => void, zone: NgZone): Observable<void> {
  return new Observable<void>(subscriber => {
    const { port1, port2 } = new MessageChannel();
    let next = 0;

    const runSlice = () => {
      const end = performance.now() + SLICE_MS;
      try {
        // at least one item a slice, so that the work always moves on
        while (next < items.length) {
          visit(items[next++]);
          if (performance.now() >= end) {
            break;
          }
        }
      } catch (error) {
        zone.run(() => subscriber.error(error));
        return;
      }

      if (next < items.length) {
        port2.postMessage(null);
      } else {
        zone.run(() => {
          subscriber.next();
          subscriber.complete();
        });
      }
    };

    zone.runOutsideAngular(() => port1.onmessage = runSlice);
    runSlice();

    return () => {
      port1.close();
      port2.close();
    };
  });
}

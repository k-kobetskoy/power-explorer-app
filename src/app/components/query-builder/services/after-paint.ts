import { Observable, animationFrames, delay, race, take, timer } from 'rxjs';

/** A hidden window draws no frame: after this long the wait ends without one */
export const PAINT_WAIT_LIMIT_MS = 200;

/** Emits once, after the screen had a chance to draw what was changed before the subscription */
export function afterPaint(): Observable<unknown> {
  // the delay runs after the frame is drawn, the frame callback itself runs before
  return race(animationFrames().pipe(delay(0)), timer(PAINT_WAIT_LIMIT_MS)).pipe(take(1));
}

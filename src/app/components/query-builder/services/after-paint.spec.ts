import { firstValueFrom } from 'rxjs';
import { PAINT_WAIT_LIMIT_MS, afterPaint } from './after-paint';

describe('afterPaint', () => {
  it('emits after a frame, not at once', async () => {
    let frameDrawn = false;
    let emitted = false;
    requestAnimationFrame(() => frameDrawn = true);
    const waited = firstValueFrom(afterPaint()).then(() => emitted = true);

    expect(emitted).toBe(false);
    await waited;
    expect(frameDrawn).toBe(true);
  });

  it('emits without a frame, as in a hidden window', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    const started = performance.now();

    await firstValueFrom(afterPaint());

    expect(performance.now() - started).toBeGreaterThanOrEqual(PAINT_WAIT_LIMIT_MS - 10);
  });
});

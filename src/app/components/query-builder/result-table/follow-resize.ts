export interface ResizeHandlers {
  /** The width the pointer asks for, from its first move on */
  resize(width: number): void;
  /** Escape: the widths from before the drag come back */
  cancel(): void;
  /** `resized` is false when the width did not change or the change was cancelled */
  end(resized: boolean): void;
}

/** Follows a pointer that drags the edge of a column until it is let go. Returns how to end it earlier. */
export function followResize(start: PointerEvent, startWidth: number, handlers: ResizeHandlers): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  let resized = false;
  const end = () => {
    listeners.abort();
    document.body.style.cursor = '';
    handlers.end(resized);
  };
  document.body.style.cursor = 'col-resize';

  document.addEventListener('pointermove', move => {
    // released where the page could not see it
    if (!move.buttons) return end();
    if (!resized && move.clientX === start.clientX) return;

    resized = true;
    handlers.resize(startWidth + move.clientX - start.clientX);
  }, { signal });
  document.addEventListener('pointerup', end, { signal });
  document.addEventListener('pointercancel', end, { signal });
  document.addEventListener('keydown', key => {
    if (key.key !== 'Escape') return;
    key.preventDefault();
    key.stopPropagation();
    resized = false;
    handlers.cancel();
    end();
  }, { signal, capture: true });

  return end;
}

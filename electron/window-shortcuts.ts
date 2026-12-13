import { app, BrowserWindow, Input, WebContents } from 'electron';

const ZOOM_STEP = 0.5;
const MIN_ZOOM_LEVEL = -3;
const MAX_ZOOM_LEVEL = 3;

/**
 * Keyboard shortcuts that came from the default application menu, which the app does not have.
 * Zoom works everywhere; reload and DevTools only in an unpackaged (development) run.
 */
export function registerWindowShortcuts(window: BrowserWindow): void {
  const contents = window.webContents;

  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.meta) return;

    const action = zoomAction(contents, input) ?? (app.isPackaged ? undefined : devAction(contents, input));
    if (action) {
      event.preventDefault();
      action();
    }
  });
}

function zoomAction(contents: WebContents, input: Input): (() => void) | undefined {
  // Alt is excluded because AltGr arrives as Ctrl+Alt and types characters on many layouts
  if (!input.control || input.alt) return undefined;

  const zoomBy = (step: number) => () => {
    const level = contents.getZoomLevel() + step;
    contents.setZoomLevel(Math.min(MAX_ZOOM_LEVEL, Math.max(MIN_ZOOM_LEVEL, level)));
  };

  // The numpad keys report the same '+', '-' and '0'
  if (input.key === '+' || input.key === '=') return zoomBy(ZOOM_STEP);
  if (input.key === '-') return zoomBy(-ZOOM_STEP);
  if (input.key === '0') return () => contents.setZoomLevel(0);
  return undefined;
}

function devAction(contents: WebContents, input: Input): (() => void) | undefined {
  if (input.alt) return undefined;

  // Letters are matched by physical key (code), so they also work on a Cyrillic layout
  const reload = (input.key === 'F5' && !input.control && !input.shift)
    || (input.code === 'KeyR' && input.control && !input.shift);
  if (reload) return () => contents.reload();

  const devTools = (input.key === 'F12' && !input.control && !input.shift)
    || (input.code === 'KeyI' && input.control && input.shift);
  if (devTools) return () => contents.toggleDevTools();

  return undefined;
}

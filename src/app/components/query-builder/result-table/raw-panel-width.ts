export const RAW_PANEL_MAX_WIDTH = 300;

/**
 * Initial width in pixels of the raw JSON panel: 300, but at most half of the split.
 * 300 when the split cannot be measured (its width is 0, e.g. before the first layout).
 */
export function rawPanelInitialWidth(splitWidth: number): number {
  if (!(splitWidth > 0)) {
    return RAW_PANEL_MAX_WIDTH;
  }

  return Math.min(RAW_PANEL_MAX_WIDTH, Math.floor(splitWidth / 2));
}

import { SPLIT_MIN_WIDTH } from '../code-view/code-panel-width';

export const METADATA_MIN_WIDTH = 280;
export const METADATA_DEFAULT_WIDTH = 320;
/** The content of the Xml and Result tabs next to the panel. */
export const METADATA_CONTENT_MIN_WIDTH = 280;
export const METADATA_GUTTER_WIDTH = 8;
/** The space outside the panel and the content, which their split areas hold besides them. */
export const METADATA_SIDE_PADDING = 12;

export interface MetadataLayout {
  /** No room for both: the panel lies over the content. */
  readonly covered: boolean;
  readonly panelWidth: number;
  /** What the content of the tabs has, and the code panel shares with the XML editor. */
  readonly contentWidth: number;
}

/**
 * `totalWidth` is what the panel and the content have together, 0 until it is measured. Below the width of the
 * split of the code panel there is no room for both.
 */
export function metadataLayout(totalWidth: number, open: boolean, storedWidth: number): MetadataLayout {
  if (!open || !totalWidth) {
    return { covered: false, panelWidth: storedWidth, contentWidth: totalWidth };
  }
  if (totalWidth < SPLIT_MIN_WIDTH) {
    return { covered: true, panelWidth: totalWidth, contentWidth: totalWidth };
  }

  const room = totalWidth - METADATA_GUTTER_WIDTH;
  const panelWidth = Math.round(Math.max(METADATA_MIN_WIDTH, Math.min(storedWidth, room - METADATA_CONTENT_MIN_WIDTH)));
  return { covered: false, panelWidth, contentWidth: room - panelWidth };
}

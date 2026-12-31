export const XML_MIN_WIDTH = 280;
export const CODE_MIN_WIDTH = 292;
export const GUTTER_WIDTH = 8;
/** Below this width there is no room for both: the code lies over the XML. */
export const SPLIT_MIN_WIDTH = 600;

/** The width in pixels of the code next to the XML, for its share of the room beside the splitter. */
export function codePanelWidth(totalWidth: number, share: number): number {
  const room = totalWidth - GUTTER_WIDTH;
  return Math.round(Math.max(CODE_MIN_WIDTH, Math.min(share * room, room - XML_MIN_WIDTH)));
}

export function codePanelShare(totalWidth: number, codeWidth: number): number {
  return codeWidth / (totalWidth - GUTTER_WIDTH);
}

/** How the user arranged the columns of a result. Columns are named by their id, see `column-identity.ts` */
export interface ColumnLayout {
  /** Empty while the columns are shown in the order of the query */
  readonly order: readonly string[];
  readonly hidden: ReadonlySet<string>;
  /** In pixels */
  readonly widths: ReadonlyMap<string, number>;
}

export const MIN_COLUMN_WIDTH = 64;
export const MAX_COLUMN_WIDTH = 1000;
/** The widest a column gets when it is fitted to its content */
export const MAX_FITTED_WIDTH = 600;
/** The widest a column gets when it comes back or arrives while the other widths are fixed */
export const MAX_NEW_COLUMN_WIDTH = 300;
export const COLUMN_WIDTH_STEP = 16;

export const DEFAULT_LAYOUT: ColumnLayout = { order: [], hidden: new Set(), widths: new Map() };

export function clampWidth(width: number, max = MAX_COLUMN_WIDTH): number {
  return Math.min(Math.max(width, MIN_COLUMN_WIDTH), max);
}

export function isDefaultLayout({ order, hidden, widths }: ColumnLayout): boolean {
  return !order.length && !hidden.size && !widths.size;
}

/** The columns of the result in the order to show them: what the user has not placed comes last */
export function orderedIds(present: readonly string[], order: readonly string[]): string[] {
  if (!order.length) {
    return [...present];
  }

  const there = new Set(present);
  const placed = order.filter(id => there.has(id));
  const known = new Set(placed);

  return [...placed, ...present.filter(id => !known.has(id))];
}

/** The ordered columns that are on screen. A result never loses all of them. */
export function shownIds(ordered: readonly string[], hidden: ReadonlySet<string>): string[] {
  const shown = ordered.filter(id => !hidden.has(id));
  return shown.length || !ordered.length ? shown : [ordered[0]];
}

/** Puts a column before another one, or at the end when `beforeId` is null */
export function moveColumn(layout: ColumnLayout, present: readonly string[], id: string, beforeId: string | null): ColumnLayout {
  if (id === beforeId) {
    return layout;
  }

  const moved = orderedIds(present, layout.order).filter(other => other !== id);
  moved.splice(beforeId === null ? moved.length : moved.indexOf(beforeId), 0, id);

  if (moved.every((other, index) => other === present[index])) {
    return { ...layout, order: [] };
  }

  return { ...layout, order: withAbsent(moved, layout.order) };
}

/** Columns that this answer does not have keep their place: each after the column it followed */
function withAbsent(moved: string[], order: readonly string[]): string[] {
  const result = [...moved];
  const listed = new Set(moved);

  order.forEach((id, index) => {
    if (!listed.has(id)) {
      result.splice(index ? result.indexOf(order[index - 1]) + 1 : 0, 0, id);
      listed.add(id);
    }
  });

  return result;
}

/** Hides or shows columns. Hiding never takes the last column on screen. */
export function setHidden(layout: ColumnLayout, present: readonly string[], ids: readonly string[], hide: boolean): ColumnLayout {
  const hidden = new Set(layout.hidden);
  ids.forEach(id => hide ? hidden.add(id) : hidden.delete(id));

  if (present.length && present.every(id => hidden.has(id))) {
    hidden.delete(shownIds(orderedIds(present, layout.order), layout.hidden)[0]);
  }

  return { ...layout, hidden };
}

export function setWidths(layout: ColumnLayout, widths: Iterable<readonly [string, number]>): ColumnLayout {
  return { ...layout, widths: new Map([...layout.widths, ...widths]) };
}

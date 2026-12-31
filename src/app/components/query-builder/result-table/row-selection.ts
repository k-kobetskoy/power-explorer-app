import { ResultRow } from '../services/result-table/result-rows';

export interface RowSelection {
  readonly rows: ReadonlySet<ResultRow>;
  /** The last row picked without Shift: a range starts there */
  readonly anchor: ResultRow | null;
}

export const NO_SELECTION: RowSelection = { rows: new Set(), anchor: null };

export const selectOnly = (row: ResultRow): RowSelection => ({ rows: new Set([row]), anchor: row });

/** Adds the row, or takes it out when it is selected */
export function toggleRow(selection: RowSelection, row: ResultRow): RowSelection {
  const rows = new Set(selection.rows);
  if (!rows.delete(row)) {
    rows.add(row);
  }
  return { rows, anchor: row };
}

/** The rows from the anchor to `to` in the order of the table; they replace the selection */
export function selectRange(selection: RowSelection, ordered: readonly ResultRow[], to: ResultRow): RowSelection {
  const anchor = selection.anchor && ordered.includes(selection.anchor) ? selection.anchor : to;
  const [first, last] = [ordered.indexOf(anchor), ordered.indexOf(to)].sort((a, b) => a - b);

  return { rows: new Set(ordered.slice(first, last + 1)), anchor };
}

export const selectAll = (selection: RowSelection, ordered: readonly ResultRow[]): RowSelection =>
  ({ rows: new Set(ordered), anchor: selection.anchor });

/** The selected rows as the table lists them, whatever the order they were picked in */
export const inTableOrder = (selection: RowSelection, ordered: readonly ResultRow[]): ResultRow[] =>
  ordered.filter(row => selection.rows.has(row));

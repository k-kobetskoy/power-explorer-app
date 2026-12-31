/** A cell of the page on screen: both counted from 0 */
export interface CellPosition {
  row: number;
  column: number;
}

/**
 * Where an arrow, Home or End takes the focus on a page of `rows` by `columns` cells; null for other keys.
 * `mod` is Ctrl or Cmd: with Home and End it means the first and the last cell of the page.
 */
export function cellAfterKey(key: string, mod: boolean, from: CellPosition, rows: number, columns: number): CellPosition | null {
  const within = (value: number, count: number) => Math.min(Math.max(value, 0), count - 1);
  const to = (row: number, column: number): CellPosition => ({ row: within(row, rows), column: within(column, columns) });

  switch (key) {
    case 'Home': return to(mod ? 0 : from.row, 0);
    case 'End': return to(mod ? rows - 1 : from.row, columns - 1);
  }
  if (mod) return null;

  switch (key) {
    case 'ArrowUp': return to(from.row - 1, from.column);
    case 'ArrowDown': return to(from.row + 1, from.column);
    case 'ArrowLeft': return to(from.row, from.column - 1);
    case 'ArrowRight': return to(from.row, from.column + 1);
    default: return null;
  }
}

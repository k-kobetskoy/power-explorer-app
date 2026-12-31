import { ResultRow } from '../services/result-table/result-rows';
import { textsReader } from '../services/result-table/shape-result';

/** Joins the cells of a row: the filter is one line, so a match cannot span two cells */
const CELL_END = '\n';

/**
 * The text each row is searched in: the given columns, as they are shown now, in lower case. Worked out once
 * for a result, so that typing only compares strings.
 */
export function searchTexts(rows: readonly ResultRow[], columns: readonly string[], formatted: boolean): string[] {
  const read = textsReader(columns, formatted);
  return rows.map(row => read(row.rowData.attributes).join(CELL_END).toLowerCase());
}

/** The rows whose text holds the filter, without regard to case. `texts` are `searchTexts` of the same rows. */
export function matchingRows(rows: readonly ResultRow[], texts: readonly string[], filter: string): ResultRow[] {
  const wanted = filter.toLowerCase();
  return rows.filter((_, index) => texts[index].includes(wanted));
}

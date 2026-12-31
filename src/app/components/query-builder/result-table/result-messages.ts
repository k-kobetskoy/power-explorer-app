import { formatRowCount } from './row-count-label';

/** The texts of the result table; the screen reader hears some of them too */
export const STOPPED_BEFORE_ROWS = 'Query stopped before any rows were loaded';
export const PAUSED_NOTICE = 'Paused: more rows can slow the app down';
export const CUT_OFF_NOTICE = '50,000 row limit reached, rows may be missing';

export const LOADING_ALL = 'Loading all rows';
export const loadedSoFar = (count: number): string => `${formatRowCount(count)} rows loaded`;
export const allLoaded = (count: number): string => `All ${formatRowCount(count)} rows loaded`;
export const stoppedAt = (count: number): string => `Stopped. ${formatRowCount(count)} rows loaded`;
export const pausedAt = (count: number): string => `Paused at ${formatRowCount(count)} rows. More rows can slow the app down`;

export const FILTER_CLEARED = 'Filter cleared';
export const LAYOUT_RESET = 'Column layout reset';

/** The count next to the filter; `partial` while the query has rows that are not loaded */
export const matchCount = (matches: number, loaded: number, partial: boolean): string =>
  `${formatRowCount(matches)} of ${formatRowCount(loaded)}${partial ? ' loaded' : ''}`;
export const matchesAnnouncement = (matches: number, loaded: number, partial: boolean): string =>
  matches ? `${formatRowCount(matches)} of ${formatRowCount(loaded)} ${partial ? 'loaded ' : ''}rows match` : 'No rows match';
export const noMatch = (filter: string, partial: boolean): string => `No ${partial ? 'loaded ' : ''}row matches "${filter}"`;
export const onlyLoadedSearched = (loaded: number): string => `Only the ${formatRowCount(loaded)} loaded rows are searched`;

export const columnMoved = (name: string, position: number, count: number): string => `${name} moved to position ${position} of ${count}`;
export const columnWidth = (name: string, width: number): string => `${name}, width ${Math.round(width)} pixels`;
export const columnsShown = (shown: number, count: number): string => `${shown} of ${count} columns shown`;
export const columnHidden = (name: string, shown: number, count: number): string => `${name} hidden, ${columnsShown(shown, count)}`;
export const columnShown = (name: string, shown: number, count: number): string => `${name} shown, ${columnsShown(shown, count)}`;

// Selection, copying and export
export const ENVIRONMENT_CHANGED = 'Environment changed: run the query again to load the rest';
export const LOADED_ROWS_ONLY = 'Loaded rows only, the query has more.';
export const STILL_LOADING = 'Still loading. Wait or press Stop.';
export const NO_RECORD_ID = 'No record id in this result';
export const SELECTION_CLEARED = 'Selection cleared';
export const CELL_EMPTY = 'Cell is empty';
export const COPIED_VALUE = 'Copied value';
export const COPIED_LINKED_RECORD = 'Copied link to linked record';
export const COPY_VALUE_FAILED = 'Could not copy the value.';
export const COPY_ROWS_FAILED = 'Could not copy the rows.';
export const COPY_LINK_FAILED = 'Could not copy the link.';
export const CSV_FAILED = 'Could not create the CSV file.';

/** "1 row", "1,240 rows", "3 selected rows" */
const rowsOf = (count: number, kind = ''): string => `${formatRowCount(count)} ${kind}${count === 1 ? 'row' : 'rows'}`;

export const rowsSelected = (count: number): string => `${rowsOf(count)} selected`;
export const copiedRows = (count: number): string => `Copied ${rowsOf(count)}`;
export const copiedRecordLink = (rowNumber: number): string => `Copied link to record ${rowNumber}`;
export const copiedLookupLink = (name: string): string => `Copied link to ${name}`;
export const exportingRows = (count: number): string => `Exporting ${rowsOf(count)} to CSV`;
export const hiddenColumnsLeftOut = (count: number): string =>
  count === 1 ? '1 hidden column is left out.' : `${formatRowCount(count)} hidden columns are left out.`;

/** Which rows "all" means: every row of the result, only the loaded ones, or only those the filter left */
export type RowScope = 'all' | 'loaded' | 'matching';

export function copyAllLabel(count: number, scope: RowScope): string {
  if (scope === 'matching') return count ? `Copy ${rowsOf(count, 'matching ')}` : 'Copy matching rows';
  return `Copy ${count === 1 ? '' : 'all '}${rowsOf(count, scope === 'loaded' ? 'loaded ' : '')}`;
}

export function exportLabel(count: number, scope: RowScope): string {
  if (scope === 'matching') return count ? `Export ${rowsOf(count, 'matching ')} to CSV` : 'Export matching rows to CSV';
  return `Export ${rowsOf(count, scope === 'loaded' ? 'loaded ' : '')} to CSV`;
}

export const copySelectedLabel = (count: number): string => count ? `Copy ${rowsOf(count, 'selected ')}` : 'Copy selected rows';
export const copyRowsLabel = (count: number): string => count > 1 ? `Copy ${rowsOf(count)}` : 'Copy row';

// Raw JSON in parts
export const SEARCH_COVERS_PART = 'Search covers only the rows shown';

/** The label over one part, in pieces: a narrow panel hides the outer ones */
export const partLabel = (first: number, last: number, total: number, selected: boolean) => ({
  before: selected ? '' : 'Rows ',
  range: `${formatRowCount(first)} - ${formatRowCount(last)}`,
  after: ` of ${formatRowCount(total)}${selected ? ' selected' : ''}`
});

export const partAnnouncement = (first: number, last: number, total: number, selected: boolean): string =>
  `${selected ? 'Selected rows' : 'Rows'} ${formatRowCount(first)} to ${formatRowCount(last)} of ${formatRowCount(total)}`;

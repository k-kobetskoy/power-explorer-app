import { TotalRecordCount } from '../services/xml-executor.service';

/** Dataverse counts at most this many records; above it the total is not known. */
export const TOTAL_RECORD_COUNT_LIMIT = 5000;

const numberFormat = new Intl.NumberFormat('en-US');

export const formatRowCount = (count: number): string => numberFormat.format(count);

/**
 * The count of rows in the footer: what is loaded, and the total when Dataverse reported one.
 * Without a usable total it is the plain count.
 */
export function rowCountLabel(loaded: number, total: TotalRecordCount | null | undefined): string {
  let totalText: string | null;

  if (!total) {
    totalText = null;
  } else if (total.limitExceeded) {
    // at the limit or above, "5,000+" says nothing the loaded count does not
    totalText = loaded < TOTAL_RECORD_COUNT_LIMIT ? `${formatRowCount(TOTAL_RECORD_COUNT_LIMIT)}+` : null;
  } else {
    totalText = formatRowCount(total.count!);
  }

  return totalText === null ? `${formatRowCount(loaded)} rows` : `${formatRowCount(loaded)} of ${totalText} rows`;
}

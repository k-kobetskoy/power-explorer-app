import { TotalRecordCount } from '../services/xml-executor.service';

/** Dataverse counts at most this many records; above it the total is not known. */
export const TOTAL_RECORD_COUNT_LIMIT = 5000;

/**
 * The count of rows in the footer: what is loaded, and the total when Dataverse reported one.
 * Without a usable total it is the plain count.
 */
export function rowCountLabel(loaded: number, total: TotalRecordCount | null | undefined, hasMore: boolean): string {
  let totalText: string | null;

  if (!total) {
    totalText = null;
  } else if (total.limitExceeded) {
    // at the limit or above, "5000+" says nothing the loaded count does not
    totalText = loaded < TOTAL_RECORD_COUNT_LIMIT ? `${TOTAL_RECORD_COUNT_LIMIT}+` : null;
  } else {
    totalText = String(total.count);
  }

  if (totalText === null) {
    return hasMore ? `${loaded} rows loaded, more are available` : `${loaded} rows`;
  }

  return hasMore ? `${loaded} of ${totalText} rows loaded` : `${loaded} of ${totalText} rows`;
}

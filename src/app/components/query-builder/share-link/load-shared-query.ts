import type { SharedLink } from '../../../../../shared/share-link';
import { readShare } from './share-api';
import { SharedQuery, openSharedRecord } from './share-record';

/** The query of a link, or why there is none, worded for the user */
export type SharedQueryResult = { query: SharedQuery } | { problem: string };

const INCOMPLETE = 'This link is not complete. Copy the whole link and open it again.';
const PROBLEMS = {
  gone: 'This link no longer works. A shared query is deleted after one day.',
  incomplete: INCOMPLETE,
  failed: 'The shared query did not load. Check your connection and open the link again.'
};

export async function loadSharedQuery({ id, key }: SharedLink): Promise<SharedQueryResult> {
  const result = await readShare(id);
  if (result.status !== 'found') return { problem: PROBLEMS[result.status] };

  try {
    return { query: await openSharedRecord(result.data, key) };
  } catch {
    // A wrong or cut key and a changed record look the same
    return { problem: INCOMPLETE };
  }
}

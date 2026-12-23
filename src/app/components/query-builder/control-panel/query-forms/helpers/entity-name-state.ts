import { Observable, of } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import type { QueryChecksService } from '../../../services/query-checks.service';

/** True while the entity name of a node is not valid because the check could not be made, not because the name is wrong. */
export function entityNameCouldNotBeChecked$(checks: QueryChecksService, entityId: string | null | undefined): Observable<boolean> {
  if (!entityId) {
    return of(false);
  }

  return checks.entityName$(entityId).pipe(map(state => state.couldNotCheck), distinctUntilChanged());
}

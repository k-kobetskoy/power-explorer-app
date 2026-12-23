import { Observable, of } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { QueryNode } from '../../../models/query-node';
import type { QueryChecksService } from '../../../services/query-checks.service';

/** True while the entity name of a node is not valid because the check could not be made, not because the name is wrong. */
export function entityNameCouldNotBeChecked$(checks: QueryChecksService, entityNode: QueryNode | null): Observable<boolean> {
  if (!entityNode) {
    return of(false);
  }

  return checks.entityName$(entityNode.id).pipe(map(state => state.couldNotCheck), distinctUntilChanged());
}

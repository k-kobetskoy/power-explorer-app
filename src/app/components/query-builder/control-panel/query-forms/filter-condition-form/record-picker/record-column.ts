/** Which records a condition can point to: what the value field needs to offer a search. */
import { Observable, Subject, combineLatest, concat, merge, of } from 'rxjs';
import { catchError, map, startWith, switchMap, take } from 'rxjs/operators';
import { findByNameInAnyCase } from '../../../../core/metadata';
import { AttributeType } from '../../../../models/constants/dataverse/attribute-types';
import { AttributeEntityService, LookupTargets } from '../../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../../services/entity-services/entity-entity.service';
import { RecordTable } from '../../../../services/entity-services/record.service';
import { QueryChecksService } from '../../../../services/query-checks.service';
import { QueryStore } from '../../../../store/query-store';
import { columnOwnerMetadata$ } from '../../helpers/entity-metadata';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';

export type RecordColumn = {
  /** Tells the columns apart, for what is remembered about them. */
  key: string;
} & (
  | { state: 'loading' }
  | { state: 'failed'; retry: () => void }
  | { state: 'ready'; tables: RecordTable[] }
);

const LOOKUP_TYPES: string[] = [AttributeType.LOOKUP, AttributeType.OWNER, AttributeType.CUSTOMER];

export interface RecordColumnSources {
  checks: QueryChecksService;
  store: QueryStore;
  attributes: AttributeEntityService;
  entities: EntityEntityService;
}

/**
 * The records the column of a condition takes: those of the targets of a lookup, or of its own table for the
 * primary key. Null while the column takes no record, as other `Uniqueidentifier` columns never do.
 */
export function recordColumn$(
  { checks, store, attributes, entities }: RecordColumnSources, nodeId: string, column: string, attributeType: string
): Observable<RecordColumn | null> {
  const isLookup = LOOKUP_TYPES.includes(attributeType);
  if (!isLookup && attributeType !== AttributeType.UNIQUE_IDENTIFIER) {
    return of(null);
  }

  const name = column.toLowerCase();
  const loading: RecordColumn | null = isLookup ? { key: name, state: 'loading' } : null;
  const retry$ = new Subject<void>();

  const load = (entityName: string): Observable<RecordColumn | null> => {
    const key = `${entityName.toLowerCase()}.${name}`;
    const targets$: Observable<LookupTargets> = isLookup ? attributes.getLookupTargets(entityName) : of({});

    return combineLatest([entities.getEntities(), targets$]).pipe(
      map(([tables, targets]): RecordColumn | null => {
        if (isLookup) {
          return { key, state: 'ready', tables: recordTables(tables, targets[name] ?? []) };
        }

        const owner = findByNameInAnyCase(tables, entityName);
        return owner?.primaryIdAttribute?.toLowerCase() === name ? { key, state: 'ready', tables: recordTables(tables, [owner.logicalName]) } : null;
      }),
      startWith(loading),
      catchError(() => concat(
        of<RecordColumn | null>(isLookup ? { key, state: 'failed', retry: () => retry$.next() } : null),
        merge(retry$, attributes.changes$).pipe(take(1), switchMap(() => load(entityName)))
      ))
    );
  };

  return columnOwnerMetadata$<RecordColumn | null>(checks, store.tree$, nodeId, { load, empty: loading, retryOn$: attributes.changes$ });
}

/** The tables of the list that the environment has. Two keep the order of Dataverse (User before Team), more go by label. */
function recordTables(tables: EntityModel[], names: readonly string[]): RecordTable[] {
  const found = names
    .flatMap(name => findByNameInAnyCase(tables, name) ?? [])
    .filter(table => table.primaryIdAttribute)
    .map((table): RecordTable => ({
      logicalName: table.logicalName,
      label: table.displayName || table.logicalName,
      entitySetName: table.entitySetName,
      idColumn: table.primaryIdAttribute!,
      nameColumn: table.primaryNameAttribute ?? ''
    }));

  return found.length > 2 ? found.sort((a, b) => a.label.localeCompare(b.label)) : found;
}

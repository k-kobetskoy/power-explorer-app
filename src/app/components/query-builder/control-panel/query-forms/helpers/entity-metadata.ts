import { Observable, Subject, concat, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, shareReplay, switchMap, take, tap } from 'rxjs/operators';
import { entityNamesOf } from '../../../core/entity-names';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNode } from '../../../models/query-node';
import type { QueryChecksService } from '../../../services/query-checks.service';

/** A list (or other metadata) that belongs to an entity, and how to load it. */
export interface MetadataSource<T> {
  /** `loading` is the spinner of this source: the load turns it on and off. */
  load: (entityName: string, loading?: Subject<boolean>) => Observable<T>;
  /** Emitted when there is no entity to load for, or the load fails. */
  empty: T;
  /** The spinner of the control that shows this list. One per list: a list loaded elsewhere does not turn it off. */
  loading$?: Subject<boolean>;
  /** Emits when a load that failed is worth another try: another environment, Reload, a sign-in. */
  retryOn$: Observable<unknown>;
  /** Tells whether the last load failed, so that an empty list can say why it is empty. */
  failed$?: Subject<boolean>;
}

/**
 * A list that failed to load is shown empty, with the spinner off, and is loaded again when something
 * changes (`retryOn$`). The error is logged and does not end the stream. `failed$` tells whether the last try failed.
 */
export function listOrEmpty$<T>(
  load: () => Observable<T>,
  source: Pick<MetadataSource<T>, 'empty' | 'loading$' | 'retryOn$'> & { failed$?: Subject<boolean> },
  what: string
): Observable<T> {
  const attempt = (): Observable<T> => load().pipe(
    tap(() => source.failed$?.next(false)),
    catchError(error => {
      console.error(`Error loading metadata ${what}:`, error);
      source.loading$?.next(false);
      source.failed$?.next(true);
      return concat(of(source.empty), source.retryOn$.pipe(take(1), switchMap(attempt)));
    })
  );
  return attempt();
}

/** Logical name of an entity or link-entity node. Follows the name being added, changed or removed. */
function entityName$(entityNode: QueryNode): Observable<string> {
  return entityNode.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === AttributeNames.entityName)),
    distinctUntilChanged(),
    switchMap(nameAttribute => nameAttribute ? nameAttribute.value$ : of('')),
    distinctUntilChanged()
  );
}

function loadByName$<T>(entityNode: QueryNode, source: MetadataSource<T>): Observable<T> {
  return entityName$(entityNode).pipe(
    switchMap(entityName => {
      if (!entityName) {
        source.loading$?.next(false);
        return of(source.empty);
      }

      // Caught per name: a failed load must not end the stream
      return listOrEmpty$(() => source.load(entityName, source.loading$), source, `of entity ${entityName}`);
    })
  );
}

/** Metadata of the entity a node names itself, whatever the validation state of the node. */
export function entityMetadata$<T>(entityNode: QueryNode, source: MetadataSource<T>): Observable<T> {
  return loadByName$(entityNode, source).pipe(shareReplay({ bufferSize: 1, refCount: true }));
}

/** Whether the entity name of a node is valid: only the name counts, an error on another attribute does not. */
export function entityNameIsValid$(checks: QueryChecksService, entityId: string | null | undefined): Observable<boolean> {
  if (!entityId) {
    return of(false);
  }

  return checks.entityName$(entityId).pipe(map(state => state.isValid), distinctUntilChanged());
}

/** Metadata of the entity a node names, loaded only while that name is valid; empty otherwise. */
export function validEntityMetadata$<T>(checks: QueryChecksService, entityId: string | null | undefined, source: MetadataSource<T>): Observable<T> {
  if (!entityId) {
    return of(source.empty);
  }

  // The name comes with its verdict: a name that is not valid yet is never looked up
  return checks.entityName$(entityId).pipe(
    map(state => state.isValid ? state.name : null),
    distinctUntilChanged(),
    switchMap(entityName => {
      if (!entityName) {
        source.loading$?.next(false);
        return of(source.empty);
      }
      return listOrEmpty$(() => source.load(entityName, source.loading$), source, `of entity ${entityName}`);
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );
}

/** Metadata of a parent entity: empty while the name of the parent entity is missing or invalid. */
export function parentEntityMetadata$<T>(checks: QueryChecksService, parentEntityId: string | null | undefined, source: MetadataSource<T>): Observable<T> {
  return validEntityMetadata$(checks, parentEntityId, source);
}

/**
 * The id of the entity a condition or an order reads its column from: the one `entityname` names, or the one the
 * node sits in. Null when `entityname` names no entity. An id, so that an edit of the query does not load anything again.
 */
function columnOwnerId$(tree$: Observable<ModelNode>, nodeId: string): Observable<string | null> {
  return tree$.pipe(
    map(tree => {
      const index = indexOf(tree);
      const node = index.byId.get(nodeId);
      // A node that is gone: its form is about to go too
      if (!node) return null;

      const entityName = attributeValue(node, AttributeNames.conditionEntity);
      const owner = entityName ? entityNamesOf(index).find(node, entityName) : index.ownerOf.get(nodeId);
      return owner?.id ?? null;
    }),
    distinctUntilChanged()
  );
}

/** Whether the entity a condition or an order reads its column from has a valid name. */
export function columnOwnerIsValid$(checks: QueryChecksService, tree$: Observable<ModelNode>, nodeId: string): Observable<boolean> {
  return columnOwnerId$(tree$, nodeId).pipe(
    switchMap(ownerId => entityNameIsValid$(checks, ownerId)),
    distinctUntilChanged()
  );
}

/** Metadata of the entity a condition or an order reads its column from. Empty while that entity is missing or invalid. */
export function columnOwnerMetadata$<T>(
  checks: QueryChecksService, tree$: Observable<ModelNode>, nodeId: string, source: MetadataSource<T>
): Observable<T> {
  return columnOwnerId$(tree$, nodeId).pipe(
    switchMap(ownerId => {
      if (!ownerId) {
        source.loading$?.next(false);
      }
      return validEntityMetadata$(checks, ownerId, source);
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );
}

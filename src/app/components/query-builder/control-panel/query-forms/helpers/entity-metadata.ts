import { Observable, Subject, concat, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, shareReplay, switchMap, take, tap } from 'rxjs/operators';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNode } from '../../../models/query-node';
import { findEntityNamedBy } from '../../../services/attribute-services/validators/attributes/column-owner';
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
export function entityNameIsValid$(checks: QueryChecksService, entityNode: QueryNode | null): Observable<boolean> {
  if (!entityNode) {
    return of(false);
  }

  return checks.entityName$(entityNode.id).pipe(map(state => state.isValid), distinctUntilChanged());
}

/** Metadata of the entity a node names, loaded only while that name is valid; empty otherwise. */
export function validEntityMetadata$<T>(checks: QueryChecksService, entityNode: QueryNode | null, source: MetadataSource<T>): Observable<T> {
  if (!entityNode) {
    return of(source.empty);
  }

  // The name comes with its verdict: a name that is not valid yet is never looked up
  return checks.entityName$(entityNode.id).pipe(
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
export function parentEntityMetadata$<T>(checks: QueryChecksService, parentEntityNode: QueryNode | null, source: MetadataSource<T>): Observable<T> {
  return validEntityMetadata$(checks, parentEntityNode, source);
}

/** The `entityname` of a condition or an order, '' while it has none. Follows the attribute being added, changed or removed. */
function columnOwnerEntityName$(node: QueryNode): Observable<string> {
  return node.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === AttributeNames.conditionEntity)),
    distinctUntilChanged(),
    switchMap(attribute => attribute ? attribute.value$ : of('')),
    distinctUntilChanged()
  );
}

/**
 * Whether the entity a condition or an order reads its column from has a valid name: the one `entityname` names,
 * or the parent entity when the node has none. False when `entityname` names no entity.
 */
export function columnOwnerIsValid$(checks: QueryChecksService, node: QueryNode): Observable<boolean> {
  return columnOwnerEntityName$(node).pipe(
    switchMap(entityName => {
      if (!entityName) {
        return entityNameIsValid$(checks, node.getParentEntity());
      }
      const owner = findEntityNamedBy(node, entityName);
      return owner ? entityNameIsValid$(checks, owner) : of(false);
    }),
    distinctUntilChanged()
  );
}

/**
 * Metadata of the entity a condition or an order reads its column from: the one `entityname` names, or the
 * parent entity when the node has none. Empty while that entity is missing or invalid.
 */
export function columnOwnerMetadata$<T>(checks: QueryChecksService, node: QueryNode, source: MetadataSource<T>): Observable<T> {
  return columnOwnerEntityName$(node).pipe(
    switchMap(entityName => {
      if (!entityName) {
        return parentEntityMetadata$(checks, node.getParentEntity(), source);
      }
      const owner = findEntityNamedBy(node, entityName);
      if (!owner) {
        source.loading$?.next(false);
        return of(source.empty);
      }
      return validEntityMetadata$(checks, owner, source);
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );
}

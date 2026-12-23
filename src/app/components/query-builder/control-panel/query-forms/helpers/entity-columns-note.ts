import { Observable, combineLatest, defer, of, timer } from 'rxjs';
import { debounce, distinctUntilChanged, map, startWith, switchMap } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { entityNamesOf } from '../../../core/entity-names';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import type { QueryStore } from '../../../store/query-store';
import type { EntityNameState } from '../../../services/query-checks.service';
import { listOrEmpty$ } from './entity-metadata';

/** The column names the nodes of one entity use, one name per node. `to` of a link comes from the list of join columns. */
export interface ColumnUsage {
  columns: string[];
  joinColumns: string[];
}

/** The columns of an entity, as far as they are known. Null: unknown (not loaded, no environment, load failed). */
export interface ColumnLists {
  columns: AttributeModel[] | null;
  joinColumns: AttributeModel[] | null;
}

export interface EntityColumnsNote {
  count: number;
  entityName: string;
}

/** Where the column lists come from, and when a load that failed is tried again. */
export interface ColumnListSource {
  loadColumns: (entityName: string) => Observable<AttributeModel[]>;
  loadJoinColumns: (entityName: string) => Observable<AttributeModel[]>;
  retryOn$: Observable<unknown>;
}

export function columnListSourceOf(attributeService: AttributeEntityService): ColumnListSource {
  return {
    loadColumns: entityName => attributeService.getAttributes(entityName),
    // A column that a join does not support is still a column of the entity: the note does not count it as missing
    loadJoinColumns: entityName => attributeService.getJoinColumns(entityName).pipe(map(columns => [...columns.usable, ...columns.unsupported])),
    retryOn$: attributeService.changes$
  };
}

/** Waits for a burst of edits to end before the number changes. */
const SETTLE_MS = 150;

/**
 * The columns the nodes of an entity use: attribute, order and condition by the entity their column belongs to
 * (an `entityname` moves a column to another entity), and `to` of the links right under it.
 * The owner is compared as a node, not by name: two links may point to the same table.
 */
export function columnUsageOf(tree: ModelNode, entityId: string): ColumnUsage {
  const usage: ColumnUsage = { columns: [], joinColumns: [] };
  const index = indexOf(tree);
  const names = entityNamesOf(index);
  const isUnder = (node: ModelNode) => index.ownerOf.get(node.id)?.id === entityId;

  for (const node of index.active) {
    switch (node.tag) {
      case 'attribute':
        addColumn(usage.columns, node, AttributeNames.attributeName, isUnder(node));
        break;
      case 'order':
      case 'condition': {
        const entityName = attributeValue(node, AttributeNames.conditionEntity);
        addColumn(usage.columns, node, AttributeNames.conditionAttribute,
          entityName ? names.find(node, entityName)?.id === entityId : isUnder(node));
        break;
      }
      case 'link-entity':
        addColumn(usage.joinColumns, node, AttributeNames.linkToAttribute, isUnder(node));
        break;
    }
  }
  return usage;
}

function addColumn(names: string[], node: ModelNode, attributeName: string, belongsToEntity: boolean): void {
  const column = attributeValue(node, attributeName);
  if (belongsToEntity && column?.trim()) {
    names.push(column);
  }
}

/**
 * How many nodes use a column that the entity does not have. A list that is unknown says nothing about its nodes,
 * so they are not counted. The names are compared exactly, as Dataverse does.
 */
export function countMissingColumns(usage: ColumnUsage, lists: ColumnLists): number {
  const missing = (names: string[], known: AttributeModel[] | null) =>
    known ? names.filter(name => !known.some(column => column.logicalName === name)).length : 0;
  return missing(usage.columns, lists.columns) + missing(usage.joinColumns, lists.joinColumns);
}

/** The same, from the tree and the lists. */
export function countNodesWithMissingColumns(tree: ModelNode, entityId: string, lists: ColumnLists): number {
  return countMissingColumns(columnUsageOf(tree, entityId), lists);
}

export function entityColumnsNoteText({ count, entityName }: EntityColumnsNote): string {
  return count === 1
    ? `1 node uses a column that ${entityName} does not have. It is marked as an error in the tree.`
    : `${count} nodes use columns that ${entityName} does not have. They are marked as errors in the tree.`;
}

/**
 * What the form of an entity or a link-entity says about the nodes under it: how many use a column the entity does not
 * have. Null while there is nothing to say. Counted from the column lists, not from the verdicts of the nodes: those
 * keep the result of the previous entity until the new list arrives.
 *
 * - A new name clears the note at once. It comes back once, with the final number, when the lists are there.
 * - A list that is empty counts as unknown: no environment, or a load that failed (it is tried again, see retryOn$).
 * - Edits of the tree are collected for a moment, so the number does not run while the user types.
 */
export function entityColumnsNote$(
  entityId: string, store: QueryStore, name$: Observable<EntityNameState>, source: ColumnListSource
): Observable<EntityColumnsNote | null> {
  return name$.pipe(
    map(state => state.isValid && state.name ? state.name : null),
    distinctUntilChanged(),
    switchMap(entityName => entityName === null ? of(null) : noteOf$(entityId, entityName, store, source).pipe(startWith(null))),
    distinctUntilChanged((a, b) => a?.count === b?.count && a?.entityName === b?.entityName)
  );
}

function noteOf$(entityId: string, entityName: string, store: QueryStore, source: ColumnListSource): Observable<EntityColumnsNote | null> {
  const list$ = (load: ColumnListSource['loadColumns']) =>
    listOrEmpty$(() => load(entityName), { empty: [] as AttributeModel[], retryOn$: source.retryOn$ }, `of entity ${entityName}`)
      .pipe(map(list => list.length ? list : null));

  return defer(() => {
    // Reads a change that is still waiting, so that the first number is the number of the tree as it is
    void store.state;
    let first = true;
    return store.tree$.pipe(
      map(tree => columnUsageOf(tree, entityId)),
      distinctUntilChanged((a, b) => sameNames(a.columns, b.columns) && sameNames(a.joinColumns, b.joinColumns)),
      // The first number is not held back: a form that opens shows it at once. Neither is the end of the last column
      debounce(usage => {
        const immediate = first || (!usage.columns.length && !usage.joinColumns.length);
        first = false;
        return immediate ? of(0) : timer(SETTLE_MS);
      }),
      switchMap(usage => combineLatest([
        usage.columns.length ? list$(source.loadColumns) : of(null),
        usage.joinColumns.length ? list$(source.loadJoinColumns) : of(null)
      ]).pipe(
        map(([columns, joinColumns]) => countMissingColumns(usage, { columns, joinColumns })),
        map(count => count > 0 ? { count, entityName } : null)
      ))
    );
  });
}

function sameNames(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

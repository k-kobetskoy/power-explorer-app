import { Observable, combineLatest, concat, of } from 'rxjs';
import { catchError, distinctUntilChanged, filter, map, startWith, switchMap, take } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { columnReferencesOf } from '../../../core/column-references';
import { entityNamesOf } from '../../../core/entity-names';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { TreeIndex, indexOf } from '../../../core/tree-index';
import { sameColumnType } from '../../../models/constants/column-comparison';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { SUGGESTION_LIMIT, filterByName, matches, sortByLogicalName } from './suggestions';
import { validEntityMetadata$ } from './entity-metadata';
import type { QueryChecksService } from '../../../services/query-checks.service';

/** The columns of one table, while they load, once they are there, or when the load failed. */
export type ColumnsState = { status: 'loading' } | { status: 'ready'; columns: AttributeModel[] } | { status: 'failed' } | { status: 'none' };

/** A failed load is tried again when `retryOn$` emits. */
export function columnsState$(
  load: (entityName: string) => Observable<AttributeModel[]>, entityName: string, retryOn$: Observable<unknown>
): Observable<ColumnsState> {
  const attempt = (): Observable<ColumnsState> => load(entityName).pipe(
    map((columns): ColumnsState => ({ status: 'ready', columns })),
    startWith<ColumnsState>({ status: 'loading' }),
    catchError(() => concat(of<ColumnsState>({ status: 'failed' }), retryOn$.pipe(take(1), switchMap(attempt))))
  );
  return attempt();
}

/** The columns of one table that a column can be compared with. */
export interface ColumnGroup {
  /** The alias, or empty for the table of the condition. */
  alias: string;
  table: string;
  /** What the logical names of this group start with in `valueof`: `pc.`, or nothing. */
  prefix: string;
  /** What a heading says: `account`, `pc · contact`. */
  heading: string;
  state: ColumnsState;
  /** The columns of the right type. Without the column of the condition itself. */
  columns: AttributeModel[];
}

export interface ColumnChoices {
  groups: ColumnGroup[];
  /** The tables of link-entities that have no alias. */
  withoutAlias: string[];
}

/** What a group of a link-entity or the owner loads. `none`: its table is missing or not valid yet. */
function groupState$(
  checks: QueryChecksService, entityId: string | null, load: (entityName: string) => Observable<AttributeModel[]>, retryOn$: Observable<unknown>
): Observable<ColumnsState> {
  return validEntityMetadata$<ColumnsState>(checks, entityId, {
    load: entityName => columnsState$(load, entityName, retryOn$),
    empty: { status: 'none' },
    retryOn$
  });
}

/** The same type, and not the column of the condition. */
function suitableColumns(columns: AttributeModel[], type: string, own: string | null): AttributeModel[] {
  return sortByLogicalName(columns.filter(column => sameColumnType(type, column.attributeType) && column.logicalName !== own));
}

/** A table whose columns `valueof` can name, and how. */
interface Target {
  /** Null when `entityname` of the condition names no entity. */
  entityId: string | null;
  table: string;
  alias: string;
  /** What the logical names start with in `valueof`. */
  prefix: string;
  heading: string;
}

const tableOf = (entity: ModelNode): string => attributeValue(entity, AttributeNames.entityName) ?? '';
const aliasOf = (link: ModelNode): string => attributeValue(link, AttributeNames.linkAlias) ?? '';

/** The table of the condition first, then the main entity (when the condition reads another table), then the links that have an alias. */
function targetsOf(index: TreeIndex, condition: ModelNode): { targets: Target[]; withoutAlias: string[] } {
  const names = entityNamesOf(index);
  const entityName = attributeValue(condition, AttributeNames.conditionEntity);
  const owner = (entityName ? names.find(condition, entityName) : index.ownerOf.get(condition.id)) ?? null;
  const main = index.main;
  const ownerAlias = owner && owner !== main ? aliasOf(owner) : '';
  const ownerTable = owner ? tableOf(owner) : '';
  const targets: Target[] = [{
    entityId: owner?.id ?? null, table: ownerTable, alias: ownerAlias, prefix: '', heading: ownerAlias ? `${ownerAlias} · ${ownerTable}` : ownerTable
  }];

  if (main && owner !== main) {
    const table = tableOf(main);
    targets.push({ entityId: main.id, table, alias: '', prefix: `${table}.`, heading: `${table} (main entity)` });
  }

  const reach = columnReferencesOf(index, names)(condition);
  const links = reach.links.filter(link => link !== owner);
  // Of the links with one alias only the one that `valueof` reads is offered
  for (const link of links.filter(candidate => aliasOf(candidate) && reach.linkByAlias(aliasOf(candidate)) === candidate)) {
    const alias = aliasOf(link);
    targets.push({ entityId: link.id, table: tableOf(link), alias, prefix: `${alias}.`, heading: `${alias} · ${tableOf(link)}` });
  }
  return { targets, withoutAlias: links.filter(link => !aliasOf(link) && tableOf(link)).map(tableOf) };
}

/**
 * The columns `valueof` of a condition can name: those of its own table, then of the main entity and of every link-entity
 * that has an alias, as far as Dataverse lets the condition see them. Only columns of the type of the column of the
 * condition.
 */
export function columnChoices$(
  checks: QueryChecksService, tree$: Observable<ModelNode>, nodeId: string, column: string, type: string,
  load: (entityName: string) => Observable<AttributeModel[]>, retryOn$: Observable<unknown>
): Observable<ColumnChoices> {
  return tree$.pipe(
    map(tree => indexOf(tree)),
    filter(index => index.byId.has(nodeId)),
    map(index => targetsOf(index, index.byId.get(nodeId)!)),
    // The same names mean the same groups: a change that does not touch them does not load anything again
    distinctUntilChanged((a, b) => a.targets.length === b.targets.length
      && a.targets.every((target, index) => target.entityId === b.targets[index].entityId && target.heading === b.targets[index].heading)
      && a.withoutAlias.join() === b.withoutAlias.join()),
    switchMap(({ targets, withoutAlias }) => {
      const groups$ = targets.map((target, index) => groupState$(checks, target.entityId, load, retryOn$).pipe(map((state): ColumnGroup => ({
        alias: target.alias, table: target.table, prefix: target.prefix, heading: target.heading, state,
        columns: state.status === 'ready' ? suitableColumns(state.columns, type, index === 0 ? column : null) : []
      }))));
      return combineLatest(groups$).pipe(map(groups => ({ groups, withoutAlias })));
    })
  );
}

/** What the typed text asks of the columns of one group: the text to match, empty for all, null for none. */
function textFor(group: ColumnGroup, search: { text: string; typing: boolean }): string | null {
  const text = (search.text ?? '').trim().toLowerCase();
  if (!search.typing || !text) {
    return '';
  }

  // `pc.` and `pc.full` name the group: the text after the dot filters its columns
  const prefix = group.prefix.toLowerCase();
  if (prefix && text.startsWith(prefix)) {
    return text.slice(prefix.length);
  }
  return text.includes('.') ? null : text;
}

/** What a group shows for the text in the field: its columns that match, best match first; all of them while the user is not typing. */
export function visibleColumns(group: ColumnGroup, search: { text: string; typing: boolean }): AttributeModel[] {
  const text = textFor(group, search);
  if (text === null) return [];
  return text ? filterByName(group.columns, text) : group.columns.slice(0, SUGGESTION_LIMIT);
}

/**
 * A group without the columns the filter of the lists hides, and how many of them match the typed text.
 * `current` is the value of the field (lower case): its column stays.
 */
export function filteredGroup(
  group: ColumnGroup, hidden: ReadonlySet<string>, current: string, search: { text: string; typing: boolean }
): { group: ColumnGroup; hidden: number } {
  if (!hidden.size) return { group, hidden: 0 };

  const isHidden = (column: AttributeModel) =>
    hidden.has(column.logicalName.toLowerCase()) && (group.prefix + column.logicalName).toLowerCase() !== current;
  const text = textFor(group, search);
  return {
    group: { ...group, columns: group.columns.filter(column => !isHidden(column)) },
    hidden: text === null ? 0 : group.columns.filter(column => isHidden(column) && matches(column, text)).length
  };
}


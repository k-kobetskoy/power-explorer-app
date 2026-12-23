import { Observable, combineLatest, concat, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, startWith, switchMap, take } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { QueryNode } from '../../../models/query-node';
import { sameColumnType } from '../../../models/constants/column-comparison';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { findOwner } from '../../../services/attribute-services/validators/attributes/column-owner-state';
import { aliasOfLink, comparableLinks, linksWithoutAlias, mainEntityNode, tableOfLink } from '../../../services/attribute-services/validators/attributes/column-reference';
import { SUGGESTION_LIMIT, filterByName, sortByLogicalName } from './suggestions';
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
  checks: QueryChecksService, entityNode: QueryNode | null, load: (entityName: string) => Observable<AttributeModel[]>, retryOn$: Observable<unknown>
): Observable<ColumnsState> {
  if (!entityNode) {
    return of({ status: 'none' });
  }
  return validEntityMetadata$<ColumnsState>(checks, entityNode, {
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
  entity: QueryNode | null;
  table: string;
  alias: string;
  /** What the logical names start with in `valueof`. */
  prefix: string;
  heading: string;
}

const tableOf = (entity: QueryNode): string => entity.findAttribute(AttributeNames.entityName)?.value$.value ?? '';

/** The table of the condition first, then the main entity (when the condition reads another table), then the links that have an alias. */
function targetsOf(node: QueryNode): { targets: Target[]; withoutAlias: string[] } {
  const owner = findOwner(node).entity;
  const main = mainEntityNode(node);
  const ownerAlias = owner && owner !== main ? aliasOfLink(owner) : '';
  const ownerTable = owner ? tableOf(owner) : '';
  const targets: Target[] = [{
    entity: owner, table: ownerTable, alias: ownerAlias, prefix: '', heading: ownerAlias ? `${ownerAlias} · ${ownerTable}` : ownerTable
  }];

  if (main && owner !== main) {
    const table = tableOf(main);
    targets.push({ entity: main, table, alias: '', prefix: `${table}.`, heading: `${table} (main entity)` });
  }
  for (const link of comparableLinks(node).filter(candidate => candidate !== owner)) {
    targets.push({
      entity: link, table: tableOfLink(link), alias: aliasOfLink(link), prefix: `${aliasOfLink(link)}.`, heading: `${aliasOfLink(link)} · ${tableOfLink(link)}`
    });
  }
  return { targets, withoutAlias: linksWithoutAlias(node).filter(link => link !== owner).map(tableOfLink) };
}

/**
 * The columns `valueof` of a condition can name: those of its own table, then of the main entity and of every link-entity
 * that has an alias, as far as Dataverse lets the condition see them. Only columns of the type of the column of the
 * condition. Rebuilt when `rebuild$` emits (the tree changed).
 */
export function columnChoices$(
  checks: QueryChecksService, node: QueryNode, column: string, type: string,
  load: (entityName: string) => Observable<AttributeModel[]>, retryOn$: Observable<unknown>, rebuild$: Observable<unknown>
): Observable<ColumnChoices> {
  return rebuild$.pipe(
    startWith(null),
    map(() => targetsOf(node)),
    // The same names mean the same groups: a change that does not touch them does not load anything again
    distinctUntilChanged((a, b) => a.targets.length === b.targets.length
      && a.targets.every((target, index) => target.entity === b.targets[index].entity && target.heading === b.targets[index].heading)
      && a.withoutAlias.join() === b.withoutAlias.join()),
    switchMap(({ targets, withoutAlias }) => {
      const groups$ = targets.map((target, index) => groupState$(checks, target.entity, load, retryOn$).pipe(map((state): ColumnGroup => ({
        alias: target.alias, table: target.table, prefix: target.prefix, heading: target.heading, state,
        columns: state.status === 'ready' ? suitableColumns(state.columns, type, index === 0 ? column : null) : []
      }))));
      return combineLatest(groups$).pipe(map(groups => ({ groups, withoutAlias })));
    })
  );
}

/** What a group shows for the text in the field: its columns that match, best match first; all of them while the user is not typing. */
export function visibleColumns(group: ColumnGroup, search: { text: string; typing: boolean }): AttributeModel[] {
  const text = (search.text ?? '').trim().toLowerCase();
  if (!search.typing || !text) {
    return group.columns.slice(0, SUGGESTION_LIMIT);
  }

  // `pc.` and `pc.full` name the group: the text after the dot filters its columns
  const prefix = group.prefix.toLowerCase();
  if (prefix && text.startsWith(prefix)) {
    return filterByName(group.columns, text.slice(prefix.length));
  }
  if (text.includes('.')) {
    return [];
  }
  return filterByName(group.columns, text);
}


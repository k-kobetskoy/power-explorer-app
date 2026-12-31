/**
 * The filter of the table and column lists. It narrows what a list offers and nothing else: the query, its checks
 * and a name typed by hand are not touched by it.
 */

export type PropertyType = 'any' | 'custom' | 'standard';
export type YesNo = 'any' | 'yes' | 'no';

export interface PropertyFilter {
  type: PropertyType;
  managed: YesNo;
  advancedFind: YesNo;
}

export type FilterSourceKind = 'solution' | 'publisher';

/** The name is kept with the id: it is shown while the list loads and after the solution is gone. */
export interface FilterSource {
  kind: FilterSourceKind;
  id: string;
  name: string;
}

export interface ListFilterChoice {
  source: FilterSource | null;
  tables: PropertyFilter;
  columns: PropertyFilter;
}

export interface ListFilter extends ListFilterChoice {
  on: boolean;
}

export const ANY_PROPERTIES: PropertyFilter = { type: 'any', managed: 'any', advancedFind: 'any' };

export const EMPTY_CHOICE: ListFilterChoice = { source: null, tables: ANY_PROPERTIES, columns: ANY_PROPERTIES };

/** Which lists a filter is about: the tables (also relationships) or the columns of a table. */
export type ListKind = 'tables' | 'columns';

export function hasProperties({ type, managed, advancedFind }: PropertyFilter): boolean {
  return type !== 'any' || managed !== 'any' || advancedFind !== 'any';
}

/** Whether the choice can hide anything in the lists of this kind. */
export function touches(choice: ListFilterChoice, kind: ListKind): boolean {
  return !!choice.source || hasProperties(choice[kind]);
}

export function isEmptyChoice(choice: ListFilterChoice): boolean {
  return !touches(choice, 'tables') && !touches(choice, 'columns');
}

export function sameChoice(first: ListFilterChoice, second: ListFilterChoice): boolean {
  const properties = (filter: PropertyFilter) => `${filter.type}|${filter.managed}|${filter.advancedFind}`;
  return first.source?.kind === second.source?.kind && first.source?.id === second.source?.id
    && properties(first.tables) === properties(second.tables) && properties(first.columns) === properties(second.columns);
}

function propertyWords({ type, managed, advancedFind }: PropertyFilter): string[] {
  return [
    type === 'any' ? '' : type,
    managed === 'any' ? '' : managed === 'yes' ? 'managed' : 'unmanaged',
    advancedFind === 'any' ? '' : advancedFind === 'yes' ? 'advanced find' : 'not in advanced find'
  ].filter(Boolean);
}

/** `Contoso Core, custom`, `Custom, unmanaged`; empty when the choice does not touch the lists of this kind. */
export function filterName(choice: ListFilterChoice, kind: ListKind): string {
  const words = propertyWords(choice[kind]);
  if (choice.source) return [choice.source.name, ...words].join(', ');
  const text = words.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The one name of the filter, for the places that are not about one list. */
export function shortFilterName(choice: ListFilterChoice): string {
  return choice.source?.name ?? (filterName(choice, 'tables') || filterName(choice, 'columns'));
}

export interface TableProperties {
  logicalName: string;
  metadataId: string;
  custom: boolean;
  managed: boolean;
  advancedFind: boolean;
}

export interface ColumnProperties {
  logicalName: string;
  metadataId: string;
  custom: boolean;
  managed: boolean;
  advancedFind: boolean;
  /** The primary key and the name column are always offered. */
  alwaysShown: boolean;
}

/** What a solution, or all visible solutions of a publisher, holds. The ids are MetadataIds. */
export interface SolutionContent {
  /** The tables of the content; true when one of its solutions holds the table with all its columns. */
  tables: ReadonlyMap<string, boolean>;
  columns: ReadonlySet<string>;
}

export interface ComponentRow {
  objectid: string;
  componenttype: number;
  rootcomponentbehavior?: number | null;
}

const TABLE_COMPONENT = 1;
const COLUMN_COMPONENT = 2;
const INCLUDE_SUBCOMPONENTS = 0;

export function toSolutionContent(rows: readonly ComponentRow[]): SolutionContent {
  const tables = new Map<string, boolean>();
  const columns = new Set<string>();
  for (const row of rows) {
    const id = row.objectid.toLowerCase();
    if (row.componenttype === TABLE_COMPONENT) {
      tables.set(id, !!tables.get(id) || row.rootcomponentbehavior === INCLUDE_SUBCOMPONENTS);
    } else if (row.componenttype === COLUMN_COMPONENT) {
      columns.add(id);
    }
  }
  return { tables, columns };
}

/** Whether only the columns that the content lists are offered for the table. */
export function hasListedColumnsOnly(content: SolutionContent | null, tableId: string): boolean {
  return content?.tables.get(tableId.toLowerCase()) === false;
}

function matches(properties: Pick<TableProperties, 'custom' | 'managed' | 'advancedFind'>, filter: PropertyFilter): boolean {
  const yes = (wanted: YesNo, value: boolean) => wanted === 'any' || (wanted === 'yes') === value;
  return (filter.type === 'any' || (filter.type === 'custom') === properties.custom)
    && yes(filter.managed, properties.managed)
    && yes(filter.advancedFind, properties.advancedFind);
}

/** The logical names (lower case) of the tables the filter hides. `content` is null without a source. */
export function hiddenTables(tables: readonly TableProperties[], filter: PropertyFilter, content: SolutionContent | null): Set<string> {
  return new Set(tables
    .filter(table => !matches(table, filter) || (!!content && !content.tables.has(table.metadataId.toLowerCase())))
    .map(table => table.logicalName.toLowerCase()));
}

/**
 * The logical names (lower case) of the columns of one table the filter hides. A table that is not in the content, or is
 * there with all its columns, keeps all of them.
 */
export function hiddenColumns(
  columns: readonly ColumnProperties[], filter: PropertyFilter, content: SolutionContent | null, listedOnly: boolean
): Set<string> {
  return new Set(columns
    .filter(column => !column.alwaysShown
      && (!matches(column, filter) || (listedOnly && !content!.columns.has(column.metadataId.toLowerCase()))))
    .map(column => column.logicalName.toLowerCase()));
}

/**
 * What a list has to know of the filter:
 * `unavailable` no environment, `none` nothing chosen for this kind of list, `off` chosen and turned off,
 * `loading` / `failed` / `missing` / `sign-in` turned on but not applied, `on` applied.
 */
export type ListFilterStatus = 'unavailable' | 'none' | 'off' | 'on' | 'loading' | 'failed' | 'missing' | 'sign-in';

export interface ListFilterState {
  readonly status: ListFilterStatus;
  /** What the lists of this kind are filtered by; empty when nothing is chosen for them. */
  readonly name: string;
  /** The solution or publisher alone, or `name` when only properties are chosen. */
  readonly shortName: string;
  /** Logical names (lower case) the list leaves out. Empty unless `on`: the lists are full until then. */
  readonly hidden: ReadonlySet<string>;
}

export const NO_LIST_FILTER: ListFilterState = { status: 'unavailable', name: '', shortName: '', hidden: new Set<string>() };

/** The filter as one list shows it. */
export interface ListFilterView {
  readonly status: ListFilterStatus;
  readonly name: string;
  readonly shortName: string;
  /** How many matches of the typed text the list leaves out. */
  readonly hidden: number;
  /** The typed text, empty while the user has not typed. */
  readonly search: string;
  /** The list has no options. */
  readonly empty: boolean;
}

export type ListNoun = 'entity' | 'column' | 'relationship';

const PLURALS: Record<ListNoun, string> = { entity: 'entities', column: 'columns', relationship: 'relationships' };

/** What a list says when it has no option only because of the filter; empty when the filter is not the reason. */
export function filteredEmptyText(view: ListFilterView | null | undefined, noun: ListNoun): string {
  if (!view?.empty || !view.hidden) return '';

  const { hidden, name, search } = view;
  if (!search) {
    return `${name} hides all ${hidden.toLocaleString('en-US')} ${hidden === 1 ? noun : PLURALS[noun]}.`;
  }
  const hides = hidden === 1 ? '1 that does' : `${hidden.toLocaleString('en-US')} that do`;
  return `No ${noun} matches "${search}" in ${name}. The filter hides ${hides}.`;
}

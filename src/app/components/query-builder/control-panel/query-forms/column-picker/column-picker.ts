/** What the column picker shows and what its ticks change. Columns are told apart by their name in any case. */
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { ColumnChanges } from '../../../core/structure-commands';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { isFetchXmlTrue, valueUnlessFalse } from '../../../models/fetch-xml-boolean';
import { matchRank } from '../helpers/suggestions';
import type { EntityNameState } from '../../../services/query-checks.service';

/** What the attribute nodes of one column hold. */
export interface QueryColumn {
  /** As the query writes it. */
  readonly name: string;
  readonly nodes: number;
  /** Every node of the column is turned off. */
  readonly off: boolean;
  readonly aliases: readonly string[];
  readonly aggregates: readonly string[];
  readonly grouped: boolean;
  readonly commented: boolean;
}

export interface PickerRow {
  readonly key: string;
  readonly name: string;
  readonly displayName: string;
  readonly type: string;
  readonly required: boolean;
  /** False for a column of the query that the list of the table does not have. It cannot be unticked. */
  readonly known: boolean;
  readonly inQuery?: QueryColumn;
}

/** Each filter is off while it is undefined. */
export interface RowFilters {
  readonly search?: string;
  readonly requiredOnly?: boolean;
  readonly onForms?: ReadonlySet<string>;
  readonly inViews?: ReadonlySet<string>;
  /** The keys that "Selected" shows. */
  readonly only?: ReadonlySet<string>;
  /** The keys the filter of the lists leaves out. A column of the query passes anyway. */
  readonly filteredOut?: ReadonlySet<string>;
}

export interface Mark {
  readonly text: string;
  readonly removed?: boolean;
}

export interface Marks {
  readonly shown: readonly Mark[];
  /** How many marks do not fit. */
  readonly more: number;
  /** Every mark, for the tooltip. */
  readonly all: string;
}

export interface LostSettings {
  readonly key: string;
  readonly name: string;
  /** What Apply removes with the column, such as `2 nodes: alias total; comment`. */
  readonly text: string;
}

export type HeaderState = 'none' | 'some' | 'all';

const MAX_MARKS = 3;

export const columnKey = (name: string | undefined): string => (name ?? '').trim().toLowerCase();

/**
 * Why the columns of a node cannot be picked now, or null when they can. `checking`: its entity name has no verdict yet.
 * A name that could not be checked is let through: the picker shows its own load error.
 */
export function columnsBlockedBy(connected: boolean, entity: EntityNameState | undefined): 'no-environment' | 'no-entity' | 'checking' | null {
  if (!connected) return 'no-environment';
  if (!entity) return 'checking';
  return entity.name && (entity.isValid || entity.couldNotCheck) ? null : 'no-entity';
}

/** The columns of the attribute nodes of an entity. A node without a name is no column yet. */
export function columnsInQuery(entity: ModelNode | undefined): Map<string, QueryColumn> {
  const nodes = new Map<string, ModelNode[]>();

  for (const child of entity?.children ?? []) {
    const key = child.tag === 'attribute' ? columnKey(attributeValue(child, AttributeNames.attributeName)) : '';
    if (!key) continue;
    const same = nodes.get(key);
    if (same) same.push(child);
    else nodes.set(key, [child]);
  }

  return new Map([...nodes].map(([key, same]) => [key, queryColumnOf(same)]));
}

function queryColumnOf(nodes: readonly ModelNode[]): QueryColumn {
  const valuesOf = (name: string): string[] =>
    [...new Set(nodes.map(node => (attributeValue(node, name) ?? '').trim()).filter(Boolean))];

  return {
    name: (attributeValue(nodes[0], AttributeNames.attributeName) ?? '').trim(),
    nodes: nodes.length,
    off: nodes.every(node => node.disabled),
    aliases: valuesOf(AttributeNames.attributeAlias),
    aggregates: valuesOf(AttributeNames.attributeAggregate).filter(value => !!valueUnlessFalse(value)),
    grouped: nodes.some(node => isFetchXmlTrue(attributeValue(node, AttributeNames.attributeGroupBy) ?? '')
      || !!attributeValue(node, AttributeNames.attributeDateGrouping)),
    commented: nodes.some(node => !!node.comments)
  };
}

/** The columns the table does not list come first, then the listed ones by logical name. */
export function pickerRows(columns: readonly AttributeModel[], query: ReadonlyMap<string, QueryColumn>): PickerRow[] {
  const listed = columns.map((column): PickerRow => {
    const key = columnKey(column.logicalName);
    return {
      key, name: column.logicalName, displayName: column.displayName, type: column.attributeType,
      required: !!column.required, known: true, inQuery: query.get(key)
    };
  });
  const keys = new Set(listed.map(row => row.key));
  const unlisted = [...query].filter(([key]) => !keys.has(key)).map(([key, column]): PickerRow =>
    ({ key, name: column.name, displayName: '', type: '', required: false, known: false, inQuery: column }));

  return [...unlisted.sort(byKey), ...listed.sort(byKey)];
}

const byKey = (a: PickerRow, b: PickerRow): number => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

/** The rows that pass every filter. With a search text the best matches of each group come first. */
export function visibleRows(rows: readonly PickerRow[], { search, requiredOnly, onForms, inViews, only, filteredOut }: RowFilters): PickerRow[] {
  const passing = rows.filter(row =>
    (!only || only.has(row.key))
    && (!filteredOut || !!row.inQuery || !filteredOut.has(row.key))
    && (!requiredOnly || row.required)
    // Forms and views know nothing of a column that the table does not list
    && (!onForms || (row.known && onForms.has(row.key)))
    && (!inViews || (row.known && inViews.has(row.key))));

  const text = (search ?? '').trim().toLowerCase();
  if (!text) return passing;

  const ranked = passing.map(row => ({ row, rank: rankOf(row, text) })).filter(entry => entry.rank !== undefined);
  return ranked.sort((a, b) => Number(a.row.known) - Number(b.row.known) || a.rank! - b.rank!).map(entry => entry.row);
}

function rankOf(row: PickerRow, text: string): number | undefined {
  return matchRank(row.name, text) ?? (row.displayName.toLowerCase().includes(text) ? 3 : undefined);
}

/** A column that the table does not list stays ticked whatever `ticked` says. */
export function isTicked(row: PickerRow, ticked: ReadonlySet<string>): boolean {
  return !row.known || ticked.has(row.key);
}

export function toggled(ticked: ReadonlySet<string>, row: PickerRow): Set<string> {
  const next = new Set(ticked);
  if (row.known && !next.delete(row.key)) next.add(row.key);
  return next;
}

/** The header checkbox: it is about the listed columns that are visible. */
export function headerState(visible: readonly PickerRow[], ticked: ReadonlySet<string>): HeaderState {
  const listed = visible.filter(row => row.known);
  const count = listed.filter(row => ticked.has(row.key)).length;
  return count === 0 ? 'none' : count === listed.length ? 'all' : 'some';
}

/** Ticks every visible column, or unticks them all when they are all ticked. */
export function toggledVisible(visible: readonly PickerRow[], ticked: ReadonlySet<string>): Set<string> {
  const next = new Set(ticked);
  const all = headerState(visible, ticked) === 'all';
  for (const row of visible) {
    if (!row.known) continue;
    if (all) next.delete(row.key);
    else next.add(row.key);
  }
  return next;
}

/** New columns are added in the order of the rows, which is by name whatever the search shows. */
export function changesOf(rows: readonly PickerRow[], ticked: ReadonlySet<string>): ColumnChanges {
  return {
    add: rows.filter(row => !row.inQuery && isTicked(row, ticked)).map(row => row.name),
    remove: rows.filter(row => row.inQuery && !isTicked(row, ticked)).map(row => row.name)
  };
}

/** "new" or "removed" is always shown, after as many of the other marks as fit. */
export function marksOf(row: PickerRow, ticked: ReadonlySet<string>): Marks {
  const column = row.inQuery;
  const change: Mark[] = [];
  const marks: Mark[] = [];

  if (!column) {
    if (ticked.has(row.key)) change.push({ text: 'new' });
  } else {
    if (!isTicked(row, ticked)) change.push({ text: 'removed', removed: true });
    if (column.off) marks.push({ text: 'off' });
    if (column.aliases.length) marks.push({ text: 'alias' });
    if (column.nodes > 1) marks.push({ text: `${column.nodes}×` });
    if (column.grouped) marks.push({ text: 'Group by' });
    marks.push(...column.aggregates.map(text => ({ text })));
    if (column.commented) marks.push({ text: 'comment' });
  }

  const shown = [...marks.slice(0, MAX_MARKS - change.length), ...change];
  const all = [...marks, ...change];
  return { shown, more: all.length - shown.length, all: all.map(mark => mark.text).join(', ') };
}

/** The unticked columns whose nodes carry something that Apply cannot put back. */
export function lostSettingsOf(rows: readonly PickerRow[], ticked: ReadonlySet<string>): LostSettings[] {
  return rows.flatMap(row => {
    const column = row.inQuery;
    if (!column || isTicked(row, ticked)) return [];

    const lost = [
      column.aliases.length ? `alias ${column.aliases.join(', ')}` : '',
      column.aggregates.join(', '),
      column.grouped ? 'Group by' : '',
      column.commented ? 'comment' : ''
    ].filter(Boolean);
    if (!lost.length) return [];

    const prefix = column.nodes > 1 ? `${column.nodes} nodes: ` : '';
    return [{ key: row.key, name: row.name, text: prefix + lost.join('; ') }];
  });
}

export function changesSummary({ add, remove }: ColumnChanges): string {
  const parts = [add.length ? `${add.length} to add` : '', remove.length ? `${remove.length} to remove` : ''].filter(Boolean);
  return parts.join(', ') || 'No changes';
}

/** What a screen reader hears after Apply. */
export function appliedAnnouncement({ add, remove }: ColumnChanges): string {
  const columns = (count: number) => count === 1 ? '1 column' : `${count} columns`;
  if (!add.length) return `${columns(remove.length)} removed`;
  return remove.length ? `${columns(add.length)} added, ${remove.length} removed` : `${columns(add.length)} added`;
}

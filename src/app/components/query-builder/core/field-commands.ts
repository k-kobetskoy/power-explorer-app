/** Commands that write the fields of one node: any node, an attribute, an order and a filter. */
import { AttributeNames } from '../models/constants/attribute-names';
import { recordIdOf } from '../models/constants/value-format';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { BuilderState, Command, changeState, nodeOf } from './command';
import { ModelNode, attributeValue } from './model-node';
import { AttributeChanges, setAttributes } from './tree-operations';

/** `changes` can depend on what the node holds. */
function write(id: string, changes: AttributeChanges | ((node: ModelNode) => AttributeChanges)): Command {
  return state => ({ state: withAttributes(state, id, changes) });
}

export function withAttributes(state: BuilderState, id: string, changes: AttributeChanges | ((node: ModelNode) => AttributeChanges)): BuilderState {
  const node = nodeOf(state, id);
  if (!node) return state;

  return changeState(state, { tree: setAttributes(state.tree, id, typeof changes === 'function' ? changes(node) : changes) });
}

/** `uiname` and `uitype` tell about the record a value holds: they go when the record, the column or the operator changes. */
export function withoutRecordLabels(state: BuilderState, ids: readonly string[]): BuilderState {
  return ids.reduce((next, id) => withAttributes(next, id, { [AttributeNames.uiName]: undefined, [AttributeNames.uiType]: undefined }), state);
}

/** A condition and the values under it: all that names records of its column. */
export function withoutConditionLabels(state: BuilderState, id: string): BuilderState {
  return withoutRecordLabels(state, [id, ...(nodeOf(state, id)?.children.map(child => child.id) ?? [])]);
}

/** A GUID is the same in any of its forms, a column name in any case. */
const comparable = (text: string | undefined): string => recordIdOf(text ?? '') ?? (text ?? '');

/** An empty value is kept on the node; the renderer leaves it out of the text. */
export const setAttribute = (id: string, name: string, value: string): Command => state => {
  const node = nodeOf(state, id);
  const next = withAttributes(state, id, { [name]: value });
  if (!node) return { state: next };

  const before = attributeValue(node, name);
  if (name === AttributeNames.conditionValue || name === AttributeNames.valueInnerText) {
    return { state: comparable(before) === comparable(value) ? next : withoutRecordLabels(next, [id]) };
  }
  if (name === AttributeNames.conditionAttribute) {
    return { state: (before ?? '').toLowerCase() === value.toLowerCase() ? next : withoutConditionLabels(next, id) };
  }
  return { state: next };
};

export const removeAttribute = (id: string, name: string): Command => write(id, { [name]: undefined });

const GROUP_BY = 'groupby';

/** `role`: `groupby`, an aggregate function, or empty for none. What does not belong to the role goes. */
export const setAggregateRole = (id: string, role: string): Command => write(id, role === GROUP_BY
  ? {
    [AttributeNames.attributeGroupBy]: 'true',
    [AttributeNames.attributeAggregate]: undefined,
    [AttributeNames.attributeDistinct]: undefined
  }
  : {
    [AttributeNames.attributeGroupBy]: undefined,
    [AttributeNames.attributeDateGrouping]: undefined,
    [AttributeNames.attributeUserTimeZone]: undefined,
    [AttributeNames.attributeAggregate]: role || undefined,
    ...(role !== 'countcolumn' && { [AttributeNames.attributeDistinct]: undefined })
  });

/** Without a date grouping the time zone means nothing, so it goes too. */
export const setDateGrouping = (id: string, dateGrouping: string): Command => write(id, dateGrouping
  ? { [AttributeNames.attributeDateGrouping]: dateGrouping }
  : { [AttributeNames.attributeDateGrouping]: undefined, [AttributeNames.attributeUserTimeZone]: undefined });

/** UTC is `usertimezone="false"`; the zone of the user is what no attribute means. */
export const setTimeZone = (id: string, utc: boolean): Command =>
  write(id, { [AttributeNames.attributeUserTimeZone]: utc ? 'false' : undefined });

export const setDistinct = (id: string, distinct: boolean): Command =>
  write(id, { [AttributeNames.attributeDistinct]: distinct ? 'true' : undefined });

/** Dataverse takes a column or an alias, never both. */
export const setOrderColumn = (id: string, column: string): Command =>
  write(id, { [AttributeNames.orderAttribute]: column, ...(column && { [AttributeNames.orderAlias]: undefined }) });

export const setOrderAlias = (id: string, alias: string): Command =>
  write(id, { [AttributeNames.orderAlias]: alias, ...(alias && { [AttributeNames.orderAttribute]: undefined }) });

const OVERRIDES = {
  enabled: AttributeNames.filterOverrideRecordLimit,
  disabled: AttributeNames.filterBypassQuickFind
} as const;

export type QuickFindOverride = keyof typeof OVERRIDES;

/** Turning quick find off turns off the overrides that are on. */
export const setQuickFind = (id: string, on: boolean): Command => write(id, node => ({
  [AttributeNames.filterIsQuickFind]: String(on),
  ...(!on && Object.fromEntries(Object.values(OVERRIDES)
    .filter(name => isFetchXmlTrue(attributeValue(node, name) ?? ''))
    .map(name => [name, 'false'])))
}));

/** The two overrides exclude each other. */
export const setQuickFindOverride = (id: string, override: QuickFindOverride, on: boolean): Command => write(id, node => {
  const other = OVERRIDES[override === 'enabled' ? 'disabled' : 'enabled'];
  return {
    [OVERRIDES[override]]: String(on),
    ...(on && isFetchXmlTrue(attributeValue(node, other) ?? '') && { [other]: 'false' })
  };
});

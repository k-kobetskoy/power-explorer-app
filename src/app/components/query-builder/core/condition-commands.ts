/** Commands of a condition: its column, operator and value, and the value nodes under it. */
import { AttributeNames } from '../models/constants/attribute-names';
import { comparesColumns } from '../models/constants/column-comparison';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { BuilderState, Command, changeState, nodeOf, removeNodes } from './command';
import { setAttribute, withAttributes, withoutConditionLabels, withoutRecordLabels } from './field-commands';
import { IdSource, ModelNode, attributeValue, createNode } from './model-node';
import { insertAll } from './tree-operations';

export type CompareMode = 'value' | 'column';

/** The number of values of the operators that take a pair. */
const PAIR_SIZE = 2;

export function valueNodesOf(state: BuilderState, id: string): ModelNode[] {
  return nodeOf(state, id)?.children.filter(child => child.tag === 'value') ?? [];
}

export function textOf(valueNode: ModelNode): string {
  return attributeValue(valueNode, AttributeNames.valueInnerText) ?? '';
}

function appendValues(state: BuilderState, id: string, texts: readonly string[], newId: IdSource): BuilderState {
  if (!texts.length || !nodeOf(state, id)) return state;

  const tree = insertAll(state.tree, id, texts.map(text => createNode(newId(), 'value', {
    attributes: text ? [{ name: AttributeNames.valueInnerText, value: text }] : []
  })));

  return changeState(state, { tree, expand: [id] });
}

function withoutValueNodes(state: BuilderState, id: string): BuilderState {
  return removeNodes(state, valueNodesOf(state, id).map(node => node.id));
}

/** The operator and the value belong to the column: a new one starts with the default operator and no value. */
function resetOperatorAndValue(state: BuilderState, id: string): BuilderState {
  return withAttributes(withoutValueNodes(state, id), id, {
    [AttributeNames.conditionValue]: undefined,
    [AttributeNames.conditionValueOf]: undefined,
    [AttributeNames.conditionOperator]: FilterStaticData.DefaultOperator
  });
}

/** `reset`: the operator and the value were of another column. The form knows that from the list of columns. */
export const setConditionColumn = (id: string, column: string, { reset }: { reset: boolean }): Command => state => {
  const node = nodeOf(state, id);
  if (!node) return { state };

  const changed = (attributeValue(node, AttributeNames.conditionAttribute) ?? '').toLowerCase() !== column.toLowerCase();
  const written = withAttributes(state, id, { [AttributeNames.conditionAttribute]: column });
  const next = changed ? withoutConditionLabels(written, id) : written;
  return { state: reset ? resetOperatorAndValue(next, id) : next };
};

/** Nothing to clear when the node has no column: the operator and the value from the XML stay. */
export const clearConditionColumn = (id: string): Command => state => {
  const node = nodeOf(state, id);
  if (!node || !attributeValue(node, AttributeNames.conditionAttribute)) return { state };

  const cleared = withAttributes(withoutConditionLabels(state, id), id, { [AttributeNames.conditionAttribute]: '' });
  return { state: resetOperatorAndValue(cleared, id) };
};

/** Leaves on the node only the kind of value the operator takes. */
export const setOperator = (id: string, operator: string): Command => state => {
  const node = nodeOf(state, id);
  if (!node || attributeValue(node, AttributeNames.conditionOperator) === operator) return { state };

  const multiValue = FilterStaticData.isMultiValueOperator(operator);
  const valueless = FilterStaticData.isValuelessOperator(operator);
  const dropsColumn = !comparesColumns(operator);
  const hasColumn = !dropsColumn && attributeValue(node, AttributeNames.conditionValueOf) !== undefined;
  const needsValue = !multiValue && !valueless && !hasColumn && attributeValue(node, AttributeNames.conditionValue) === undefined;

  const next = withAttributes(state, id, {
    [AttributeNames.conditionOperator]: operator,
    ...(dropsColumn && { [AttributeNames.conditionValueOf]: undefined }),
    ...((multiValue || valueless) && { [AttributeNames.conditionValue]: undefined }),
    ...(needsValue && { [AttributeNames.conditionValue]: '' })
  });

  return { state: withoutConditionLabels(multiValue ? next : withoutValueNodes(next, id), id) };
};

/** A condition has one of `value` and `valueof`, never both. The other one starts empty. */
export const setCompareMode = (id: string, mode: CompareMode): Command => state => {
  const node = nodeOf(state, id);
  const column = mode === 'column';
  if (!node || column === (attributeValue(node, AttributeNames.conditionValueOf) !== undefined)) return { state };

  const next = withAttributes(state, id, {
    [AttributeNames.conditionValue]: column ? undefined : '',
    [AttributeNames.conditionValueOf]: column ? '' : undefined
  });
  return { state: withoutRecordLabels(next, [id]) };
};

/** Values the condition has already are left out, whatever their case. */
export const addValues = (id: string, values: readonly string[]): Command => (state, newId) => {
  const seen = new Set(valueNodesOf(state, id).map(node => textOf(node).toLowerCase()));
  const unique = values.filter(value => {
    const key = value.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { state: appendValues(state, id, unique, newId) };
};

export const removeValues = (id: string, valueIds: readonly string[]): Command => state => {
  const own = new Set(valueNodesOf(state, id).map(node => node.id));
  return { state: removeNodes(state, valueIds.filter(valueId => own.has(valueId))) };
};

/** A check of choices: `remove` are the value nodes of the unchecked options, `add` the codes of the checked ones. */
export const toggleOptionValues = (id: string, { remove, add }: { remove: readonly string[]; add: readonly string[] }): Command =>
  (state, newId) => ({ state: appendValues(removeValues(id, remove)(state, newId).state, id, add, newId) });

/** A value after the first needs the ones before it, empty if they are. */
function writePairValue(state: BuilderState, id: string, index: number, text: string, newId: IdSource): BuilderState {
  const nodes = valueNodesOf(state, id);
  const node = nodes[index];

  if (node) {
    return text !== '' || textOf(node) !== '' ? setAttribute(node.id, AttributeNames.valueInnerText, text)(state, newId).state : state;
  }
  return text === '' ? state : appendValues(state, id, [...new Array<string>(index - nodes.length).fill(''), text], newId);
}

export const setPairValue = (id: string, index: number, text: string): Command =>
  (state, newId) => ({ state: writePairValue(state, id, index, text, newId) });

/** Both values at once, as a paste gives them. */
export const setPairValues = (id: string, texts: readonly string[]): Command =>
  (state, newId) => ({ state: texts.reduce((current, text, index) => writePairValue(current, id, index, text, newId), state) });

/** Drops the empty values at the end of a pair. Values beyond the pair are left alone. */
export const trimPair = (id: string): Command => state => {
  const nodes = valueNodesOf(state, id);
  if (nodes.length > PAIR_SIZE) return { state };

  let keep = nodes.length;
  while (keep > 0 && textOf(nodes[keep - 1]) === '') keep--;

  return { state: removeNodes(state, nodes.slice(keep).map(node => node.id)) };
};

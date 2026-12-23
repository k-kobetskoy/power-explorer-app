/** What the tree shows for a node. It depends on the node alone. */
import { AttributeNames } from '../models/constants/attribute-names';
import { AttributeTreeViewDisplayStyle } from '../models/constants/attribute-tree-view-display-style';
import { isFetchXmlFalse, isFetchXmlTrue, valueUnlessFalse } from '../models/fetch-xml-boolean';
import { AttributeType, NODE_TYPES, NodeTag, findAttributeType } from '../models/node-types';
import { ModelAttribute, ModelNode, attributeValue } from './model-node';

/** `owner`: the entity of a column, squeezed first; `rest`: what follows it; `muted`: a part that is less important. */
export interface LabelPart {
  readonly text: string;
  readonly kind?: 'owner' | 'rest' | 'muted';
}

export interface NodeLabel {
  readonly text: string;
  /** The same text cut into parts, so that the tree can style them. */
  readonly parts: readonly LabelPart[];
}

const DATE_GROUPING_NAMES: Record<string, string> = { 'fiscal-period': 'fiscal period', 'fiscal-year': 'fiscal year' };

// A node never changes, so its label is made once
const labels = new WeakMap<ModelNode, NodeLabel>();

export function labelOf(node: ModelNode): NodeLabel {
  let label = labels.get(node);
  if (!label) {
    label = buildLabel(node);
    labels.set(node, label);
  }
  return label;
}

function buildLabel(node: ModelNode): NodeLabel {
  if (node.tag === 'attribute') {
    const parts = attributeParts(node);
    const text = parts.map(part => part.text).join('');
    return text ? { text, parts } : plain(defaultLabelOf(node.tag));
  }

  const shown = node.attributes.flatMap(attribute => {
    const type = findAttributeType(node.tag, attribute.name);
    return isShown(type) ? [{ name: attribute.name, text: shownText(type!, attribute) }] : [];
  });

  const hasColumnOwner = node.tag === 'condition' || node.tag === 'order';
  const ownerIndex = hasColumnOwner ? shown.findIndex(entry => entry.name === AttributeNames.conditionEntity) : -1;
  const owner = ownerIndex < 0 ? '' : shown[ownerIndex].text;
  const texts = shown.map(entry => entry.text);

  if (owner) {
    // The entity and the column are one word, as in `c.lastname`. An order of an aggregate query names an alias instead
    const columnNames = node.tag === 'order' ? [AttributeNames.conditionAttribute, AttributeNames.orderAlias] : [AttributeNames.conditionAttribute];
    const columnIndex = columnNames.map(name => shown.findIndex(entry => entry.name === name)).find(index => index >= 0 && !!texts[index])
      ?? shown.findIndex(entry => entry.name === AttributeNames.conditionAttribute);
    texts[ownerIndex] = `${owner}.${columnIndex >= 0 && texts[columnIndex] ? texts[columnIndex] : '?'}`;
    if (columnIndex >= 0) {
      texts.splice(columnIndex, 1);
    }
  }

  const text = texts.filter(Boolean).join(' ') || defaultLabelOf(node.tag);
  return owner && text.startsWith(owner)
    ? { text, parts: [{ text: owner, kind: 'owner' }, { text: text.slice(owner.length), kind: 'rest' }] }
    : plain(text);
}

function plain(text: string): NodeLabel {
  return { text, parts: [{ text }] };
}

/** A node whose only tree label is an attribute with a default (a filter's type) shows that default. */
function defaultLabelOf(tag: NodeTag): string {
  return NODE_TYPES[tag].attributes
    .find(attribute => attribute.defaultValue && attribute.treeViewStyle === AttributeTreeViewDisplayStyle.onlyValue)?.defaultValue
    ?? NODE_TYPES[tag].label;
}

function isShown(type: AttributeType | undefined): boolean {
  return (type?.treeViewStyle ?? AttributeTreeViewDisplayStyle.none) !== AttributeTreeViewDisplayStyle.none;
}

function shownText({ treeViewStyle, treeViewName, ignoreFalse }: AttributeType, { value }: ModelAttribute): string {
  if (!value.trim() || (ignoreFalse && isFetchXmlFalse(value))) return '';

  switch (treeViewStyle) {
    case AttributeTreeViewDisplayStyle.onlyName: return `${treeViewName}`;
    case AttributeTreeViewDisplayStyle.nameWithValue: return `${treeViewName}:${value}`;
    case AttributeTreeViewDisplayStyle.alias: return `(${value})`;
    default: return value;
  }
}

/**
 * The column of an attribute node, its role in an aggregate query (muted) and the alias, as in
 * `revenue · sum (revenue_sum)`, `createdon · by month (created_month)`, `accountid · countcolumn distinct (accounts)`.
 * Without a role it is `name (alias)`.
 */
function attributeParts(node: ModelNode): LabelPart[] {
  const valueOf = (name: string): string => (attributeValue(node, name) ?? '').trim();

  const dateGrouping = valueOf(AttributeNames.attributeDateGrouping);
  const aggregate = valueUnlessFalse(valueOf(AttributeNames.attributeAggregate));
  const distinct = isFetchXmlTrue(valueOf(AttributeNames.attributeDistinct));

  const role: string[] = [];
  if (dateGrouping) {
    role.push(`by ${DATE_GROUPING_NAMES[dateGrouping] ?? dateGrouping}`);
  } else if (isFetchXmlTrue(valueOf(AttributeNames.attributeGroupBy))) {
    role.push('grouped');
  }
  if (aggregate) {
    role.push(distinct ? `${aggregate} distinct` : aggregate);
  } else if (distinct) {
    role.push('distinct');
  }
  if (dateGrouping && isFetchXmlFalse(valueOf(AttributeNames.attributeUserTimeZone))) {
    role.push('UTC');
  }

  const name = valueOf(AttributeNames.attributeName);
  const alias = valueOf(AttributeNames.attributeAlias);
  const parts: LabelPart[] = [];
  if (name) {
    parts.push({ text: name });
  }
  if (role.length) {
    parts.push({ text: name ? ` · ${role.join(' ')}` : role.join(' '), kind: 'muted' });
  }
  if (alias) {
    parts.push({ text: parts.length ? ` (${alias})` : `(${alias})` });
  }
  return parts;
}

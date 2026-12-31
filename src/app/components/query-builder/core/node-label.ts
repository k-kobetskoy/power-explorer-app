/**
 * What the tree shows for a node. With logical names it depends on the node alone; with the names of the environment
 * they come as an argument, see core/tree-names.ts.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { AttributeTreeViewDisplayStyle } from '../models/constants/attribute-tree-view-display-style';
import { parseColumnReference } from '../models/constants/column-comparison';
import { isFetchXmlFalse, isFetchXmlTrue, valueUnlessFalse } from '../models/fetch-xml-boolean';
import { AttributeType, NODE_TYPES, NodeTag, findAttributeType } from '../models/node-types';
import { ModelAttribute, ModelNode, attributeValue } from './model-node';

/**
 * With logical names: `owner`: the entity of a column, squeezed first; `rest`: what follows it; `muted`: a part that is
 * less important.
 * With the names of the environment: `name`: the name of a table or a column; `logical`: its logical name after it;
 * `mark`: the logical name in brackets, which tells apart two equal names; `detail`: an operator, a role, a link type;
 * `value`: a value or an alias.
 */
export interface LabelPart {
  readonly text: string;
  readonly kind?: 'owner' | 'rest' | 'muted' | 'name' | 'logical' | 'mark' | 'detail' | 'value';
  /** A logical name whose display name another table or column has too. */
  readonly shared?: true;
}

export interface NodeLabel {
  readonly text: string;
  /** The same text cut into parts, so that the tree can style them. */
  readonly parts: readonly LabelPart[];
  /** Set on a label with the names of the environment. */
  readonly named?: {
    /** The label as the Display setting reads. */
    readonly display: string;
    /** `display`, then the label with logical names. */
    readonly title: string;
  };
}

/** How the tree names tables and columns: by logical name, by display name, or by both. */
export type NameMode = 'logical' | 'display' | 'both';

/** What the environment calls a table or a column that the query names. */
export interface EnvironmentName {
  readonly display: string;
  /** Another column of the table, or another table, has this display name too. */
  readonly shared: boolean;
}

/** The names a node refers to. What the environment does not have, or has not sent, is absent. */
export interface NodeNames {
  /** The table of an entity or a link-entity, the column of the other nodes. */
  readonly name?: EnvironmentName;
  /** The table an `entityname` names by its logical name. */
  readonly owner?: EnvironmentName;
  /** The column of `valueof`. */
  readonly valueof?: EnvironmentName;
  /** The table the prefix of `valueof` names by its logical name. */
  readonly valueofOwner?: EnvironmentName;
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

/** The label with the names of the environment. A node that names no table and no column has its usual label. */
export function namedLabelOf(node: ModelNode, names: NodeNames, mode: Exclude<NameMode, 'logical'>): NodeLabel {
  const logical = labelOf(node);
  const shown = namedParts(node, names, mode);
  if (!shown) return logical;

  const display = textOf(namedParts(node, names, 'display')!);
  // Plain text has no size or colour, so there the logical name is in brackets
  const text = mode === 'display' ? display : textOf(shown.map(part => part.kind === 'logical' ? { text: ` [${part.text}]` } : part));
  return { text, parts: shown, named: { display, title: display === logical.text ? display : `${display}\n${logical.text}` } };
}

/** Words are separated by a space; the parts of a word carry their own. */
function namedParts(node: ModelNode, names: NodeNames, mode: Exclude<NameMode, 'logical'>): LabelPart[] | undefined {
  const words = namedWords(node, names, mode)?.filter(word => word.length);
  return words?.flatMap(([first, ...rest], index) => index ? [{ ...first, text: ` ${first.text}` }, ...rest] : [first, ...rest]);
}

function namedWords(node: ModelNode, names: NodeNames, mode: Exclude<NameMode, 'logical'>): LabelPart[][] | undefined {
  const shown = (name: string): string => {
    const value = attributeValue(node, name);
    return value === undefined ? '' : shownText(findAttributeType(node.tag, name)!, { name, value });
  };
  const word = (kind: LabelPart['kind'], text: string): LabelPart[] => text ? [{ text, kind }] : [];
  const named = (logical: string, name: EnvironmentName | undefined, prefix = ''): LabelPart[] => {
    if (!name) return [{ text: prefix + logical, kind: 'name' }];
    const display: LabelPart = { text: prefix + name.display, kind: 'name' };
    if (mode === 'display') return name.shared ? [display, { text: ` [${logical}]`, kind: 'mark' }] : [display];
    if (name.display.toLowerCase() === logical.toLowerCase()) return [display];
    return [display, { text: logical, kind: 'logical', ...(name.shared && { shared: true }) }];
  };
  /** `c.lastname`: the alias or the table, then the column. An unknown column is `?`. */
  const column = (owner: string, ownerName: EnvironmentName | undefined, logical: string, name: EnvironmentName | undefined): LabelPart[] => {
    if (!owner) return logical ? named(logical, name) : [];
    return [...word('value', ownerName?.display ?? owner), ...(logical ? named(logical, name, '.') : word('name', '.?'))];
  };

  switch (node.tag) {
    case 'entity':
    case 'link-entity': {
      const table = shown(AttributeNames.entityName);
      if (!table) return undefined;
      return [
        named(table, names.name),
        ...(node.tag === 'link-entity' ? [word('detail', shown(AttributeNames.linkType)), word('detail', shown('intersect'))] : []),
        word('value', shown(AttributeNames.linkAlias))
      ];
    }
    case 'attribute': {
      const [first, ...rest] = attributeParts(node);
      const logical = (attributeValue(node, AttributeNames.attributeName) ?? '').trim();
      if (!logical) return undefined;
      return [[...named(first.text, names.name), ...rest.map((part): LabelPart => ({ text: part.text, kind: part.kind === 'muted' ? 'detail' : 'value' }))]];
    }
    case 'condition': {
      const owner = shown(AttributeNames.conditionEntity);
      const logical = shown(AttributeNames.conditionAttribute);
      if (!owner && !logical) return undefined;
      const reference = parseColumnReference(shown(AttributeNames.conditionValueOf));
      return [
        column(owner, names.owner, logical, names.name),
        word('detail', shown(AttributeNames.conditionOperator)),
        word('value', shown(AttributeNames.conditionValue)),
        reference.column ? column(reference.alias, names.valueofOwner, reference.column, names.valueof) : []
      ];
    }
    case 'order': {
      const owner = shown(AttributeNames.conditionEntity);
      const logical = shown(AttributeNames.orderAttribute);
      const alias = shown(AttributeNames.orderAlias);
      if (!owner && !logical) return undefined;
      // With an entityname an order of an aggregate query names an alias, which has no display name
      const aliasIsColumn = !!owner && !logical;
      return [
        column(owner, names.owner, aliasIsColumn ? alias : logical, names.name),
        word('value', aliasIsColumn ? '' : alias),
        word('detail', shown(AttributeNames.orderDescending))
      ];
    }
    default:
      return undefined;
  }
}

function textOf(parts: readonly LabelPart[]): string {
  return parts.map(part => part.text).join('');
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

import { AttributeTreeViewDisplayStyle } from './constants/attribute-tree-view-display-style';

/**
 * The node type registry: the one place that says which FetchXML elements the query builder knows,
 * which attributes each of them has and how they are shown, rendered and validated.
 *
 * A new attribute is one entry in `attributes` of its element; a new element is one entry in NODE_TYPES.
 * Everything else (node and attribute factories, Parse, the editor linter, rendering, the "allowed
 * attributes" check, QueryNodeData / AttributeData) reads from here.
 *
 * Pure data, no imports from services: validators are named by id and resolved in
 * services/attribute-services/validator-catalog.ts, so models and services do not import each other in a cycle.
 */

export type NodeTag = 'fetch' | 'entity' | 'all-attributes' | 'attribute' | 'link-entity' | 'filter' | 'condition' | 'value' | 'order';

/** A validator of one attribute value. The ids are resolved in validator-catalog.ts. */
export type AttributeValidatorId =
  | 'entityName'
  | 'alias'
  | 'attributeName'
  | 'nodeColumnName'
  | 'nodeEntityName'
  | 'aggregateFunction'
  | 'conditionOperator'
  | 'aggregateWithFetchAggregate'
  | 'groupBy'
  | 'dateGrouping'
  | 'boolean'
  | 'positiveInteger5000'
  | 'positiveInteger'
  | 'linkFromAttribute'
  | 'linkToAttribute'
  | 'linkType'
  | 'filterType';

/** A validator of a whole node. The ids are resolved in validator-catalog.ts. */
export type NodeValidatorId =
  | 'entityRequiredName'
  | 'attributeRequiredName'
  | 'attributeAggregateRequiredAlias'
  | 'attributeAggregateRole'
  | 'attributeAggregateColumnType'
  | 'conditionRequiredParts'
  | 'conditionValueFormat'
  | 'conditionHierarchyOperator'
  | 'conditionColumnComparison'
  | 'orderRequiredAttribute'
  | 'orderColumnType'
  | 'aliasCollision'
  | 'linkPlacement'
  | 'filteringLinkColumns'
  | 'fetchTopPaging';

export interface AttributeType {
  /** The XML attribute name. Case-sensitive. */
  name: string;
  /** Position among the attributes of a node, in the tree and in the rendered XML. Default 99. */
  order?: number;
  treeViewName?: string;
  /** Default: not shown in the tree. */
  treeViewStyle?: AttributeTreeViewDisplayStyle;
  /** `false` means "not set" for the tree view display. */
  ignoreFalse?: boolean;
  /** `false`: kept on the node but never written to the FetchXML (a UI-only flag). Default true. */
  render?: boolean;
  /** The element text, not an XML attribute: Parse does not accept it as an attribute. */
  text?: boolean;
  validators?: AttributeValidatorId[];
  /** What FetchXML does when the attribute is missing or empty. Forms and the tree show it; it is never written. */
  defaultValue?: string;
}

export interface NodeType {
  tag: NodeTag;
  /** The display name; also the name of the node in the tree and the key of the form. */
  label: string;
  /** Position among sibling nodes. */
  order: number;
  /** The elements that can be added under this one, in the order of the "add" actions. */
  children: NodeTag[];
  validators: NodeValidatorId[];
  /**
   * Every attribute FetchXML allows on the element, including the ones without a form field: those are
   * kept on the node and written to the FetchXML unchanged ("pass-through").
   */
  attributes: AttributeType[];
}

const none = AttributeTreeViewDisplayStyle.none;
const onlyName = AttributeTreeViewDisplayStyle.onlyName;
const onlyValue = AttributeTreeViewDisplayStyle.onlyValue;
const nameWithValue = AttributeTreeViewDisplayStyle.nameWithValue;
const alias = AttributeTreeViewDisplayStyle.alias;

/**
 * Allowed attributes: the union of the Microsoft Learn FetchXML reference and the CRM 2016 fetch.xsd
 * (docs/research/2026-12-14-PER-83-fetchxml-attribute-allow-list.md). Attributes with only a `name` are pass-through.
 */
export const NODE_TYPES: Record<NodeTag, NodeType> = {
  'fetch': {
    tag: 'fetch',
    label: 'Fetch',
    order: 0,
    children: ['entity'],
    validators: ['fetchTopPaging'],
    attributes: [
      { name: 'top', order: 1, treeViewName: 'Top', treeViewStyle: nameWithValue, validators: ['positiveInteger5000'] },
      { name: 'count', order: 2, treeViewName: 'Cnt', treeViewStyle: nameWithValue, validators: ['positiveInteger5000'] },
      { name: 'returntotalrecordcount', order: 3, treeViewName: 'Trc', treeViewStyle: onlyName, ignoreFalse: true },
      { name: 'aggregate', order: 4, treeViewName: 'Aggregate', treeViewStyle: onlyName, ignoreFalse: true },
      { name: 'distinct', order: 5, treeViewName: 'Dst', treeViewStyle: onlyName, ignoreFalse: true },
      { name: 'page', order: 6, treeViewName: 'Pg', treeViewStyle: nameWithValue, validators: ['positiveInteger'] },
      { name: 'latematerialize', order: 7, treeViewStyle: none, ignoreFalse: true },
      { name: 'paging-cookie', order: 8, treeViewStyle: none, ignoreFalse: true },
      { name: 'datasource', order: 9, treeViewStyle: none, ignoreFalse: true },
      { name: 'options', order: 10, treeViewStyle: none, ignoreFalse: true },
      { name: 'version' },
      { name: 'utc-offset' },
      { name: 'mapping' },
      { name: 'min-active-row-version' },
      { name: 'output-format' },
      { name: 'no-lock' },
      { name: 'useraworderby', ignoreFalse: true },
      { name: 'aggregatelimit' },
    ],
  },
  'entity': {
    tag: 'entity',
    label: 'Entity',
    order: 1,
    children: ['all-attributes', 'attribute', 'filter', 'order', 'link-entity'],
    validators: ['entityRequiredName'],
    attributes: [
      { name: 'name', order: 1, treeViewName: 'Entity', treeViewStyle: onlyValue, validators: ['entityName'] },
      { name: 'alias', order: 2, treeViewName: 'Alias', treeViewStyle: alias, validators: ['alias'] },
      { name: 'enableprefiltering' },
      { name: 'prefilterparametername' },
    ],
  },
  'all-attributes': {
    tag: 'all-attributes',
    label: 'All Attributes',
    // Sorts before every other child, so `<all-attributes/>` renders first among its siblings
    order: 1.5,
    children: [],
    validators: ['filteringLinkColumns'],
    attributes: [],
  },
  'attribute': {
    tag: 'attribute',
    label: 'Attribute',
    order: 3,
    children: [],
    validators: ['attributeRequiredName', 'attributeAggregateRequiredAlias', 'attributeAggregateRole', 'attributeAggregateColumnType', 'aliasCollision', 'filteringLinkColumns'],
    attributes: [
      { name: 'name', order: 1, treeViewName: 'AttributeName', treeViewStyle: onlyValue, validators: ['attributeName'] },
      { name: 'alias', order: 2, treeViewName: 'Alias', treeViewStyle: alias, validators: ['alias'] },
      {
        name: 'aggregate', order: 3, treeViewName: 'Agg', treeViewStyle: nameWithValue, ignoreFalse: true,
        validators: ['aggregateFunction', 'aggregateWithFetchAggregate']
      },
      { name: 'groupby', order: 4, treeViewName: 'GrpBy', treeViewStyle: onlyName, ignoreFalse: true, validators: ['boolean', 'groupBy'] },
      { name: 'distinct', order: 5, treeViewName: 'Dst', treeViewStyle: onlyName, ignoreFalse: true, validators: ['boolean'] },
      { name: 'usertimezone', order: 6, treeViewStyle: onlyValue, validators: ['boolean'] },
      { name: 'dategrouping', order: 7, treeViewStyle: onlyValue, ignoreFalse: true, validators: ['dateGrouping'] },
      { name: 'rowaggregate' },
      { name: 'build' },
      { name: 'addedby' },
    ],
  },
  'link-entity': {
    tag: 'link-entity',
    label: 'Link Entity',
    order: 5,
    children: ['all-attributes', 'attribute', 'filter', 'order', 'link-entity'],
    validators: ['entityRequiredName', 'aliasCollision', 'linkPlacement'],
    attributes: [
      { name: 'name', order: 1, treeViewName: 'LinkEntity', treeViewStyle: onlyValue, validators: ['entityName'] },
      { name: 'from', order: 2, treeViewStyle: none, validators: ['linkFromAttribute'] },
      { name: 'to', order: 3, treeViewStyle: none, validators: ['linkToAttribute'] },
      { name: 'link-type', order: 4, treeViewName: 'LinkType', treeViewStyle: onlyValue, ignoreFalse: true, validators: ['linkType'] },
      { name: 'intersect', order: 5, treeViewName: 'M:M', treeViewStyle: onlyName, ignoreFalse: true, validators: ['boolean'] },
      { name: 'visible', order: 7, treeViewStyle: none, ignoreFalse: true, validators: ['boolean'] },
      { name: 'alias', order: 8, treeViewName: 'LinkAlias', treeViewStyle: alias, validators: ['alias'] },
      { name: 'enableprefiltering' },
      { name: 'prefilterparametername' },
    ],
  },
  'filter': {
    tag: 'filter',
    label: 'Filter',
    order: 6,
    children: ['condition', 'filter', 'link-entity'],
    validators: [],
    attributes: [
      { name: 'type', order: 1, treeViewName: 'FilterType', treeViewStyle: onlyValue, ignoreFalse: true, defaultValue: 'and', validators: ['filterType'] },
      { name: 'isquickfindfields', order: 2, treeViewStyle: none, ignoreFalse: true, validators: ['boolean'] },
      { name: 'overridequickfindrecordlimitenabled', order: 3, treeViewStyle: none, ignoreFalse: true, validators: ['boolean'] },
      { name: 'overridequickfindrecordlimitdisabled', order: 4, treeViewStyle: none, ignoreFalse: true, validators: ['boolean'] },
      { name: 'hint' },
    ],
  },
  'condition': {
    tag: 'condition',
    label: 'Condition',
    order: 2,
    children: ['value'],
    validators: ['conditionRequiredParts', 'conditionValueFormat', 'conditionHierarchyOperator', 'conditionColumnComparison'],
    attributes: [
      { name: 'entityname', order: 1, treeViewName: 'Entity', treeViewStyle: onlyValue, validators: ['nodeEntityName'] },
      { name: 'attribute', order: 2, treeViewName: 'Attribute', treeViewStyle: onlyValue, validators: ['nodeColumnName'] },
      { name: 'operator', order: 3, treeViewName: 'Operator', treeViewStyle: onlyValue, validators: ['conditionOperator'] },
      { name: 'value', order: 4, treeViewName: 'Value', treeViewStyle: onlyValue },
      { name: 'valueof', order: 5, treeViewName: 'ValueOf', treeViewStyle: onlyValue },
      { name: 'column' },
      { name: 'aggregate' },
      { name: 'rowaggregate' },
      { name: 'alias' },
      { name: 'uiname' },
      { name: 'uitype' },
      { name: 'uihidden' },
    ],
  },
  'value': {
    tag: 'value',
    label: 'Value',
    order: 2,
    children: [],
    validators: [],
    attributes: [
      { name: 'valuenodeinnertext', order: 1, treeViewName: 'Value Content', treeViewStyle: onlyValue, text: true },
      { name: 'uiname' },
      { name: 'uitype' },
    ],
  },
  'order': {
    tag: 'order',
    label: 'Order',
    order: 2,
    children: [],
    validators: ['orderRequiredAttribute', 'orderColumnType', 'filteringLinkColumns'],
    attributes: [
      { name: 'entityname', order: 1, treeViewName: 'Entity', treeViewStyle: onlyValue, validators: ['nodeEntityName'] },
      { name: 'attribute', order: 2, treeViewName: 'OrderAttribute', treeViewStyle: onlyValue, validators: ['nodeColumnName'] },
      { name: 'alias', order: 3, treeViewName: 'OrderAlias', treeViewStyle: onlyValue },
      { name: 'descending', order: 4, treeViewName: 'Desc', treeViewStyle: onlyName, ignoreFalse: true, validators: ['boolean'] },
    ],
  },
};

export const NODE_TAGS = Object.keys(NODE_TYPES) as NodeTag[];

/** The query always has a fetch and an entity, and the values of a condition are edited as a list: the others can be turned off. */
export function canBeTurnedOff(tag: NodeTag): boolean {
  return tag !== 'fetch' && tag !== 'entity' && tag !== 'value';
}

export function isNodeTag(tag: string): tag is NodeTag {
  return Object.prototype.hasOwnProperty.call(NODE_TYPES, tag);
}

/** Finds a node type by its label. "Link" (the name of the add action) is accepted for "Link Entity". */
export function findNodeTypeByLabel(label: string): NodeType | undefined {
  const name = label === 'Link' ? 'Link Entity' : label;
  return NODE_TAGS.map(tag => NODE_TYPES[tag]).find(nodeType => nodeType.label === name);
}

export function findAttributeType(tag: NodeTag, attributeName: string): AttributeType | undefined {
  return NODE_TYPES[tag]?.attributes.find(attribute => attribute.name === attributeName);
}

/** Whether the element holds text: the registry marks it with an attribute that has `text: true`. */
export function holdsElementText(tag: NodeTag): boolean {
  return NODE_TYPES[tag].attributes.some(attribute => attribute.text);
}

/** Whether `<tag attributeName="...">` is allowed in FetchXML. The element text of a value node is not an attribute. */
export function isAllowedXmlAttribute(tag: NodeTag, attributeName: string): boolean {
  const attribute = findAttributeType(tag, attributeName);
  return !!attribute && !attribute.text;
}

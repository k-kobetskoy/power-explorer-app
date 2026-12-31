/**
 * Things worth a second look that do not make the query invalid: they never block Execute. By node id; nodes without
 * warnings are absent. Every node of a group of duplicates is reported, not only the later ones. Alias and column
 * name collisions are errors, not warnings: see alias-collisions.ts.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { ValueAttributeData } from '../models/constants/attribute-data';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { ModelNode, attributeValue } from './model-node';
import { TreeIndex, indexOf } from './tree-index';

/** A warning with the input of the node it is about. The tree shows the message; the form of the node shows it under the field. */
export interface NodeWarning {
  readonly message: string;
  /** The editor name of the attribute whose input shows the warning. Missing: the tree is the only place. */
  readonly field?: string;
}

export type NodeWarnings = ReadonlyMap<string, readonly NodeWarning[]>;

/** The messages of the warnings, as the tree shows them. */
export type QueryWarnings = ReadonlyMap<string, readonly string[]>;

type Report = (node: ModelNode, message: string, field?: string) => void;

// The tree and the forms read the warnings of one tree
const found = new WeakMap<ModelNode, NodeWarnings>();

export function findWarnings(tree: ModelNode): NodeWarnings {
  let warnings = found.get(tree);
  if (!warnings) {
    warnings = warningsOf(indexOf(tree));
    found.set(tree, warnings);
  }
  return warnings;
}

export function warningMessages(warnings: NodeWarnings): QueryWarnings {
  return new Map([...warnings].map(([id, list]) => [id, list.map(warning => warning.message)]));
}

const valueOf = (node: ModelNode | undefined, name: string): string => ((node && attributeValue(node, name)) ?? '').trim();

const isAggregate = (root: ModelNode): boolean => isFetchXmlTrue(valueOf(root, AttributeNames.rootAggregate));

function warningsOf(index: TreeIndex): NodeWarnings {
  const warnings = new Map<string, NodeWarning[]>();
  const report: Report = (node, message, field) => {
    const warning = field ? { message, field } : { message };
    const ofNode = warnings.get(node.id);
    if (ofNode) ofNode.push(warning);
    else warnings.set(node.id, [warning]);
  };

  addAllAttributesWarnings(index, report);
  addAggregateAttributeWarnings(index, report);
  addValuelessConditionWarnings(index, report);
  addColumnsOfFilteringLinkWarnings(index, report);
  addEmptyFromAndToWarnings(index, report);
  addLinkLimitWarnings(index, report);
  addDistinctWithoutOrderWarning(index, report);
  addDuplicateWarnings(index, report);
  return warnings;
}

/** The same attribute selected twice (same name and alias), and the same order column twice in one entity or link-entity. */
function addDuplicateWarnings({ active, parentOf }: TreeIndex, report: Report): void {
  const groups = new Map<string, { message: string; nodes: ModelNode[] }>();
  const add = (key: string, message: string, node: ModelNode) => {
    const group = groups.get(key);
    if (group) {
      group.nodes.push(node);
      group.message = message;
    } else {
      groups.set(key, { message, nodes: [node] });
    }
  };

  for (const node of active) {
    const parent = parentOf.get(node.id);
    if (!parent) continue;

    if (node.tag === 'attribute') {
      const name = valueOf(node, AttributeNames.attributeName);
      if (!name) continue;
      const alias = valueOf(node, AttributeNames.attributeAlias);
      add(`a|${parent.id}|${name.toLowerCase()}|${alias.toLowerCase()}`, alias
        ? `'${name}' with the alias '${alias}' is selected more than once in this entity`
        : `'${name}' is selected more than once in this entity`, node);
    } else if (node.tag === 'order') {
      const column = valueOf(node, AttributeNames.orderAttribute);
      if (!column) continue;
      const entity = valueOf(node, AttributeNames.orderEntity).toLowerCase();
      add(`o|${parent.id}|${entity}|${column.toLowerCase()}`, `The column '${column}' is already used in another order of this entity`, node);
    }
  }

  groups.forEach(({ message, nodes }) => {
    if (nodes.length > 1) nodes.forEach(node => report(node, message));
  });
}

/**
 * `<all-attributes/>` twice in one entity, next to explicit attributes, or in an aggregate query. How
 * Dataverse handles these is not verified, so they are warnings only.
 */
function addAllAttributesWarnings({ nodes: [root], active, parentOf }: TreeIndex, report: Report): void {
  const aggregate = isAggregate(root);
  const byParent = new Map<ModelNode, ModelNode[]>();
  const withAttributes = new Set<ModelNode>();

  for (const node of active) {
    const parent = parentOf.get(node.id);
    if (!parent) continue;
    if (node.tag === 'all-attributes') {
      const siblings = byParent.get(parent);
      if (siblings) siblings.push(node);
      else byParent.set(parent, [node]);
    } else if (node.tag === 'attribute') {
      withAttributes.add(parent);
    }
  }

  byParent.forEach((nodes, parent) => {
    nodes.forEach(node => {
      if (nodes.length > 1) report(node, 'All Attributes is added more than once in this entity');
      if (aggregate) {
        report(node, 'All Attributes does not work in an aggregate query');
      } else if (withAttributes.has(parent)) {
        report(node, 'All Attributes already returns every column, so the explicit attributes of this entity are redundant');
      }
    });
  });
}

/**
 * Attributes of an aggregate query that carry a setting which does nothing without its partner: Dataverse runs them
 * (checked on an environment), so they are warnings. Date grouping without Group by, Distinct without
 * `countcolumn`, a time zone without Date grouping.
 */
function addAggregateAttributeWarnings({ nodes: [root], active }: TreeIndex, report: Report): void {
  if (!isAggregate(root)) return;

  for (const node of active) {
    if (node.tag !== 'attribute') continue;

    const dateGrouping = valueOf(node, AttributeNames.attributeDateGrouping);
    if (dateGrouping && !isFetchXmlTrue(valueOf(node, AttributeNames.attributeGroupBy))) {
      report(node, 'Date grouping may have no effect without Group by.', AttributeNames.attributeDateGrouping);
    }

    if (isFetchXmlTrue(valueOf(node, AttributeNames.attributeDistinct)) && valueOf(node, AttributeNames.attributeAggregate) !== 'countcolumn') {
      report(node, 'Distinct may have no effect without Count values (countcolumn).', AttributeNames.attributeDistinct);
    }

    if (valueOf(node, AttributeNames.attributeUserTimeZone) && !dateGrouping) {
      report(node, 'Time zone may have no effect without Date grouping.', AttributeNames.attributeUserTimeZone);
    }
  }
}

/**
 * A condition with an operator that takes no value, but with a value, a valueof or a <value> child (the XML
 * editor allows `operator="null" value="x"`). How Dataverse handles it is not verified, so it is a warning only.
 */
function addValuelessConditionWarnings({ active, parentOf }: TreeIndex, report: Report): void {
  const withValueNodes = new Set<ModelNode>();

  for (const node of active) {
    if (node.tag === 'value' && valueOf(node, ValueAttributeData.InnerText.EditorName)) {
      withValueNodes.add(parentOf.get(node.id)!);
    }
  }

  for (const node of active) {
    if (node.tag !== 'condition') continue;

    const operator = valueOf(node, AttributeNames.conditionOperator);
    const hasValue = valueOf(node, AttributeNames.conditionValue) || valueOf(node, AttributeNames.conditionValueOf) || withValueNodes.has(node);
    if (FilterStaticData.isValuelessOperator(operator) && hasValue) {
      report(node, `The operator '${operator}' takes no value, but this condition has one`);
    }
  }
}

/** The most link-entities Dataverse accepts in one query (error 0x8004430D above it). */
const MAX_LINK_ENTITIES = 15;

/** Link types that only filter the parent rows: Dataverse rejects a query that selects their columns (0x80041121). */
const FILTERING_LINK_TYPES = ['exists', 'in'];

/** An `<attribute>` or `<all-attributes>` under a link-entity of type `exists` or `in`. Every such node is marked. */
function addColumnsOfFilteringLinkWarnings({ active, parentOf }: TreeIndex, report: Report): void {
  for (const node of active) {
    const isColumn = node.tag === 'all-attributes'
      || (node.tag === 'attribute' && !!valueOf(node, AttributeNames.attributeName));
    const parent = parentOf.get(node.id);
    if (!isColumn || parent?.tag !== 'link-entity') continue;

    const type = valueOf(parent, AttributeNames.linkType).toLowerCase();
    if (FILTERING_LINK_TYPES.includes(type)) {
      report(node, `A link-entity of type '${type}' cannot return columns: Dataverse rejects a query that selects them`);
    }
  }
}

/**
 * A link-entity with an entity but neither From nor To. Dataverse accepts that only when a system many-to-many
 * relationship links the two tables (error 0x80041102 otherwise). One of the two alone is accepted.
 * Without an entity the node already shows its own error.
 */
function addEmptyFromAndToWarnings({ links }: TreeIndex, report: Report): void {
  for (const node of links) {
    if (valueOf(node, AttributeNames.linkEntity)
      && !valueOf(node, AttributeNames.linkFromAttribute)
      && !valueOf(node, AttributeNames.linkToAttribute)) {
      report(node, 'From and To are empty: this works only when a system many-to-many relationship links the two tables');
    }
  }
}

/**
 * Link-entities beyond the 15th, in document order. Nested ones count, links inside a `<filter>` do not
 * (checked on an environment for `link-type="any"`).
 */
function addLinkLimitWarnings({ links, parentOf }: TreeIndex, report: Report): void {
  const isInFilter = (node: ModelNode): boolean => {
    for (let parent = parentOf.get(node.id); parent; parent = parentOf.get(parent.id)) {
      if (parent.tag === 'filter') return true;
    }
    return false;
  };

  const counted = links.filter(node => !isInFilter(node));
  counted.slice(MAX_LINK_ENTITIES).forEach(node =>
    report(node, `The query has ${counted.length} link-entities; Dataverse allows at most ${MAX_LINK_ENTITIES}`));
}

/**
 * `distinct` without any order: Dataverse adds no default order then, so rows come in any order and the pages the
 * app loads one after another can repeat or miss rows. An order in a link-entity counts (not verified that it makes
 * the pages stable). Not for `top` (one page) or an aggregate query.
 */
function addDistinctWithoutOrderWarning({ nodes: [root], active }: TreeIndex, report: Report): void {
  if (!isFetchXmlTrue(valueOf(root, AttributeNames.rootDistinct)) || valueOf(root, AttributeNames.rootTop) || isAggregate(root)) {
    return;
  }

  const ordered = active.some(node => node.tag === 'order'
    && !!(valueOf(node, AttributeNames.orderAttribute) || valueOf(node, AttributeNames.orderAlias)));
  if (!ordered) {
    report(root, 'Distinct without an order: rows may come in random order, so loading more pages can repeat or miss rows. Add an order');
  }
}

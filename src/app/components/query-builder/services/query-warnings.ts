import { activeDescendants } from '../models/active-nodes';
import { AttributeNames } from '../models/constants/attribute-names';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { ValueAttributeData } from '../models/constants/attribute-data';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { CROSS_APPLY_LINK_TYPE } from '../models/constants/ui/link-type-options';

/**
 * Things worth a second look that do not make the query invalid: they never block Execute.
 * Maps a node to its warnings; nodes without warnings are absent.
 */
export type QueryWarnings = ReadonlyMap<QueryNode, string[]>;

/** A warning with the input of the node it is about. The tree shows the message; the form of the node shows it under the field. */
export interface NodeWarning {
  message: string;
  /** The editor name of the attribute whose input shows the warning. Missing: the tree is the only place. */
  field?: string;
}

export type NodeWarnings = ReadonlyMap<QueryNode, NodeWarning[]>;

/** The messages of the warnings, as the tree shows them. */
export function warningMessages(warnings: NodeWarnings): QueryWarnings {
  return new Map([...warnings].map(([node, list]) => [node, list.map(warning => warning.message)]));
}

/**
 * Finds attributes selected twice (same name and alias), order columns used twice in one entity or
 * link-entity and values on a condition whose operator takes none. Every node of a group is reported, not
 * only the later ones. Alias and column name collisions are errors, not warnings: see findAliasCollisions.
 */
export function findQueryWarnings(root: QueryNode): QueryWarnings {
  return warningMessages(findNodeWarnings(root));
}

/** The warnings of findQueryWarnings with the field each one is about. */
export function findNodeWarnings(root: QueryNode): NodeWarnings {
  const groups = new Map<string, QueryNode[]>();
  const messages = new Map<string, string>();

  // The tree is a linked list in document order; the children of a node are not stored
  for (const node of activeDescendants(root)) {
    if (!node.parent) continue;

    if (node.tagName === QueryNodeData.Attribute.TagName) {
      const name = valueOf(node, AttributeNames.attributeName);
      if (!name) continue;
      const alias = valueOf(node, AttributeNames.attributeAlias);
      const key = `a|${nodeKey(node.parent!)}|${name.toLowerCase()}|${alias.toLowerCase()}`;
      add(groups, key, node);
      messages.set(key, alias
        ? `'${name}' with the alias '${alias}' is selected more than once in this entity`
        : `'${name}' is selected more than once in this entity`);
    } else if (node.tagName === QueryNodeData.Order.TagName) {
      const column = valueOf(node, AttributeNames.orderAttribute);
      if (!column) continue;
      const entity = valueOf(node, AttributeNames.orderEntity).toLowerCase();
      const key = `o|${nodeKey(node.parent!)}|${entity}|${column.toLowerCase()}`;
      add(groups, key, node);
      messages.set(key, `The column '${column}' is already used in another order of this entity`);
    }
  }

  const warnings = new Map<QueryNode, NodeWarning[]>();
  addAllAttributesWarnings(root, warnings);
  addAggregateAttributeWarnings(root, warnings);
  addValuelessConditionWarnings(root, warnings);
  addColumnsOfFilteringLinkWarnings(root, warnings);
  addEmptyFromAndToWarnings(root, warnings);
  addLinkLimitWarnings(root, warnings);
  addDistinctWithoutOrderWarning(root, warnings);
  groups.forEach((nodes, key) => {
    if (nodes.length > 1) {
      nodes.forEach(node => addWarning(warnings, node, messages.get(key)!));
    }
  });
  return warnings;
}

/**
 * Alias and column name collisions. Dataverse rejects the whole query for them, so they are errors of the
 * nodes (AliasCollisionNodeValidatorService), not warnings. Every node of a group gets the message, and a node
 * is in one group only: link-entities by alias, attributes by result column name, ignoring case.
 *
 * Only link-entity aliases count: Dataverse accepts an entity alias, even one equal to a link-entity alias.
 * The same attribute twice without an alias is accepted too, so it stays a duplicate warning above.
 * An attribute alias equal to a link-entity alias, or to the name of another attribute that has its own
 * alias, is accepted as well.
 *
 * A link-entity of type `matchfirstrowusingcrossapply` returns its columns without a prefix, so a column of it
 * without an alias is named by its `name` and joins the group of the main entity's columns. That also holds
 * for the primary key of the main entity, which Dataverse returns on its own: `primaryKeyOf` gives it by entity
 * name, and without it the key is not checked. Dataverse does not add the key to a `distinct` or an `aggregate`
 * query, so the key is not checked there (sandbox, PER-223). An alias on such a column is an error of its own:
 * Dataverse rejects the query (sandbox, PER-149). The exception is `aggregate="count"` in an aggregate query,
 * which Dataverse accepts with an alias (sandbox, PER-223); the alias is then the column name as usual.
 */
export function findAliasCollisions(root: QueryNode, primaryKeyOf?: (entityName: string) => string | undefined): ReadonlyMap<QueryNode, string> {
  const linkAliases = new Map<string, QueryNode[]>();
  const columns = new Map<string, QueryNode[]>();
  const columnNames = new Map<QueryNode, string>();
  const bareDuplicateKeys = new Map<QueryNode, string | null>();
  const crossApplyColumns: QueryNode[] = [];
  const aliasedCrossApplyColumns: QueryNode[] = [];
  const aggregateQuery = isAggregateQuery(root);
  let primaryEntity: QueryNode | undefined;

  for (const node of activeDescendants(root)) {
    if (!node.parent) continue;

    if (node.tagName === QueryNodeData.Entity.TagName) {
      primaryEntity ??= node;
    } else if (node.tagName === QueryNodeData.Link.TagName) {
      const alias = valueOf(node, AttributeNames.linkAlias);
      if (alias) add(linkAliases, alias.toLowerCase(), node);
    } else if (node.tagName === QueryNodeData.Attribute.TagName) {
      const name = valueOf(node, AttributeNames.attributeName);
      const alias = valueOf(node, AttributeNames.attributeAlias);
      const crossApply = isCrossApplyLink(node.parent);
      const countInAggregateQuery = aggregateQuery && valueOf(node, AttributeNames.attributeAggregate) === 'count';
      if (name && alias && crossApply && !countInAggregateQuery) {
        aliasedCrossApplyColumns.push(node);
        continue;
      }
      // Without an alias a column of a link-entity is named "<prefix>.<name>" and cannot collide, except for a cross apply link
      const column = node.parent.tagName === QueryNodeData.Link.TagName && !crossApply ? alias : alias || name;
      if (!name || !column) continue;
      add(columns, column.toLowerCase(), node);
      columnNames.set(node, column);
      bareDuplicateKeys.set(node, alias ? null : `${nodeKey(node.parent!)}|${name.toLowerCase()}`);
      if (crossApply) crossApplyColumns.push(node);
    }
  }

  const collisions = new Map<QueryNode, string>();

  linkAliases.forEach(nodes => {
    if (nodes.length < 2) return;
    nodes.forEach(node => collisions.set(node,
      `The alias '${valueOf(node, AttributeNames.linkAlias)}' is already used by another entity or link-entity`));
  });

  columns.forEach(nodes => {
    if (nodes.length < 2) return;
    const keys = new Set(nodes.map(node => bareDuplicateKeys.get(node)));
    if (keys.size === 1 && !keys.has(null)) return;
    nodes.forEach(node => collisions.set(node,
      `The column name '${columnNames.get(node)}' is used by another attribute; column names must be unique in the query`));
  });

  const keyIsAdded = !aggregateQuery && !isFetchXmlTrue(valueOf(root, AttributeNames.rootDistinct));
  const primaryKey = keyIsAdded ? primaryKeyOf?.(valueOf(primaryEntity, AttributeNames.entityName))?.toLowerCase() : undefined;
  if (primaryKey) {
    crossApplyColumns.filter(node => !collisions.has(node) && columnNames.get(node)!.toLowerCase() === primaryKey).forEach(node =>
      collisions.set(node, `The column name '${columnNames.get(node)}' is the primary key of the main entity, which Dataverse returns on its own; column names must be unique in the query`));
  }

  aliasedCrossApplyColumns.forEach(node => collisions.set(node,
    `A link-entity of type '${CROSS_APPLY_LINK_TYPE}' does not accept an alias on its columns: Dataverse rejects the query`));

  return collisions;
}

function isCrossApplyLink(node: QueryNode): boolean {
  return node.tagName === QueryNodeData.Link.TagName && valueOf(node, AttributeNames.linkType).toLowerCase() === CROSS_APPLY_LINK_TYPE;
}

/**
 * `<all-attributes/>` twice in one entity, next to explicit attributes, or in an aggregate query. How
 * Dataverse handles these is not verified, so they are warnings only.
 */
function addAllAttributesWarnings(root: QueryNode, warnings: Map<QueryNode, NodeWarning[]>) {
  const aggregate = isAggregateQuery(root);
  const byParent = new Map<QueryNode, QueryNode[]>();
  const withAttributes = new Set<QueryNode>();

  for (const node of activeDescendants(root)) {
    if (!node.parent) continue;
    if (node.tagName === QueryNodeData.AllAttributes.TagName) {
      add(byParent, node.parent, node);
    } else if (node.tagName === QueryNodeData.Attribute.TagName) {
      withAttributes.add(node.parent);
    }
  }

  const warn = (node: QueryNode, message: string) => addWarning(warnings, node, message);

  byParent.forEach((nodes, parent) => {
    nodes.forEach(node => {
      if (nodes.length > 1) warn(node, 'All Attributes is added more than once in this entity');
      if (aggregate) {
        warn(node, 'All Attributes does not work in an aggregate query');
      } else if (withAttributes.has(parent)) {
        warn(node, 'All Attributes already returns every column, so the explicit attributes of this entity are redundant');
      }
    });
  });
}

/**
 * Attributes of an aggregate query that carry a setting which does nothing without its partner: Dataverse runs them
 * (checked on an environment), so they are warnings. Date grouping without Group by, Distinct without
 * `countcolumn`, a time zone without Date grouping.
 */
function addAggregateAttributeWarnings(root: QueryNode, warnings: Map<QueryNode, NodeWarning[]>) {
  if (!isAggregateQuery(root)) return;

  for (const node of activeDescendants(root)) {
    if (node.tagName !== QueryNodeData.Attribute.TagName || !node.parent) continue;

    const dateGrouping = valueOf(node, AttributeNames.attributeDateGrouping);
    if (dateGrouping && !isFetchXmlTrue(valueOf(node, AttributeNames.attributeGroupBy))) {
      addWarning(warnings, node, 'Date grouping may have no effect without Group by.', AttributeNames.attributeDateGrouping);
    }

    if (isFetchXmlTrue(valueOf(node, AttributeNames.attributeDistinct)) && valueOf(node, AttributeNames.attributeAggregate) !== 'countcolumn') {
      addWarning(warnings, node, 'Distinct may have no effect without Count values (countcolumn).', AttributeNames.attributeDistinct);
    }

    if (valueOf(node, AttributeNames.attributeUserTimeZone) && !dateGrouping) {
      addWarning(warnings, node, 'Time zone may have no effect without Date grouping.', AttributeNames.attributeUserTimeZone);
    }
  }
}

/**
 * A condition with an operator that takes no value, but with a value, a valueof or a <value> child (the XML
 * editor allows `operator="null" value="x"`). How Dataverse handles it is not verified, so it is a warning only.
 */
function addValuelessConditionWarnings(root: QueryNode, warnings: Map<QueryNode, NodeWarning[]>) {
  const withValueNodes = new Set<QueryNode>();

  for (const node of activeDescendants(root)) {
    if (node.tagName === QueryNodeData.Value.TagName && valueOf(node, ValueAttributeData.InnerText.EditorName)) {
      withValueNodes.add(node.parent!);
    }
  }

  for (const node of activeDescendants(root)) {
    if (node.tagName !== QueryNodeData.Condition.TagName) continue;

    const operator = valueOf(node, AttributeNames.conditionOperator);
    const hasValue = valueOf(node, AttributeNames.conditionValue) || valueOf(node, AttributeNames.conditionValueOf) || withValueNodes.has(node);
    if (FilterStaticData.isValuelessOperator(operator) && hasValue) {
      addWarning(warnings, node, `The operator '${operator}' takes no value, but this condition has one`);
    }
  }
}

/** The most link-entities Dataverse accepts in one query (error 0x8004430D above it). */
const MAX_LINK_ENTITIES = 15;

/** Link types that only filter the parent rows: Dataverse rejects a query that selects their columns (0x80041121). */
const FILTERING_LINK_TYPES = ['exists', 'in'];

/** An `<attribute>` or `<all-attributes>` under a link-entity of type `exists` or `in`. Every such node is marked. */
function addColumnsOfFilteringLinkWarnings(root: QueryNode, warnings: Map<QueryNode, NodeWarning[]>) {
  for (const node of activeDescendants(root)) {
    const isColumn = node.tagName === QueryNodeData.AllAttributes.TagName
      || (node.tagName === QueryNodeData.Attribute.TagName && !!valueOf(node, AttributeNames.attributeName));
    if (!isColumn || node.parent?.tagName !== QueryNodeData.Link.TagName) continue;

    const type = valueOf(node.parent, AttributeNames.linkType).toLowerCase();
    if (FILTERING_LINK_TYPES.includes(type)) {
      addWarning(warnings, node, `A link-entity of type '${type}' cannot return columns: Dataverse rejects a query that selects them`);
    }
  }
}

/**
 * A link-entity with an entity but neither From nor To. Dataverse accepts that only when a system many-to-many
 * relationship links the two tables (error 0x80041102 otherwise). One of the two alone is accepted.
 * Without an entity the node already shows its own error.
 */
function addEmptyFromAndToWarnings(root: QueryNode, warnings: Map<QueryNode, NodeWarning[]>) {
  for (const node of activeDescendants(root)) {
    if (node.tagName === QueryNodeData.Link.TagName && node.parent
      && valueOf(node, AttributeNames.linkEntity)
      && !valueOf(node, AttributeNames.linkFromAttribute)
      && !valueOf(node, AttributeNames.linkToAttribute)) {
      addWarning(warnings, node, 'From and To are empty: this works only when a system many-to-many relationship links the two tables');
    }
  }
}

/**
 * Link-entities beyond the 15th, in document order. Nested ones count, links inside a `<filter>` do not
 * (checked on an environment for `link-type="any"`).
 */
function addLinkLimitWarnings(root: QueryNode, warnings: Map<QueryNode, NodeWarning[]>) {
  const counted: QueryNode[] = [];

  for (const node of activeDescendants(root)) {
    if (node.tagName === QueryNodeData.Link.TagName && node.parent && !hasAncestor(node, QueryNodeData.Filter.TagName)) {
      counted.push(node);
    }
  }

  counted.slice(MAX_LINK_ENTITIES).forEach(node =>
    addWarning(warnings, node, `The query has ${counted.length} link-entities; Dataverse allows at most ${MAX_LINK_ENTITIES}`));
}

/**
 * `distinct` without any order: Dataverse adds no default order then, so rows come in any order and the pages the
 * app loads one after another can repeat or miss rows. An order in a link-entity counts (not verified that it makes
 * the pages stable). Not for `top` (one page) or an aggregate query. The fetch node is outside the walk of the
 * other warnings, so it is marked here.
 */
function addDistinctWithoutOrderWarning(root: QueryNode, warnings: Map<QueryNode, NodeWarning[]>) {
  if (!root || !isFetchXmlTrue(valueOf(root, AttributeNames.rootDistinct))
    || valueOf(root, AttributeNames.rootTop) || isAggregateQuery(root)) {
    return;
  }

  for (const node of activeDescendants(root)) {
    if (node.tagName === QueryNodeData.Order.TagName
      && (valueOf(node, AttributeNames.orderAttribute) || valueOf(node, AttributeNames.orderAlias))) {
      return;
    }
  }

  addWarning(warnings, root, 'Distinct without an order: rows may come in random order, so loading more pages can repeat or miss rows. Add an order');
}

function hasAncestor(node: QueryNode, tagName: string): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.tagName === tagName) return true;
  }
  return false;
}

function addWarning(warnings: Map<QueryNode, NodeWarning[]>, node: QueryNode, message: string, field?: string) {
  warnings.set(node, [...(warnings.get(node) ?? []), field ? { message, field } : { message }]);
}

/** Names already taken by the other nodes of the same kind under the same entity, lower case. */
export function usedSiblingNames(node: QueryNode, root: QueryNode): Set<string> {
  const attributeName = node.tagName === QueryNodeData.Order.TagName ? AttributeNames.orderAttribute : AttributeNames.attributeName;
  const used = new Set<string>();
  const isOrder = node.tagName === QueryNodeData.Order.TagName;
  // An order column of a link-entity (entityname) is another column than the same name of the entity
  const entityOf = (n: QueryNode) => isOrder ? valueOf(n, AttributeNames.orderEntity).toLowerCase() : '';

  for (const other of activeDescendants(root)) {
    if (other !== node && other.tagName === node.tagName && other.parent === node.parent && entityOf(other) === entityOf(node)) {
      const name = valueOf(other, attributeName);
      if (name) used.add(name.toLowerCase());
    }
  }

  // The name the node holds itself stays selectable
  used.delete(valueOf(node, attributeName).toLowerCase());
  return used;
}

/** True when the query groups or aggregates: one column under several aliases is normal there. */
export function isAggregateQuery(root: QueryNode): boolean {
  return isFetchXmlTrue(valueOf(root, AttributeNames.rootAggregate));
}

const parentIds = new WeakMap<QueryNode, number>();
let nextParentId = 0;

function nodeKey(parent: QueryNode): number {
  if (!parentIds.has(parent)) parentIds.set(parent, nextParentId++);
  return parentIds.get(parent)!;
}

function add<K>(groups: Map<K, QueryNode[]>, key: K, node: QueryNode) {
  const group = groups.get(key);
  if (group) group.push(node); else groups.set(key, [node]);
}

function valueOf(node: QueryNode | undefined, attributeName: string): string {
  return (node?.findAttribute(attributeName)?.value$.value ?? '').trim();
}

import { AttributeNames } from '../models/constants/attribute-names';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { ValueAttributeData } from '../models/constants/attribute-data';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';

/**
 * Things worth a second look that do not make the query invalid: they never block Execute.
 * Maps a node to its warnings; nodes without warnings are absent.
 */
export type QueryWarnings = ReadonlyMap<QueryNode, string[]>;

/**
 * Finds attributes selected twice (same name and alias), order columns used twice in one entity or
 * link-entity, and values on a condition whose operator takes none. Every node of such a group is
 * reported, not only the later ones.
 */
export function findQueryWarnings(root: QueryNode): QueryWarnings {
  const groups = new Map<string, QueryNode[]>();
  const messages = new Map<string, string>();

  // The tree is a linked list in document order; the children of a node are not stored
  for (let node = root?.next; node; node = node.next) {
    if (!node.parent) continue;

    if (node.tagName === QueryNodeData.Attribute.TagName) {
      const name = valueOf(node, AttributeNames.attributeName);
      if (!name) continue;
      const alias = valueOf(node, AttributeNames.attributeAlias);
      const key = `a|${nodeKey(node.parent)}|${name.toLowerCase()}|${alias.toLowerCase()}`;
      add(groups, key, node);
      messages.set(key, alias
        ? `'${name}' with the alias '${alias}' is selected more than once in this entity`
        : `'${name}' is selected more than once in this entity`);
    } else if (node.tagName === QueryNodeData.Order.TagName) {
      const column = valueOf(node, AttributeNames.orderAttribute);
      if (!column) continue;
      const entity = valueOf(node, AttributeNames.orderEntity).toLowerCase();
      const key = `o|${nodeKey(node.parent)}|${entity}|${column.toLowerCase()}`;
      add(groups, key, node);
      messages.set(key, `The column '${column}' is already used in another order of this entity`);
    }
  }

  const warnings = new Map<QueryNode, string[]>();
  addAllAttributesWarnings(root, warnings);
  addValuelessConditionWarnings(root, warnings);
  groups.forEach((nodes, key) => {
    if (nodes.length > 1) {
      nodes.forEach(node => warnings.set(node, [...(warnings.get(node) ?? []), messages.get(key)]));
    }
  });
  return warnings;
}

/**
 * `<all-attributes/>` twice in one entity, next to explicit attributes, or in an aggregate query. How
 * Dataverse handles these is not verified, so they are warnings only.
 */
function addAllAttributesWarnings(root: QueryNode, warnings: Map<QueryNode, string[]>) {
  const aggregate = isAggregateQuery(root);
  const byParent = new Map<QueryNode, QueryNode[]>();
  const withAttributes = new Set<QueryNode>();

  for (let node = root?.next; node; node = node.next) {
    if (!node.parent) continue;
    if (node.tagName === QueryNodeData.AllAttributes.TagName) {
      add(byParent, node.parent, node);
    } else if (node.tagName === QueryNodeData.Attribute.TagName) {
      withAttributes.add(node.parent);
    }
  }

  const warn = (node: QueryNode, message: string) => warnings.set(node, [...(warnings.get(node) ?? []), message]);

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
 * A condition with an operator that takes no value, but with a value, a valueof or a <value> child (the XML
 * editor allows `operator="null" value="x"`). How Dataverse handles it is not verified, so it is a warning only.
 */
function addValuelessConditionWarnings(root: QueryNode, warnings: Map<QueryNode, string[]>) {
  const withValueNodes = new Set<QueryNode>();

  for (let node = root?.next; node; node = node.next) {
    if (node.tagName === QueryNodeData.Value.TagName && valueOf(node, ValueAttributeData.InnerText.EditorName)) {
      withValueNodes.add(node.parent);
    }
  }

  for (let node = root?.next; node; node = node.next) {
    if (node.tagName !== QueryNodeData.Condition.TagName) continue;

    const operator = valueOf(node, AttributeNames.conditionOperator);
    const hasValue = valueOf(node, AttributeNames.conditionValue) || valueOf(node, AttributeNames.conditionValueOf) || withValueNodes.has(node);
    if (FilterStaticData.isValuelessOperator(operator) && hasValue) {
      warnings.set(node, [...(warnings.get(node) ?? []), `The operator '${operator}' takes no value, but this condition has one`]);
    }
  }
}

/** Names already taken by the other nodes of the same kind under the same entity, lower case. */
export function usedSiblingNames(node: QueryNode, root: QueryNode): Set<string> {
  const attributeName = node.tagName === QueryNodeData.Order.TagName ? AttributeNames.orderAttribute : AttributeNames.attributeName;
  const used = new Set<string>();
  const isOrder = node.tagName === QueryNodeData.Order.TagName;
  // An order column of a link-entity (entityname) is another column than the same name of the entity
  const entityOf = (n: QueryNode) => isOrder ? valueOf(n, AttributeNames.orderEntity).toLowerCase() : '';

  for (let other = root?.next; other; other = other.next) {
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
  return parentIds.get(parent);
}

function add<K>(groups: Map<K, QueryNode[]>, key: K, node: QueryNode) {
  const group = groups.get(key);
  if (group) group.push(node); else groups.set(key, [node]);
}

function valueOf(node: QueryNode, attributeName: string): string {
  return (node?.findAttribute(attributeName)?.value$.value ?? '').trim();
}

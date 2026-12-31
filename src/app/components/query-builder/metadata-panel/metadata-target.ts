/** Which table or column the metadata panel shows for the selected node. */
import { entityNamesOf } from '../core/entity-names';
import { ModelNode, attributeValue } from '../core/model-node';
import { TreeIndex, indexOf } from '../core/tree-index';
import { AttributeNames } from '../models/constants/attribute-names';

export interface MetadataTarget {
  readonly nodeId: string;
  readonly kind: 'table' | 'column';
  /** Null while the node names no table. */
  readonly table: string | null;
  /** Null for a table, and while the node names no column. */
  readonly column: string | null;
}

export function metadataTargetOf(tree: ModelNode, selectedId: string): MetadataTarget {
  const index = indexOf(tree);
  const node = index.byId.get(selectedId) ?? tree;

  switch (node.tag) {
    case 'fetch':
      return table(selectedId, index.main);
    case 'entity':
    case 'link-entity':
      return table(selectedId, node);
    case 'all-attributes':
    case 'filter':
      return table(selectedId, index.ownerOf.get(node.id) ?? null);
    case 'attribute':
      return column(selectedId, index.ownerOf.get(node.id), nameOf(node, AttributeNames.attributeName));
    case 'order':
      return orderTarget(index, node, selectedId);
    case 'condition':
      return conditionTarget(index, node, selectedId);
    case 'value':
      return conditionTarget(index, index.parentOf.get(node.id)!, selectedId);
  }
}

export function sameTarget(a: MetadataTarget, b: MetadataTarget): boolean {
  return a.nodeId === b.nodeId && a.kind === b.kind && a.table === b.table && a.column === b.column;
}

function conditionTarget(index: TreeIndex, condition: ModelNode, selectedId: string): MetadataTarget {
  return column(selectedId, columnOwnerOf(index, condition, AttributeNames.conditionEntity),
    nameOf(condition, AttributeNames.conditionAttribute));
}

/** An order with an alias sorts by the column of the attribute that has this alias. */
function orderTarget(index: TreeIndex, order: ModelNode, selectedId: string): MetadataTarget {
  const owner = columnOwnerOf(index, order, AttributeNames.orderEntity);
  const alias = nameOf(order, AttributeNames.orderAlias);
  if (!alias) {
    return column(selectedId, owner, nameOf(order, AttributeNames.orderAttribute));
  }

  const aliased = [...index.active, ...index.nodes]
    .find(node => node.tag === 'attribute' && nameOf(node, AttributeNames.attributeAlias) === alias);

  return aliased
    ? column(selectedId, index.ownerOf.get(aliased.id), nameOf(aliased, AttributeNames.attributeName))
    : column(selectedId, owner, null);
}

/** The entity that `entityname` points to, or else the one the node sits in. */
function columnOwnerOf(index: TreeIndex, node: ModelNode, entityNameAttribute: string): ModelNode | undefined {
  const entityName = attributeValue(node, entityNameAttribute);
  return entityName ? entityNamesOf(index).find(node, entityName) ?? undefined : index.ownerOf.get(node.id);
}

function nameOf(node: ModelNode | null | undefined, attribute: string): string | null {
  return (node && attributeValue(node, attribute)?.trim()) || null;
}

function table(nodeId: string, entity: ModelNode | null): MetadataTarget {
  return { nodeId, kind: 'table', table: nameOf(entity, AttributeNames.entityName), column: null };
}

function column(nodeId: string, entity: ModelNode | undefined, name: string | null): MetadataTarget {
  return { nodeId, kind: 'column', table: nameOf(entity, AttributeNames.entityName), column: name };
}

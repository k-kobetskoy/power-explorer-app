import { ModelNode } from '../core/model-node';
import { NODE_TYPES } from '../models/node-types';
import { QueryNode } from '../models/query-node';
import { NodeSnapshot, QuerySnapshot } from '../models/query-snapshot';
import { childrenOf } from './selection-path';

/** Reads the query tree into plain data. The one place that knows what of a node is part of the query. */
export function snapshotOf(root: QueryNode, selected: QueryNode | null): QuerySnapshot {
  return { root: snapshotOfNode(root), selectedId: selected?.id ?? null };
}

/** A tree of the new model, for the builder of the old one. Every node is open. */
export function snapshotOfModel(node: ModelNode): NodeSnapshot {
  return {
    id: node.id,
    nodeName: NODE_TYPES[node.tag].label,
    attributes: node.attributes.map(({ name, value }) => ({ name, value })),
    comments: node.comments && { before: [...node.comments.before], after: [...node.comments.after], inside: [...node.comments.inside] },
    disabled: node.disabled,
    isExpanded: true,
    children: node.children.map(snapshotOfModel)
  };
}

export function snapshotOfNode(node: QueryNode): NodeSnapshot {
  return {
    id: node.id,
    nodeName: node.nodeName,
    attributes: node.attributes$.value.map(attribute => ({ name: attribute.editorName, value: attribute.value$.value })),
    comments: node.comments && { before: [...node.comments.before], after: [...node.comments.after], inside: [...node.comments.inside] },
    disabled: node.disabled || undefined,
    isExpanded: node.isExpanded !== false,
    children: childrenOf(node).map(snapshotOfNode)
  };
}

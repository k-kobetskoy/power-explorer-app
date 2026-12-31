import { ModelNode, attributeValue } from './model-node';

/** Lookups over one tree. "Off" means turned off itself or sitting under a turned-off node. */
export interface TreeIndex {
  readonly byId: ReadonlyMap<string, ModelNode>;
  /** The parent of a node, by the id of the node. The root has none. */
  readonly parentOf: ReadonlyMap<string, ModelNode>;
  /** The nearest entity or link-entity above a node, by the id of the node. */
  readonly ownerOf: ReadonlyMap<string, ModelNode>;
  /** All nodes, in document order. */
  readonly nodes: readonly ModelNode[];
  /** The nodes that are part of the query, in document order. */
  readonly active: readonly ModelNode[];
  readonly off: ReadonlySet<string>;
  /** Active link-entity nodes, in document order. */
  readonly links: readonly ModelNode[];
  /** Turned-off link-entity nodes, in document order. */
  readonly offLinks: readonly ModelNode[];
  /** Every link-entity with an alias, the turned-off ones too, in document order. One alias can have several. */
  readonly linksByAlias: ReadonlyMap<string, readonly ModelNode[]>;
  /** The entity of the fetch. */
  readonly main: ModelNode | null;
}

// A tree never changes, so its index is built once
const indexes = new WeakMap<ModelNode, TreeIndex>();

export function indexOf(root: ModelNode): TreeIndex {
  let index = indexes.get(root);
  if (!index) {
    index = buildIndex(root);
    indexes.set(root, index);
  }
  return index;
}

function buildIndex(root: ModelNode): TreeIndex {
  const byId = new Map<string, ModelNode>();
  const parentOf = new Map<string, ModelNode>();
  const ownerOf = new Map<string, ModelNode>();
  const nodes: ModelNode[] = [];
  const active: ModelNode[] = [];
  const off = new Set<string>();
  const links: ModelNode[] = [];
  const offLinks: ModelNode[] = [];
  const linksByAlias = new Map<string, ModelNode[]>();

  const visit = (node: ModelNode, parent: ModelNode | null, owner: ModelNode | null, underOff: boolean) => {
    byId.set(node.id, node);
    nodes.push(node);
    if (parent) parentOf.set(node.id, parent);
    if (owner) ownerOf.set(node.id, owner);

    const isOff = underOff || !!node.disabled;
    if (isOff) off.add(node.id);
    else active.push(node);

    if (node.tag === 'link-entity') {
      (isOff ? offLinks : links).push(node);

      const alias = attributeValue(node, 'alias');
      if (alias) {
        const sameAlias = linksByAlias.get(alias);
        if (sameAlias) sameAlias.push(node);
        else linksByAlias.set(alias, [node]);
      }
    }

    const ownerBelow = node.tag === 'entity' || node.tag === 'link-entity' ? node : owner;
    for (const child of node.children) {
      visit(child, node, ownerBelow, isOff);
    }
  };
  visit(root, null, null, false);

  const main = root.children.find(child => child.tag === 'entity') ?? null;

  return { byId, parentOf, ownerOf, nodes, active, off, links, offLinks, linksByAlias, main };
}

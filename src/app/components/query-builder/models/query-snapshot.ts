import { NodeComments } from './query-node';

/** One element of the query as plain data. The tree is built from it (QueryTreeBuilderService) and read into it (snapshotOf). */
export interface NodeSnapshot {
  /** Stable while the node lives, also through undo: it is what a node is recognised by. */
  id: string;
  /** The label of the node type, the name `NodeFactoryService.createNode` takes. */
  nodeName: string;
  attributes: { name: string; value: string }[];
  comments?: NodeComments;
  disabled?: boolean;
  isExpanded: boolean;
  children: NodeSnapshot[];
}

export interface QuerySnapshot {
  root: NodeSnapshot;
  /** The node the user was on when the snapshot was taken. */
  selectedId: string | null;
}

let lastNodeId = 0;

export function newNodeId(): string {
  lastNodeId++;
  return `node-${lastNodeId}`;
}

/** The nodes of the snapshot in tree order, each with its parent. */
export function* walkSnapshot(node: NodeSnapshot, parent: NodeSnapshot | null = null): Generator<{ node: NodeSnapshot; parent: NodeSnapshot | null }> {
  yield { node, parent };

  for (const child of node.children) {
    yield* walkSnapshot(child, node);
  }
}

export function findInSnapshot(snapshot: QuerySnapshot, id: string | null): NodeSnapshot | null {
  if (!id) {
    return null;
  }

  for (const { node } of walkSnapshot(snapshot.root)) {
    if (node.id === id) {
      return node;
    }
  }

  return null;
}

/** A copy with new ids all through (for a duplicate): what the nodes hold stays, what they are known by does not. */
export function withNewIds(node: NodeSnapshot): NodeSnapshot {
  return {
    ...node,
    id: newNodeId(),
    attributes: node.attributes.map(attribute => ({ ...attribute })),
    comments: node.comments && { before: [...node.comments.before], after: [...node.comments.after], inside: [...node.comments.inside] },
    children: node.children.map(withNewIds)
  };
}

/** Whether two snapshots describe the same query. Ids, expansion and selection are not part of the query. */
export function sameQuery(a: NodeSnapshot, b: NodeSnapshot): boolean {
  return a.nodeName === b.nodeName
    && !!a.disabled === !!b.disabled
    && sameAttributes(a, b)
    && sameComments(a, b)
    && a.children.length === b.children.length
    && a.children.every((child, index) => sameQuery(child, b.children[index]));
}

function sameAttributes(a: NodeSnapshot, b: NodeSnapshot): boolean {
  return a.attributes.length === b.attributes.length
    && a.attributes.every((attribute, index) => attribute.name === b.attributes[index].name && attribute.value === b.attributes[index].value);
}

function sameComments(a: NodeSnapshot, b: NodeSnapshot): boolean {
  const places = ['before', 'after', 'inside'] as const;
  return places.every(place => {
    const first = a.comments?.[place] ?? [];
    const second = b.comments?.[place] ?? [];
    return first.length === second.length && first.every((comment, index) => comment === second[index]);
  });
}

/** The same query with the expansion of the nodes taken from another snapshot, where the node is known there. */
export function withExpansionOf(node: NodeSnapshot, expansion: ReadonlyMap<string, boolean>): NodeSnapshot {
  return {
    ...node,
    isExpanded: expansion.get(node.id) ?? node.isExpanded,
    children: node.children.map(child => withExpansionOf(child, expansion))
  };
}

export function expansionOf(snapshot: QuerySnapshot): Map<string, boolean> {
  return new Map([...walkSnapshot(snapshot.root)].map(({ node }) => [node.id, node.isExpanded]));
}

/**
 * The attribute that is the only difference between two snapshots of the same shape, as "node id|attribute name".
 * Null when more than one thing differs, or the shape does. The history merges typing into one step with it.
 */
export function singleAttributeChange(before: QuerySnapshot, after: QuerySnapshot): string | null {
  const first = [...walkSnapshot(before.root)].map(entry => entry.node);
  const second = [...walkSnapshot(after.root)].map(entry => entry.node);

  if (first.length !== second.length) {
    return null;
  }

  const changed: string[] = [];

  for (let index = 0; index < first.length; index++) {
    const a = first[index];
    const b = second[index];

    if (a.id !== b.id || a.nodeName !== b.nodeName || !!a.disabled !== !!b.disabled || !sameComments(a, b)) {
      return null;
    }

    const names = new Set([...a.attributes, ...b.attributes].map(attribute => attribute.name));

    for (const name of names) {
      if (a.attributes.find(attribute => attribute.name === name)?.value !== b.attributes.find(attribute => attribute.name === name)?.value) {
        changed.push(`${a.id}|${name}`);
      }
    }
  }

  return changed.length === 1 ? changed[0] : null;
}

/**
 * The node the user should be on after the query went from `from` to `to`: the first node that came back or changed;
 * for nodes that are only gone, the place they left; otherwise the node the snapshot remembers.
 */
export function nodeToSelect(from: QuerySnapshot, to: QuerySnapshot): string | null {
  const known = new Map([...walkSnapshot(from.root)].map(({ node, parent }) => [node.id, { node, parent }]));
  const shared = [...known.keys()].filter(id => id !== from.root.id && !!findInSnapshot(to, id));

  // Parse builds every node anew: nothing tells the nodes of the two queries apart
  if (shared.length === 0 && from.root.id !== to.root.id) {
    return findInSnapshot(to, to.selectedId) ? to.selectedId : to.root.id;
  }

  const entries = [...walkSnapshot(to.root)];
  const created = entries.find(({ node }) => !known.has(node.id));

  if (created) {
    return created.node.id;
  }

  const changed = entries.find(({ node }) => {
    const before = known.get(node.id)?.node;
    return before && (before.nodeName !== node.nodeName || !!before.disabled !== !!node.disabled || !sameAttributes(before, node) || !sameComments(before, node));
  });

  if (changed) {
    return changed.node.id;
  }

  const toIds = new Set(entries.map(({ node }) => node.id));
  const gone = [...known.values()].find(({ node }) => !toIds.has(node.id));

  if (gone?.parent) {
    return gone.parent.children.length > 0
      ? nearestSurvivor(gone.parent, gone.node, toIds) ?? gone.parent.id
      : gone.parent.id;
  }

  return findInSnapshot(to, to.selectedId) ? to.selectedId : to.root.id;
}

/** The previous sibling of the node that left, or its parent: what was beside it and is still there. */
function nearestSurvivor(parent: NodeSnapshot, left: NodeSnapshot, toIds: Set<string>): string | null {
  const index = parent.children.indexOf(left);
  const survivor = parent.children.slice(0, index).reverse().find(sibling => toIds.has(sibling.id));
  return survivor?.id ?? (toIds.has(parent.id) ? parent.id : null);
}

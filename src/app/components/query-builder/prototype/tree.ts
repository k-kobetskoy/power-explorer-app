// PER-236 prototype. Not product code.
import { NodeTag, findAttributeType } from '../models/node-types';
import { NodeComments } from '../models/query-node';

export interface ModelAttribute {
  readonly name: string;
  readonly value: string;
}

export interface ModelNode {
  readonly id: string;
  readonly tag: NodeTag;
  readonly attributes: readonly ModelAttribute[];
  readonly children: readonly ModelNode[];
  readonly comments?: NodeComments;
  readonly disabled?: true;
}

export interface TreeIndex {
  readonly byId: ReadonlyMap<string, ModelNode>;
  readonly parentOf: ReadonlyMap<string, ModelNode>;
  /** Nodes that are part of the query, in document order: turned-off subtrees are left out. */
  readonly active: readonly ModelNode[];
  readonly links: readonly ModelNode[];
  readonly main: ModelNode | null;
}

const indexes = new WeakMap<ModelNode, TreeIndex>();

export function indexOf(root: ModelNode): TreeIndex {
  let index = indexes.get(root);
  if (!index) {
    index = buildIndex(root);
    indexes.set(root, index);
  }
  return index;
}

export function buildIndex(root: ModelNode): TreeIndex {
  const byId = new Map<string, ModelNode>();
  const parentOf = new Map<string, ModelNode>();
  const active: ModelNode[] = [];
  const links: ModelNode[] = [];
  const visit = (node: ModelNode, off: boolean) => {
    byId.set(node.id, node);
    const isOff = off || !!node.disabled;
    if (!isOff) {
      active.push(node);
      if (node.tag === 'link-entity') links.push(node);
    }
    for (const child of node.children) {
      parentOf.set(child.id, node);
      visit(child, isOff);
    }
  };
  visit(root, false);
  return { byId, parentOf, active, links, main: root.children.find(child => child.tag === 'entity') ?? null };
}

export function valueOf(node: ModelNode | null | undefined, name: string): string | undefined {
  return node?.attributes.find(attribute => attribute.name === name)?.value;
}

/** Path copy: only the node and its ancestors become new objects. */
export function updateNode(root: ModelNode, id: string, change: (node: ModelNode) => ModelNode): ModelNode {
  const { byId, parentOf } = indexOf(root);
  let previous = byId.get(id);
  if (!previous) return root;
  let next = change(previous);
  if (next === previous) return root;

  for (let parent = parentOf.get(previous.id); parent; parent = parentOf.get(previous.id)) {
    const before: ModelNode = previous;
    const after: ModelNode = next;
    next = { ...parent, children: parent.children.map(child => child === before ? after : child) };
    previous = parent;
  }
  return next;
}

export function withAttribute(node: ModelNode, name: string, value: string): ModelNode {
  const existing = node.attributes.find(attribute => attribute.name === name);
  if (existing) {
    if (existing.value === value) return node;
    return { ...node, attributes: node.attributes.map(attribute => attribute === existing ? { name, value } : attribute) };
  }
  const order = attributeOrder(node.tag, name);
  const at = node.attributes.findIndex(attribute => attributeOrder(node.tag, attribute.name) > order);
  const attributes = [...node.attributes];
  attributes.splice(at < 0 ? attributes.length : at, 0, { name, value });
  return { ...node, attributes };
}

export function withoutAttribute(node: ModelNode, name: string): ModelNode {
  return valueOf(node, name) === undefined ? node : { ...node, attributes: node.attributes.filter(attribute => attribute.name !== name) };
}

function attributeOrder(tag: NodeTag, name: string): number {
  return findAttributeType(tag, name)?.order ?? 99;
}

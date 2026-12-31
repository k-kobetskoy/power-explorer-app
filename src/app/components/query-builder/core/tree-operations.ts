/**
 * The changes of a tree. Each returns a new tree that shares the unchanged subtrees with the old one, or the same
 * tree when nothing changes (also for an id that is not there). What a user action adds on top of the change,
 * such as the default operator of a new condition, is the business of the commands.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { canBeTurnedOff } from '../models/node-types';
import { IdSource, ModelAttribute, ModelNode, attributeOrder, sortedByType } from './model-node';
import { indexOf } from './tree-index';

/** New value per attribute name. `undefined` removes the attribute, an empty string keeps it empty. */
export type AttributeChanges = Readonly<Record<string, string | undefined>>;

/** Adds a node under a parent, after the last sibling that does not sort below it. */
export function insert(root: ModelNode, parentId: string, node: ModelNode): ModelNode {
  return insertAll(root, parentId, [node]);
}

/**
 * The same for several nodes, which keep their order. One change of the tree, so a long list costs one pass.
 * The nodes of the type of the child `afterId` go right after it.
 */
export function insertAll(root: ModelNode, parentId: string, nodes: readonly ModelNode[], afterId?: string): ModelNode {
  if (!nodes.length) return root;

  return updateNode(root, parentId, parent => {
    const children = [...parent.children];
    const at = children.findIndex(child => child.id === afterId);
    const beside = at < 0 ? [] : nodes.filter(node => node.tag === children[at].tag);
    children.splice(at + 1, 0, ...beside);
    return { ...parent, children: sortedByType([...children, ...nodes.filter(node => !beside.includes(node))]) };
  });
}

/** Removes the nodes with their subtrees. The root stays. */
export function remove(root: ModelNode, ids: readonly string[]): ModelNode {
  const { byId } = indexOf(root);
  const gone = new Set(ids.filter(id => id !== root.id && byId.has(id)));
  if (gone.size === 0) return root;

  const prune = (node: ModelNode): ModelNode => {
    const children = node.children.filter(child => !gone.has(child.id)).map(prune);
    return sameItems(children, node.children) ? node : { ...node, children };
  };

  return prune(root);
}

/** The sibling of the same tag that a move would swap the node with, or null. */
export function moveTarget(root: ModelNode, id: string, offset: -1 | 1): ModelNode | null {
  const { byId, parentOf } = indexOf(root);
  const node = byId.get(id);
  const parent = parentOf.get(id);
  if (!node || !parent) return null;

  const sameTag = parent.children.filter(child => child.tag === node.tag);
  return sameTag[sameTag.indexOf(node) + offset] ?? null;
}

/** Moves the node one place up or down among the siblings of its tag. */
export function move(root: ModelNode, id: string, offset: -1 | 1): ModelNode {
  const target = moveTarget(root, id, offset);
  if (!target) return root;

  const { byId, parentOf } = indexOf(root);
  const node = byId.get(id)!;

  return updateNode(root, parentOf.get(id)!.id, parent => ({
    ...parent,
    children: parent.children.map(child => child === node ? target : child === target ? node : child)
  }));
}

/** Everything but the fetch, the entity and a value can be copied: a copy of those would not be a valid query. */
export function canDuplicate(root: ModelNode, id: string): boolean {
  const { byId, parentOf } = indexOf(root);
  const tag = byId.get(id)?.tag;
  return parentOf.has(id) && tag !== 'entity' && tag !== 'value';
}

/** Puts a copy of the subtree, with new ids, right after the node, when the node can be copied. */
export function duplicate(root: ModelNode, id: string, newId: IdSource): ModelNode {
  if (!canDuplicate(root, id)) return root;

  const { byId, parentOf } = indexOf(root);
  const node = byId.get(id)!;

  return updateNode(root, parentOf.get(id)!.id, current => {
    const children = [...current.children];
    children.splice(children.indexOf(node) + 1, 0, withNewIds(node, newId));
    return { ...current, children };
  });
}

/** Puts `wrapper` where the node is and the node under it (a link-entity above a link-entity). */
export function wrap(root: ModelNode, id: string, wrapper: ModelNode): ModelNode {
  const { byId, parentOf } = indexOf(root);
  const node = byId.get(id);
  const parent = parentOf.get(id);
  if (!node || !parent) return root;

  const wrapped: ModelNode = { ...wrapper, children: sortedByType([...wrapper.children, node]) };

  return updateNode(root, parent.id, current => ({
    ...current,
    children: sortedByType(current.children.map(child => child === node ? wrapped : child))
  }));
}

export function setAttributes(root: ModelNode, id: string, changes: AttributeChanges): ModelNode {
  return updateNode(root, id, node => {
    let attributes = node.attributes;

    for (const [name, value] of Object.entries(changes)) {
      attributes = value === undefined ? without(attributes, name) : withValue(node, attributes, name, value);
    }

    return attributes === node.attributes ? node : { ...node, attributes };
  });
}

/** Writes the alias the app gives a link-entity, or takes it away when empty. */
export function setAutoAlias(root: ModelNode, id: string, alias: string): ModelNode {
  return updateNode(root, id, node => {
    const attributes = alias
      ? withValue(node, node.attributes, AttributeNames.linkAlias, alias)
      : without(node.attributes, AttributeNames.linkAlias);
    return { ...node, attributes, autoAlias: alias };
  });
}

/** Turns a node and its subtree off or on. Not for the fetch, the entity and a value. */
export function setDisabled(root: ModelNode, id: string, disabled: boolean): ModelNode {
  return updateNode(root, id, node => {
    if (node === root || !canBeTurnedOff(node.tag) || !!node.disabled === disabled) return node;

    const changed: { -readonly [Key in keyof ModelNode]: ModelNode[Key] } = { ...node };
    if (disabled) changed.disabled = true;
    else delete changed.disabled;
    return changed;
  });
}

/** Path copy: only the changed node and its ancestors become new objects. */
function updateNode(root: ModelNode, id: string, change: (node: ModelNode) => ModelNode): ModelNode {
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

function withNewIds(node: ModelNode, newId: IdSource): ModelNode {
  return { ...node, id: newId(), children: node.children.map(child => withNewIds(child, newId)) };
}

function without(attributes: readonly ModelAttribute[], name: string): readonly ModelAttribute[] {
  return attributes.some(attribute => attribute.name === name)
    ? attributes.filter(attribute => attribute.name !== name)
    : attributes;
}

function withValue(node: ModelNode, attributes: readonly ModelAttribute[], name: string, value: string): readonly ModelAttribute[] {
  const existing = attributes.find(attribute => attribute.name === name);
  if (existing) {
    return existing.value === value ? attributes : attributes.map(attribute => attribute === existing ? { name, value } : attribute);
  }

  const order = attributeOrder(node.tag, name);
  const at = attributes.findIndex(attribute => attributeOrder(node.tag, attribute.name) > order);
  const next = [...attributes];
  next.splice(at < 0 ? next.length : at, 0, { name, value });
  return next;
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

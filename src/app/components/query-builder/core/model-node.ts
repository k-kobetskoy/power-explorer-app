/**
 * The query as plain readonly data. The contract: the doc "New query model: contract (PER-7)".
 * Attributes are in registry order and children in type order: createNode and the tree operations keep that.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { NODE_TYPES, NodeTag, findAttributeType } from '../models/node-types';

export interface ModelAttribute {
  readonly name: string;
  readonly value: string;
}

/**
 * XML comments of an element, as written between `<!--` and `-->`. `before` and `after` are the comments next to
 * the element, `inside` the ones after its last child (or in an element without children).
 */
export interface ModelComments {
  readonly before: readonly string[];
  readonly after: readonly string[];
  readonly inside: readonly string[];
}

export interface ModelNode {
  readonly id: string;
  readonly tag: NodeTag;
  readonly attributes: readonly ModelAttribute[];
  readonly children: readonly ModelNode[];
  readonly comments?: ModelComments;
  readonly disabled?: true;
  /**
   * Set on a link-entity made in the form: the alias the app gave it, empty when it gave none. An alias that differs
   * is the user's. It is not part of the query, so a query read from text has none.
   */
  readonly autoAlias?: string;
}

/** Gives an id that no node has yet. Passed in, so that ids are stable in tests. */
export type IdSource = () => string;

export interface NodeContent {
  attributes?: readonly ModelAttribute[];
  children?: readonly ModelNode[];
  comments?: ModelComments;
  disabled?: boolean;
  autoAlias?: string;
}

export function createNode(id: string, tag: NodeTag, content: NodeContent = {}): ModelNode {
  return {
    id,
    tag,
    attributes: [...(content.attributes ?? [])].sort((a, b) => attributeOrder(tag, a.name) - attributeOrder(tag, b.name)),
    children: sortedByType(content.children ?? []),
    ...(content.comments && { comments: content.comments }),
    ...(content.disabled && { disabled: true as const }),
    ...(content.autoAlias !== undefined && { autoAlias: content.autoAlias })
  };
}

/** Attributes the registry gives no order, and unknown ones, come last and keep the order they were added in. */
export function attributeOrder(tag: NodeTag, name: string): number {
  return findAttributeType(tag, name)?.order ?? 99;
}

export function typeOrder(node: ModelNode): number {
  return NODE_TYPES[node.tag].order;
}

/** Stable: nodes of one type keep their order. */
export function sortedByType(nodes: readonly ModelNode[]): ModelNode[] {
  return [...nodes].sort((a, b) => typeOrder(a) - typeOrder(b));
}

export function attributeValue(node: ModelNode, name: string): string | undefined {
  return node.attributes.find(attribute => attribute.name === name)?.value;
}

/** Whether an entity or a link-entity has a `name` attribute, empty or not. */
export function hasName(node: ModelNode | undefined): boolean {
  return !!node && attributeValue(node, AttributeNames.entityName) !== undefined;
}

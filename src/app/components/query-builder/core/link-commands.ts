/**
 * Commands of a link-entity and of an N:N pair: the intersect link with the link to the target under it.
 * Which relationship a link is on comes from metadata, so it is an argument.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { BuilderState, Command, CommandResult, changeState, nodeOf, removeNodes } from './command';
import { withAttributes } from './field-commands';
import { IdSource, ModelNode, attributeValue, createNode } from './model-node';
import { insert, wrap } from './tree-operations';

/** The name, from and to of one link-entity. */
export interface LinkJoin {
  readonly entity: string;
  readonly from: string;
  readonly to: string;
}

/** The two links of an N:N relationship. */
export interface PairJoin {
  readonly intersect: LinkJoin;
  readonly target: LinkJoin;
}

/** `pairTarget`: given when the link is the intersect link of an N:N pair, which it then stops being. */
export interface LeavePair {
  readonly pairTarget?: LinkJoin;
}

/** Attributes the form fills by itself: a link with nothing else holds nothing the user typed. */
const FILLED_BY_THE_FORM: readonly string[] = [
  AttributeNames.linkEntity, AttributeNames.linkFromAttribute, AttributeNames.linkToAttribute, AttributeNames.linkType
];

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const value = (node: ModelNode, name: string) => attributeValue(node, name) ?? '';

function joinAttributes({ entity, from, to }: LinkJoin) {
  return { [AttributeNames.linkEntity]: entity, [AttributeNames.linkFromAttribute]: from, [AttributeNames.linkToAttribute]: to };
}

/** The link to the target of an N:N pair under its intersect link. */
export function findTargetLink(intersect: ModelNode, target: LinkJoin): ModelNode | undefined {
  return intersect.children.find(child => child.tag === 'link-entity'
    && same(value(child, AttributeNames.linkEntity), target.entity)
    && same(value(child, AttributeNames.linkFromAttribute), target.from)
    && same(value(child, AttributeNames.linkToAttribute), target.to));
}

/** A link that can go without losing anything: no nodes under it and no attribute but the ones the form fills. */
export function isEmptyLink(node: ModelNode): boolean {
  return !node.children.length && !node.attributes.some(attribute => !FILLED_BY_THE_FORM.includes(attribute.name) && !!attribute.value);
}

/** Intersect goes, and the link to the target when it is empty. */
function dissolvePair(state: BuilderState, id: string, pairTarget: LinkJoin): BuilderState {
  const node = nodeOf(state, id);
  if (!node) return state;

  const target = findTargetLink(node, pairTarget);
  const next = withAttributes(state, id, { [AttributeNames.linkIntersect]: undefined });
  return target && isEmptyLink(target) ? removeNodes(next, [target.id]) : next;
}

/**
 * A new name clears From and To, which belonged to the entity before, and dissolves the pair. The same name in
 * another case is only written.
 */
export const setLinkEntity = (id: string, name: string, { pairTarget }: LeavePair = {}): Command => state => {
  const node = nodeOf(state, id);
  if (!node) return { state };

  const current = value(node, AttributeNames.linkEntity);
  if (name === current) return { state };
  if (same(name, current)) return { state: withAttributes(state, id, { [AttributeNames.linkEntity]: name }) };

  const next = pairTarget ? dissolvePair(state, id, pairTarget) : state;
  return {
    state: withAttributes(next, id, {
      ...(value(node, AttributeNames.linkFromAttribute) && { [AttributeNames.linkFromAttribute]: '' }),
      ...(value(node, AttributeNames.linkToAttribute) && { [AttributeNames.linkToAttribute]: '' }),
      [AttributeNames.linkEntity]: name
    })
  };
};

/** A 1:N, N:1 or second-half relationship: name, From and To together. */
export const pickRelation = (id: string, join: LinkJoin, { pairTarget }: LeavePair = {}): Command => state => {
  const next = pairTarget ? dissolvePair(state, id, pairTarget) : state;
  return { state: withAttributes(next, id, joinAttributes(join)) };
};

/**
 * The link becomes the target and an intersect link goes above it, so what hangs under the link stays where it is.
 * The link type and Intersect belong to the intersect link; only `outer` goes on to the target.
 */
export const pickManyToMany = (id: string, { intersect, target }: PairJoin): Command => (state, newId) => {
  const node = nodeOf(state, id);
  if (!node) return { state };

  const linkType = value(node, AttributeNames.linkType);
  const attributes = { ...joinAttributes(intersect), [AttributeNames.linkIntersect]: 'true', ...(linkType && { [AttributeNames.linkType]: linkType }) };
  const intersectLink = createNode(newId(), 'link-entity', {
    attributes: Object.entries(attributes).map(([name, text]) => ({ name, value: text }))
  });
  const changed = withAttributes(state, id, {
    [AttributeNames.linkIntersect]: undefined,
    ...(linkType !== 'outer' && { [AttributeNames.linkType]: undefined }),
    ...joinAttributes(target)
  });

  return { state: changeState(changed, { tree: wrap(changed.tree, id, intersectLink) }) };
};

/** An intersect link moves to another pair, and the link to the target under it follows and is selected. */
export const changePair = (id: string, pair: PairJoin, previousTarget: LinkJoin): Command => (state, newId) => {
  if (!nodeOf(state, id)) return { state };

  const next = withAttributes(state, id, { ...joinAttributes(pair.intersect), [AttributeNames.linkIntersect]: 'true' });
  const targetLink = findTargetLink(nodeOf(next, id)!, previousTarget);
  if (!targetLink) return appendTargetLink(next, id, pair.target, newId);

  return { state: changeState(withAttributes(next, targetLink.id, joinAttributes(pair.target)), { selectedId: targetLink.id }) };
};

export const addTargetLink = (id: string, target: LinkJoin): Command => (state, newId) => appendTargetLink(state, id, target, newId);

/** A parent row without a pair stays in the result only when the link to the target is outer too. */
function appendTargetLink(state: BuilderState, intersectId: string, target: LinkJoin, newId: IdSource): CommandResult {
  const intersect = nodeOf(state, intersectId);
  if (!intersect) return { state };

  const attributes = { ...joinAttributes(target), ...(value(intersect, AttributeNames.linkType) === 'outer' && { [AttributeNames.linkType]: 'outer' }) };
  const link = createNode(newId(), 'link-entity', { attributes: Object.entries(attributes).map(([name, text]) => ({ name, value: text })) });

  return {
    state: changeState(state, { tree: insert(state.tree, intersectId, link), selectedId: link.id, expand: [intersectId] }),
    added: [link.id]
  };
}

/** Puts From and To back to the relationship the user left. */
export const restoreRelation = (id: string, { from, to }: Pick<LinkJoin, 'from' | 'to'>): Command => state =>
  ({ state: withAttributes(state, id, { [AttributeNames.linkFromAttribute]: from, [AttributeNames.linkToAttribute]: to }) });

/**
 * Commands of a link-entity and of an N:N pair: the intersect link with the link to the target under it.
 * Which relationship a link is on comes from metadata, so it is an argument.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { BuilderState, Command, CommandResult, changeState, nodeOf, removeNodes } from './command';
import { withAttributes } from './field-commands';
import { LinkAliasMode, linkAliasFor } from './link-alias';
import { isFilteringLink } from './link-place';
import { IdSource, ModelAttribute, ModelNode, attributeValue, createNode } from './model-node';
import { insert, setAutoAlias, wrap } from './tree-operations';
import { TreeIndex, indexOf } from './tree-index';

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

export interface PickOptions {
  /** Given when the link is the intersect link of an N:N pair, which it then stops being. */
  readonly pairTarget?: LinkJoin;
  /** The setting "Alias of a new link". */
  readonly aliasMode?: LinkAliasMode;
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
  const filledByTheForm = ({ name, value: text }: ModelAttribute) =>
    FILLED_BY_THE_FORM.includes(name) || (name === AttributeNames.linkAlias && text === node.autoAlias);
  return !node.children.length && !node.attributes.some(attribute => !filledByTheForm(attribute) && !!attribute.value);
}

/**
 * The names a new alias must not take: the main entity, the other aliases, and what Dataverse calls a link without
 * one, which is its table and its place among all link-entities that are sent.
 */
function takenNames(index: TreeIndex, linkId: string): string[] {
  const names = index.main ? [value(index.main, AttributeNames.entityName)] : [];
  let place = 0;
  for (const node of index.nodes) {
    if (node.tag !== 'link-entity') continue;
    const sent = !index.off.has(node.id);
    if (sent) place++;
    if (node.id === linkId) continue;

    const alias = value(node, AttributeNames.linkAlias);
    if (alias) names.push(alias);
    else if (sent) names.push(`${value(node, AttributeNames.linkEntity)}${place}`);
  }
  return names;
}

function returnsNoColumns(index: TreeIndex, linkId: string): boolean {
  if (isFilteringLink(index, linkId)) return true;
  for (let node = index.byId.get(linkId); node?.tag === 'link-entity'; node = index.parentOf.get(node.id)) {
    if (['exists', 'in'].includes(value(node, AttributeNames.linkType).trim())) return true;
  }
  return false;
}

/** For a link that just got another table. An alias the user typed or erased stays. */
function withAliasOfTable(state: BuilderState, linkId: string, mode: LinkAliasMode): BuilderState {
  const index = indexOf(state.tree);
  const node = index.byId.get(linkId);
  if (!node || node.autoAlias === undefined) return state;

  const current = value(node, AttributeNames.linkAlias);
  if (current !== node.autoAlias) return state;

  const named = !isFetchXmlTrue(value(node, AttributeNames.linkIntersect)) && !returnsNoColumns(index, linkId);
  const next = named ? linkAliasFor(value(node, AttributeNames.linkEntity), mode, takenNames(index, linkId)) : '';
  return next === current ? state : changeState(state, { tree: setAutoAlias(state.tree, linkId, next) });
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
export const setLinkEntity = (id: string, name: string, { pairTarget, aliasMode = 'none' }: PickOptions = {}): Command => state => {
  const node = nodeOf(state, id);
  if (!node) return { state };

  const current = value(node, AttributeNames.linkEntity);
  if (name === current) return { state };
  if (same(name, current)) return { state: withAttributes(state, id, { [AttributeNames.linkEntity]: name }) };

  const next = pairTarget ? dissolvePair(state, id, pairTarget) : state;
  const renamed = withAttributes(next, id, {
    ...(value(node, AttributeNames.linkFromAttribute) && { [AttributeNames.linkFromAttribute]: '' }),
    ...(value(node, AttributeNames.linkToAttribute) && { [AttributeNames.linkToAttribute]: '' }),
    [AttributeNames.linkEntity]: name
  });
  return { state: withAliasOfTable(renamed, id, aliasMode) };
};

/** A 1:N, N:1 or second-half relationship: name, From and To together. */
export const pickRelation = (id: string, join: LinkJoin, { pairTarget, aliasMode = 'none' }: PickOptions = {}): Command => state => {
  const node = nodeOf(state, id);
  if (!node) return { state };

  const next = pairTarget ? dissolvePair(state, id, pairTarget) : state;
  const joined = withAttributes(next, id, joinAttributes(join));
  return { state: same(join.entity, value(node, AttributeNames.linkEntity)) ? joined : withAliasOfTable(joined, id, aliasMode) };
};

/**
 * The link becomes the target and an intersect link goes above it, so what hangs under the link stays where it is.
 * The link type and Intersect belong to the intersect link; only `outer` goes on to the target.
 */
export const pickManyToMany = (id: string, { intersect, target }: PairJoin, aliasMode: LinkAliasMode = 'none'): Command => (state, newId) => {
  const node = nodeOf(state, id);
  if (!node) return { state };

  const linkType = value(node, AttributeNames.linkType);
  const attributes = { ...joinAttributes(intersect), [AttributeNames.linkIntersect]: 'true', ...(linkType && { [AttributeNames.linkType]: linkType }) };
  const intersectLink = createNode(newId(), 'link-entity', {
    attributes: Object.entries(attributes).map(([name, text]) => ({ name, value: text })),
    autoAlias: ''
  });
  const changed = withAttributes(state, id, {
    [AttributeNames.linkIntersect]: undefined,
    ...(linkType !== 'outer' && { [AttributeNames.linkType]: undefined }),
    ...joinAttributes(target)
  });

  const wrapped = changeState(changed, { tree: wrap(changed.tree, id, intersectLink) });
  return { state: same(target.entity, value(node, AttributeNames.linkEntity)) ? wrapped : withAliasOfTable(wrapped, id, aliasMode) };
};

/** An intersect link moves to another pair, and the link to the target under it follows and is selected. */
export const changePair = (id: string, pair: PairJoin, previousTarget: LinkJoin, aliasMode: LinkAliasMode = 'none'): Command => (state, newId) => {
  if (!nodeOf(state, id)) return { state };

  const next = withAttributes(state, id, { ...joinAttributes(pair.intersect), [AttributeNames.linkIntersect]: 'true' });
  const targetLink = findTargetLink(nodeOf(next, id)!, previousTarget);
  if (!targetLink) return appendTargetLink(next, id, pair.target, newId, aliasMode);

  const joined = withAttributes(next, targetLink.id, joinAttributes(pair.target));
  const renamed = same(pair.target.entity, value(targetLink, AttributeNames.linkEntity))
    ? joined : withAliasOfTable(joined, targetLink.id, aliasMode);
  return { state: changeState(renamed, { selectedId: targetLink.id }) };
};

export const addTargetLink = (id: string, target: LinkJoin, aliasMode: LinkAliasMode = 'none'): Command =>
  (state, newId) => appendTargetLink(state, id, target, newId, aliasMode);

/** A parent row without a pair stays in the result only when the link to the target is outer too. */
function appendTargetLink(
  state: BuilderState, intersectId: string, target: LinkJoin, newId: IdSource, aliasMode: LinkAliasMode
): CommandResult {
  const intersect = nodeOf(state, intersectId);
  if (!intersect) return { state };

  const attributes = { ...joinAttributes(target), ...(value(intersect, AttributeNames.linkType) === 'outer' && { [AttributeNames.linkType]: 'outer' }) };
  const link = createNode(newId(), 'link-entity', {
    attributes: Object.entries(attributes).map(([name, text]) => ({ name, value: text })),
    autoAlias: ''
  });
  const inserted = changeState(state, { tree: insert(state.tree, intersectId, link), selectedId: link.id, expand: [intersectId] });

  return { state: withAliasOfTable(inserted, link.id, aliasMode), added: [link.id] };
}

/** Puts From and To back to the relationship the user left. */
export const restoreRelation = (id: string, { from, to }: Pick<LinkJoin, 'from' | 'to'>): Command => state =>
  ({ state: withAttributes(state, id, { [AttributeNames.linkFromAttribute]: from, [AttributeNames.linkToAttribute]: to }) });

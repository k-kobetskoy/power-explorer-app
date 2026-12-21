import { activeNodes, isOff } from '../../../../models/active-nodes';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { isFilteringLink } from '../../../../models/filtering-link';
import { QueryNode } from '../../../../models/query-node';

/** An order cannot sort by a column of a link of these types: Dataverse answers with an SQL error. */
const NO_ORDER_LINK_TYPES: readonly string[] = ['exists', 'in', 'matchfirstrowusingcrossapply'];

const linkName = (link: QueryNode): string => link.findAttribute(AttributeNames.linkEntity)?.value$.value ?? '';
const linkAlias = (link: QueryNode): string => link.findAttribute(AttributeNames.linkAlias)?.value$.value ?? '';
const nameOf = (entity: QueryNode): string => entity.findAttribute(AttributeNames.entityName)?.value$.value ?? '';

/** Whether the node sits in a link-entity, so that Dataverse rejects its `entityname`. */
export function isInsideLink(node: QueryNode): boolean {
  return node.getParentEntity()?.nodeName === QueryNodeData.Link.NodeName;
}

/**
 * The link-entities, in tree order, that the `entityname` of a condition or an order may refer to. A link that only
 * filters the parent rows cannot be referred to, and neither can some link types in an order (checked in the sandbox).
 */
export function linksNamedBy(node: QueryNode): QueryNode[] {
  const links: QueryNode[] = [];
  for (const candidate of activeNodes(node.getRootNode())) {
    if (candidate.nodeName !== QueryNodeData.Link.NodeName || isFilteringLink(candidate)) {
      continue;
    }
    const type = candidate.findAttribute(AttributeNames.linkType)?.value$.value?.trim() ?? '';
    if (node.tagName === QueryNodeData.Order.TagName && NO_ORDER_LINK_TYPES.includes(type)) {
      continue;
    }
    links.push(candidate);
  }
  return links;
}

/** The name of the main entity, or '' while it has none. */
export function mainEntityName(node: QueryNode): string {
  const entity = node.getRootNode()?.next;
  return entity?.nodeName === QueryNodeData.Entity.NodeName ? nameOf(entity) : '';
}

/**
 * The entity the `entityname` of a condition or an order refers to, or null when the tree has none.
 * The link-entity with that alias comes first, or with that name when it has no alias. Dataverse also runs an
 * `entityname` that is the name of the main entity, or of a link-entity that has an alias: they come next.
 * The comparison is case-sensitive: Dataverse answers "not found" for another case.
 */
export function findEntityNamedBy(node: QueryNode, entityName: string): QueryNode | null {
  const links = linksNamedBy(node);
  const byAlias = links.find(link => linkAlias(link) ? linkAlias(link) === entityName : linkName(link) === entityName);
  if (byAlias) {
    return byAlias;
  }

  const main = node.getRootNode()?.next;
  const entities = main?.nodeName === QueryNodeData.Entity.NodeName ? [main, ...links] : links;
  return entities.find(entity => nameOf(entity) === entityName) ?? null;
}

/**
 * Why Dataverse cannot tell which entity an `entityname` means, or null. A name that is not an alias is ambiguous when
 * two link-entities have it, or when the main entity and a link-entity have it (checked in the sandbox).
 * An alias is never ambiguous here: duplicate aliases have their own error.
 */
export function entityNameAmbiguity(node: QueryNode, entityName: string): string | null {
  const links = linksNamedBy(node);
  if (links.some(link => linkAlias(link) === entityName)) {
    return null;
  }

  const sameName = links.filter(link => linkName(link) === entityName);
  if (sameName.length > 1) {
    return `More than one link-entity is named '${entityName}'. Use the alias of one of them.`;
  }
  if (sameName.length === 1 && mainEntityName(node) === entityName) {
    return `'${entityName}' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or use the alias of the link-entity.`;
  }
  return null;
}

/** The error of the `entityname` of a condition or an order, or null when Dataverse accepts it. */
export function entityNameProblem(node: QueryNode, entityName: string): string | null {
  if (!entityName) {
    return null;
  }
  if (isInsideLink(node)) {
    return `${node.tagName === QueryNodeData.Order.TagName ? 'An order' : 'A condition'} inside a link-entity cannot use entityname. Clear Entity.`;
  }
  if (!findEntityNamedBy(node, entityName)) {
    return namesTurnedOffLink(node, entityName)
      ? `The link-entity '${entityName}' is turned off. Turn it on, or clear Entity.`
      : `No link-entity with alias or name '${entityName}'.`;
  }
  return entityNameAmbiguity(node, entityName);
}

function namesTurnedOffLink(node: QueryNode, entityName: string): boolean {
  for (let candidate = node.getRootNode(); candidate; candidate = candidate.next) {
    if (candidate.nodeName === QueryNodeData.Link.NodeName && isOff(candidate)
      && (linkAlias(candidate) ? linkAlias(candidate) === entityName : linkName(candidate) === entityName)) {
      return true;
    }
  }
  return false;
}

import { AttributeNames } from '../../../../models/constants/attribute-names';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { QueryNode } from '../../../../models/query-node';
import { isInsideLink, linksNamedBy } from './column-owner';
import { findOwner } from './column-owner-state';

const textOf = (node: QueryNode, attributeName: string): string => node.findAttribute(attributeName)?.value$.value ?? '';

export const aliasOfLink = (link: QueryNode): string => textOf(link, AttributeNames.linkAlias);

export const tableOfLink = (link: QueryNode): string => textOf(link, AttributeNames.linkEntity);

/** The link-entities that contain the node, the nearest first. */
function containingLinks(node: QueryNode): QueryNode[] {
  const links: QueryNode[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.nodeName === QueryNodeData.Link.NodeName) {
      links.push(parent);
    }
  }
  return links;
}

/**
 * The link-entities `alias.column` can name from the condition (checked in the sandbox). A condition outside the links sees
 * every link-entity with an alias, except a link that only filters. A condition inside a link sees that link and the links around it.
 * A link beside it or below it is not found.
 */
function reachableLinks(node: QueryNode): QueryNode[] {
  return isInsideLink(node) ? containingLinks(node).reverse() : linksNamedBy(node);
}

/** The link-entities `valueof` can name with their alias, in tree order. */
export function comparableLinks(node: QueryNode): QueryNode[] {
  return reachableLinks(node).filter(link => aliasOfLink(link));
}

/** The link-entities `valueof` could reach, but cannot name because they have no alias. */
export function linksWithoutAlias(node: QueryNode): QueryNode[] {
  return reachableLinks(node).filter(link => !aliasOfLink(link) && tableOfLink(link));
}

export function findLinkByAlias(node: QueryNode, alias: string): QueryNode | undefined {
  return comparableLinks(node).find(link => aliasOfLink(link) === alias);
}

/** Whether a link-entity with this alias is in the query, though the condition cannot reach it. */
export function hasUnreachableLink(node: QueryNode, alias: string): boolean {
  const reachable = new Set(reachableLinks(node));
  for (let candidate: QueryNode | null | undefined = node.getRootNode(); candidate; candidate = candidate.next) {
    if (candidate.nodeName === QueryNodeData.Link.NodeName && aliasOfLink(candidate) === alias && !reachable.has(candidate)) {
      return true;
    }
  }
  return false;
}

/** The main entity of the query, which `valueof` names with its table name: `account.name`. */
export function mainEntityNode(node: QueryNode): QueryNode | null {
  const entity = node.getRootNode()?.next;
  return entity?.nodeName === QueryNodeData.Entity.NodeName ? entity : null;
}

export const mainEntityName = (node: QueryNode): string => {
  const entity = mainEntityNode(node);
  return entity ? textOf(entity, AttributeNames.entityName) : '';
};

/** Whether the main entity is the table of the column of the condition. */
export function ownerIsMainEntity(node: QueryNode): boolean {
  return findOwner(node).entity === mainEntityNode(node);
}

/** The names that decide what `valueof` can name: a change of one asks for another check. */
export function referenceSignature(node: QueryNode): string[] {
  const names = [mainEntityName(node)];
  for (let candidate: QueryNode | null | undefined = node.getRootNode(); candidate; candidate = candidate.next) {
    if (candidate.nodeName === QueryNodeData.Link.NodeName) {
      names.push(`${aliasOfLink(candidate)}|${tableOfLink(candidate)}|${textOf(candidate, AttributeNames.linkType)}`);
    }
  }
  return names;
}

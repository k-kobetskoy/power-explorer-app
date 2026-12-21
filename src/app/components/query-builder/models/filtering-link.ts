import { AttributeNames } from './constants/attribute-names';
import { QueryNodeData } from './constants/query-node-data';
import { isFetchXmlTrue } from './fetch-xml-boolean';
import { LinkTypeOptions } from './constants/ui/link-type-options';
import { QueryNode } from './query-node';

/**
 * Link types that filter the parent rows by the rows of the link. Dataverse accepts them only in a link-entity
 * inside a filter, and directly under an entity (docs/research/2026-12-20-PER-70-link-types-by-parent-sandbox-checks.md).
 */
export const FILTER_LINK_TYPES: readonly string[] = ['any', 'not any', 'all', 'not all'];

/** The type a new link inside a filter gets. */
export const DEFAULT_FILTER_LINK_TYPE = 'any';

const FILTER_LINK_TYPES_TEXT = 'any, not any, all or not all';

/** Where a link-entity sits: the element right above it. */
export type LinkPlace = 'entity' | 'link-entity' | 'filter';

export function isFilterLinkType(type: string | null | undefined): boolean {
  return FILTER_LINK_TYPES.includes((type ?? '').trim());
}

export function linkPlaceOf(link: QueryNode): LinkPlace | null {
  const tag = link.parent?.tagName;
  return tag === QueryNodeData.Entity.TagName || tag === QueryNodeData.Link.TagName || tag === QueryNodeData.Filter.TagName ? tag as LinkPlace : null;
}

/** Whether the type works at that place. A type that is not a link type at all is not judged here. */
export function linkTypeFitsPlace(type: string, place: LinkPlace | null): boolean {
  if (!place || !LinkTypeOptions.includes(type)) return true;
  if (place === 'filter') return isFilterLinkType(type);
  if (place === 'link-entity') return !isFilterLinkType(type);
  return true;
}

/** What the rule needs to know about an element, so that it works on a query node and on a DOM element alike. */
export interface LinkSite {
  tag: string;
  /** The link-type, trimmed; empty when there is none. */
  linkType: string;
  parent: LinkSite | null;
}

/**
 * A link-entity that only filters the parent rows and returns no columns: it sits in a filter, or it is a direct child
 * of an entity with one of the four filter types, or it is nested in such a link at any depth.
 * A filter type under another link-entity does not make the link a filtering one: the type is the error there.
 */
export function isFilteringSite(site: LinkSite): boolean {
  if (site.tag !== QueryNodeData.Link.TagName) return false;

  const parent = site.parent;
  const parentTag = parent?.tag;
  if (parentTag === QueryNodeData.Filter.TagName) return true;
  if (parentTag === QueryNodeData.Entity.TagName) return isFilterLinkType(site.linkType);
  return parentTag === QueryNodeData.Link.TagName && parent !== null && isFilteringSite(parent);
}

export function isFilteringLink(node: QueryNode): boolean {
  return isFilteringSite(siteOf(node));
}

function siteOf(node: QueryNode): LinkSite {
  return { tag: node.tagName, linkType: typeOf(node), get parent() { return node.parent ? siteOf(node.parent) : null; } };
}

/** The error of the link type at the place of the link, or null when it fits or is not a link type at all. */
export function linkTypeError(link: QueryNode): string | null {
  const place = linkPlaceOf(link);
  const type = typeOf(link);

  if (place === 'filter' && !type) {
    return `A link inside a filter needs a type: ${FILTER_LINK_TYPES_TEXT}.`;
  }
  if (!type || linkTypeFitsPlace(type, place)) {
    return null;
  }
  return place === 'filter'
    ? `Link type '${type}' does not work inside a filter. Use ${FILTER_LINK_TYPES_TEXT}.`
    : `Link type '${type}' does not work under another link-entity. Pick another type, or add the link under a Filter.`;
}

/** The error of an Attribute, All Attributes or Order node in a filtering link, or null. */
export function columnInFilteringLinkError(node: QueryNode): string | null {
  const link = node.parent;
  if (!link || !isFilteringLink(link)) return null;

  const table = valueOf(link, AttributeNames.linkEntity);
  return `${node.nodeName} is not allowed here: ${table ? `the link to '${table}'` : 'this link'} only filters the parent rows.`;
}

/** The type that sits on the intersect link of an N:N pair, seen from the link under it. Null for any other link. */
export function pairTypeOf(link: QueryNode): { type: string; entity: string } | null {
  const intersect = link.parent;
  if (!intersect || intersect.tagName !== QueryNodeData.Link.TagName || !isFetchXmlTrue(valueOf(intersect, AttributeNames.linkIntersect))) {
    return null;
  }

  const type = typeOf(intersect);
  return isFilterLinkType(type) ? { type, entity: valueOf(intersect, AttributeNames.linkEntity) } : null;
}

function typeOf(link: QueryNode): string {
  return valueOf(link, AttributeNames.linkType);
}

function valueOf(node: QueryNode, attributeName: string): string {
  return (node.findAttribute(attributeName)?.value$.value ?? '').trim();
}

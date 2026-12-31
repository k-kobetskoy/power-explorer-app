import { QueryNodeData } from './constants/query-node-data';
import { LinkTypeOptions } from './constants/ui/link-type-options';

/**
 * Link types that filter the parent rows by the rows of the link. Dataverse accepts them only in a link-entity
 * inside a filter, and directly under an entity (docs/research/2026-12-20-PER-70-link-types-by-parent-sandbox-checks.md).
 */
export const FILTER_LINK_TYPES: readonly string[] = ['any', 'not any', 'all', 'not all'];

/** The type a new link inside a filter gets. */
export const DEFAULT_FILTER_LINK_TYPE = 'any';

/** Where a link-entity sits: the element right above it. */
export type LinkPlace = 'entity' | 'link-entity' | 'filter';

export function isFilterLinkType(type: string | null | undefined): boolean {
  return FILTER_LINK_TYPES.includes((type ?? '').trim());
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


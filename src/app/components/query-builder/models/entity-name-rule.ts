import { QueryNodeData } from './constants/query-node-data';
import { LinkSite, isFilteringSite } from './filtering-link';

/** An entity, a link-entity or any other element as the rule sees it, so that it works on query nodes and on editor text alike. */
export interface EntitySite extends LinkSite {
  /** The `name` attribute; empty when there is none. */
  name: string;
  /** The `alias` attribute; empty when there is none. */
  alias: string;
  parent: EntitySite | null;
}

/** Everything the rule needs to judge the `entityname` of one condition or order. */
export interface EntityNameScope {
  /** The condition or the order that holds the `entityname`. */
  holder: EntitySite;
  /** The main entity, or null while the query has none. */
  main: EntitySite | null;
  /** Every link-entity of the query, in document order. */
  links: readonly EntitySite[];
}

/** An order cannot sort by a column of a link of these types: Dataverse answers with an SQL error. */
const NO_ORDER_LINK_TYPES: readonly string[] = ['exists', 'in', 'matchfirstrowusingcrossapply'];

/** Whether the element sits in a link-entity, so that Dataverse rejects its `entityname`. */
export function isInsideLinkSite(site: EntitySite): boolean {
  for (let parent = site.parent; parent; parent = parent.parent) {
    if (parent.tag === QueryNodeData.Link.TagName) return true;
    if (parent.tag === QueryNodeData.Entity.TagName) return false;
  }
  return false;
}

/**
 * The link-entities, in document order, that the `entityname` of a condition or an order may refer to. A link that only
 * filters the parent rows cannot be referred to, and neither can some link types in an order (checked in the sandbox).
 */
export function linkSitesNamedBy(scope: EntityNameScope): EntitySite[] {
  const isOrder = scope.holder.tag === QueryNodeData.Order.TagName;
  return scope.links.filter(link => !isFilteringSite(link) && !(isOrder && NO_ORDER_LINK_TYPES.includes(link.linkType)));
}

/**
 * The entity the `entityname` of a condition or an order refers to, or null when the query has none.
 * The link-entity with that alias comes first, or with that name when it has no alias. Dataverse also runs an
 * `entityname` that is the name of the main entity, or of a link-entity that has an alias: they come next.
 * The comparison is case-sensitive: Dataverse answers "not found" for another case.
 */
export function findEntitySiteNamedBy(scope: EntityNameScope, entityName: string): EntitySite | null {
  const links = linkSitesNamedBy(scope);
  const byAlias = links.find(link => link.alias ? link.alias === entityName : link.name === entityName);
  if (byAlias) {
    return byAlias;
  }

  const entities = scope.main ? [scope.main, ...links] : links;
  return entities.find(entity => entity.name === entityName) ?? null;
}

/**
 * Why Dataverse cannot tell which entity an `entityname` means, or null. A name that is not an alias is ambiguous when
 * two link-entities have it, or when the main entity and a link-entity have it (checked in the sandbox).
 * An alias is never ambiguous here: duplicate aliases have their own error.
 */
export function entityNameSiteAmbiguity(scope: EntityNameScope, entityName: string): string | null {
  const links = linkSitesNamedBy(scope);
  if (links.some(link => link.alias === entityName)) {
    return null;
  }

  const sameName = links.filter(link => link.name === entityName);
  if (sameName.length > 1) {
    return `More than one link-entity is named '${entityName}'. Use the alias of one of them.`;
  }
  if (sameName.length === 1 && scope.main?.name === entityName) {
    return `'${entityName}' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or use the alias of the link-entity.`;
  }
  return null;
}

/** The error of the `entityname` of a condition or an order, or null when Dataverse accepts it. */
export function entityNameSiteProblem(scope: EntityNameScope, entityName: string): string | null {
  if (!entityName) {
    return null;
  }
  if (isInsideLinkSite(scope.holder)) {
    return `${scope.holder.tag === QueryNodeData.Order.TagName ? 'An order' : 'A condition'} inside a link-entity cannot use entityname. Clear Entity.`;
  }
  if (!findEntitySiteNamedBy(scope, entityName)) {
    return `No link-entity with alias or name '${entityName}'.`;
  }
  return entityNameSiteAmbiguity(scope, entityName);
}

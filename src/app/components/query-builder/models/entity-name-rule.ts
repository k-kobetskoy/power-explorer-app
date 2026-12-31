import { QueryNodeData } from './constants/query-node-data';
import { isFilteringSite } from './filtering-link';
import {
  AliasedSite, isInMainQuery, isUnderFilter, linkReadByCondition, linkReadByOrder, queriesOf, sharedAliasProblem, sharingAlias,
  subqueriesOf
} from './link-queries';

/** An entity, a link-entity or any other element as the rule sees it, so that it works on query nodes and on editor text alike. */
export interface EntitySite extends AliasedSite {
  /** The `name` attribute; empty when there is none. */
  name: string;
  parent: EntitySite | null;
}

/** Everything the rule needs to judge the `entityname` of one condition or order. */
export interface EntityNameScope {
  /** The condition or the order that holds the `entityname`. */
  holder: EntitySite;
  /** The main entity, or null while the query has none. */
  main: EntitySite | null;
  /** The link-entities of the query, in document order: all of them, or at least those that answer to the name. */
  links: readonly EntitySite[];
  /** Every link-entity of the query, whatever its name. */
  allLinks: readonly EntitySite[];
}

/** An order cannot sort by a column of a link of these types, or of a link inside one: Dataverse answers with an SQL error. */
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
 * The link-entities Dataverse looks in for an `entityname`: all that are not inside a filter. A direct `any` or `all`
 * link is one of them, although it cannot be referred to (sandbox, PER-412).
 */
export const matchedLinks = <T extends EntitySite>(links: readonly T[]): T[] => links.filter(link => !isUnderFilter(link));

const canSortBy = (link: EntitySite): boolean => !NO_ORDER_LINK_TYPES.includes(link.linkType) && isInMainQuery(link);

/**
 * The link-entities, in document order, that the `entityname` of a condition or an order may refer to. A link that only
 * filters the parent rows cannot be referred to, and an order cannot use some others (checked in the sandbox).
 */
export function linkSitesNamedBy(scope: EntityNameScope): EntitySite[] {
  const links = scope.links.filter(link => !isFilteringSite(link));
  return scope.holder.tag === QueryNodeData.Order.TagName ? links.filter(canSortBy) : links;
}

/**
 * The entity the `entityname` of a condition or an order refers to, or null when the query has none.
 * For a condition the name of the main entity means the main entity, also when a link-entity has it as alias
 * (sandbox, PER-412 and PER-428). Otherwise the link-entity with that alias comes first. For an order the main entity
 * comes next when it has that name (sandbox, PER-413). Then the link-entity with that name and no alias. Dataverse also
 * runs an `entityname` that is the name of a link-entity that has an alias: it comes last.
 * The comparison is case-sensitive: Dataverse answers "not found" for another case.
 */
export function findEntitySiteNamedBy(scope: EntityNameScope, entityName: string): EntitySite | null {
  const isMainName = scope.main?.name === entityName;
  if (isMainName && scope.holder.tag !== QueryNodeData.Order.TagName) {
    return scope.main;
  }

  const links = linkSitesNamedBy(scope);
  const hasAlias = (link: EntitySite) => link.alias === entityName;
  // An alias wins over every name, also when the holder cannot use the link that has it
  if (!links.some(hasAlias) && matchedLinks(scope.links).some(hasAlias)) {
    return null;
  }

  return links.find(hasAlias)
    ?? (isMainName ? scope.main : null)
    ?? links.find(link => !link.alias && link.name === entityName)
    ?? links.find(link => link.name === entityName)
    ?? null;
}

/**
 * For an alias that link-entities of several queries have (see link-queries.ts): the one the `entityname` reads,
 * or null when Dataverse cannot read one.
 */
export function findSharedAliasSite(scope: EntityNameScope, alias: string): EntitySite | null {
  const sharing = sharingAlias(scope.links, alias);
  const read = scope.holder.tag === QueryNodeData.Order.TagName ? linkReadByOrder(sharing, alias) : linkReadByCondition(sharing, alias);
  return read && linkSitesNamedBy(scope).includes(read) ? read : null;
}

/**
 * Why Dataverse cannot tell which entity an `entityname` means, or null. A name that is not an alias is ambiguous when
 * two link-entities have it, or when the main entity and a link-entity have it. For a condition this is also true for
 * the name of the main entity that is an alias. An order by the name of the main entity is never ambiguous: it sorts by
 * the link with that alias, or else by the main entity (checked in the sandbox).
 * Two equal aliases inside one query have their own error, on the link-entities.
 */
export function entityNameSiteAmbiguity(scope: EntityNameScope, entityName: string): string | null {
  const isMainName = scope.main?.name === entityName;
  const isOrder = scope.holder.tag === QueryNodeData.Order.TagName;
  if ((isOrder || !isMainName) && linkSitesNamedBy(scope).some(link => link.alias === entityName)) {
    return sharingAlias(scope.links, entityName).length && !findSharedAliasSite(scope, entityName)
      ? sharedAliasProblem(entityName) : null;
  }
  if (isOrder && isMainName) {
    return null;
  }

  const counted = matchedLinks(scope.links).filter(link => link.name === entityName);
  if (counted.length > 1) {
    return `More than one link-entity is named '${entityName}'. Use the alias of one of them.`;
  }
  if (isMainName && counted.length) {
    // An alias equal to the name cannot be used instead of it
    const advice = counted[0].alias === entityName ? 'give the link-entity another alias and use it' : 'use the alias of the link-entity';
    return `'${entityName}' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or ${advice}.`;
  }
  return null;
}

/**
 * An alias that two link-entities have among the main query and the subqueries of the named link, or null. For a
 * condition with `entityname` Dataverse puts those subqueries next to the main query, so it rejects the query even
 * when the condition does not use that alias (sandbox, PER-418).
 */
export function aliasRepeatedBeside(scope: EntityNameScope, named: EntitySite): string | null {
  const subqueries = named.tag === QueryNodeData.Link.TagName ? subqueriesOf(named) : [];
  if (!subqueries.length) {
    return null;
  }
  const isThere = (link: EntitySite) =>
    !isFilteringSite(link) && queriesOf(link).some(query => !query || subqueries.includes(query));
  const repeated = scope.allLinks.find(link => link.alias && sharingAlias(scope.allLinks, link.alias).filter(isThere).length > 1);
  return repeated?.alias ?? null;
}

/** The error of the `entityname` of a condition or an order, or null when Dataverse accepts it. */
export function entityNameSiteProblem(scope: EntityNameScope, entityName: string): string | null {
  if (!entityName) {
    return null;
  }
  if (isInsideLinkSite(scope.holder)) {
    return `${scope.holder.tag === QueryNodeData.Order.TagName ? 'An order' : 'A condition'} inside a link-entity cannot use entityname. Clear Entity.`;
  }
  const named = findEntitySiteNamedBy(scope, entityName);
  if (!named) {
    return `No link-entity with alias or name '${entityName}'.`;
  }
  const ambiguity = entityNameSiteAmbiguity(scope, entityName);
  if (ambiguity) {
    return ambiguity;
  }
  const repeated = aliasRepeatedBeside(scope, named);
  return repeated
    ? `More than one link-entity has the alias '${repeated}', so Dataverse rejects this entityname. Give one of them another alias.`
    : null;
}

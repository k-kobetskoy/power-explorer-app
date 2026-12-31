/**
 * The queries of a FetchXML, and which link-entity Dataverse reads for an alias that two of them use.
 *
 * The main query is one. A link in a filter, or of a type in SUBQUERY_LINK_TYPES, opens another one; outside a filter
 * it also stays in the query around it. An alias is unique inside one query only (sandbox, PER-385 and PER-399).
 *
 * With one alias in several queries, Dataverse checks the column in one link and reads it in SQL from another or the
 * same one. The `linkRead...` functions answer only when both are the same link. Sandbox facts:
 * docs/research/2026-12-28-PER-356-sandbox-facts.md in the notes repository.
 */
import { QueryNodeData } from './constants/query-node-data';
import { CROSS_APPLY_LINK_TYPE } from './constants/ui/link-type-options';
import { LinkSite, isFilteringSite } from './filtering-link';

export interface AliasedSite extends LinkSite {
  /** The `alias` attribute; empty when there is none. */
  alias: string;
}

const SUBQUERY_LINK_TYPES: readonly string[] = ['exists', 'in', 'any', 'not any', 'all', 'not all', CROSS_APPLY_LINK_TYPE];

export const sharedAliasProblem = (alias: string): string =>
  `More than one link-entity has the alias '${alias}'. Give one of them another alias to use it here.`;

const isInFilter = (link: LinkSite): boolean => link.parent?.tag === QueryNodeData.Filter.TagName;

/** A query is told by the link-entity that opens it; null is the main query. */
function queryAround(link: LinkSite): LinkSite | null {
  for (let parent = link.parent; parent; parent = parent.parent) {
    if (parent.tag === QueryNodeData.Link.TagName) return ownQuery(parent);
  }
  return null;
}

function ownQuery(link: LinkSite): LinkSite | null {
  return isInFilter(link) || SUBQUERY_LINK_TYPES.includes(link.linkType.toLowerCase()) ? link : queryAround(link);
}

/** The queries the link-entity is a member of. */
export function queriesOf(link: LinkSite): (LinkSite | null)[] {
  const own = ownQuery(link);
  const around = queryAround(link);
  return isInFilter(link) || own === around ? [own] : [around, own];
}

export const isInMainQuery = (link: LinkSite): boolean => queriesOf(link).includes(null);

export const opensQuery = (link: LinkSite): boolean => ownQuery(link) === link;

/**
 * The subqueries a condition works in when its `entityname` names this link-entity: the own one first, then those
 * around it. None for a link of the main query. Dataverse puts them all next to the main query.
 */
export function subqueriesOf(link: LinkSite): LinkSite[] {
  const subqueries: LinkSite[] = [];
  for (let query = ownQuery(link); query; query = queryAround(query)) subqueries.push(query);
  return subqueries;
}

/** Only the main query returns columns, so a link of another query must not take the columns of one with its alias. */
export function hiddenNamesakes<T extends AliasedSite>(links: readonly T[]): Set<T> {
  const shown = new Set(links.filter(link => link.alias && isInMainQuery(link)).map(link => link.alias));
  return new Set(links.filter(link => shown.has(link.alias) && !isInMainQuery(link)));
}

/**
 * The link-entities, in the order given, that share the alias across queries, ignoring case as SQL does.
 * None when one link has it, or when two have it inside one query: that is an error of the links themselves.
 */
export function sharingAlias<T extends AliasedSite>(links: readonly T[], alias: string): T[] {
  const sharing = links.filter(link => link.alias.toLowerCase() === alias.toLowerCase());
  if (sharing.length < 2 || !sharing.some(link => link.alias === alias)) return [];

  const queries = sharing.flatMap(link => queriesOf(link));
  return new Set(queries).size < queries.length ? [] : sharing;
}

const joinedInMainQuery = <T extends AliasedSite>(links: readonly T[]): T[] =>
  links.filter(link => !isFilteringSite(link) && isInMainQuery(link));

export function isUnderFilter(link: LinkSite): boolean {
  return !!link.parent && (link.parent.tag === QueryNodeData.Filter.TagName || isUnderFilter(link.parent));
}

/** An order checks the first link of the XML that is outside a filter, and sorts by the link of the main query. */
export function linkReadByOrder<T extends AliasedSite>(sharing: readonly T[], alias: string): T | null {
  const [read, ...others] = joinedInMainQuery(sharing);
  const checked = sharing.find(link => link.alias === alias && !isUnderFilter(link));
  return read && !others.length && read === checked ? read : null;
}

/** A condition with `entityname` is rejected when two links that return or join rows have the alias. */
export function linkReadByCondition<T extends AliasedSite>(sharing: readonly T[], alias: string): T | null {
  const [read, ...others] = sharing.filter(link => link.alias === alias && !isFilteringSite(link));
  const checked = sharing.find(link => link.alias === alias && !isUnderFilter(link));
  const isSeen = joinedInMainQuery(sharing).every(link => link === read);
  return read && !others.length && read === checked && isSeen ? read : null;
}

/**
 * The link of `alias.column` in `valueof`. `holder` is the link-entity the condition is in, or null outside the links.
 * Dataverse checks the first link of the XML that does not only filter. SQL reads the nearest one: in the query of
 * the holder first, then in the queries around it.
 */
export function linkReadByValueOf<T extends AliasedSite>(sharing: readonly T[], alias: string, holder: LinkSite | null): T | null {
  const checked = sharing.find(link => link.alias === alias && !isFilteringSite(link));
  for (let query = holder && ownQuery(holder); ; query = queryAround(query)) {
    const read = sharing.find(link => queriesOf(link).includes(query));
    if (read || !query) return read && read === checked ? read : null;
  }
}

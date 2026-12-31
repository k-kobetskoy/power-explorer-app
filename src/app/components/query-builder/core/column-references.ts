/**
 * The link-entities `alias.column` of a `valueof` can name (checked in the sandbox). A condition outside the links
 * sees every link-entity, except one that only filters and one that is or sits in a link of type `exists`, `in` or
 * `matchfirstrowusingcrossapply`. When its `entityname` names a link of such a subquery, it also sees the links of that
 * subquery and of those around it, but not the links that open them. A condition inside a link sees that link and the
 * links around it, except those that open a query of their own (see models/link-queries.ts).
 * Links of several queries can have one alias: see models/link-queries.ts for the one that is read, if any.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { CROSS_APPLY_LINK_TYPE } from '../models/constants/ui/link-type-options';
import { EntitySite, isInsideLinkSite } from '../models/entity-name-rule';
import { LinkSite, isFilteringSite } from '../models/filtering-link';
import { linkReadByValueOf, opensQuery, queriesOf, sharingAlias, subqueriesOf } from '../models/link-queries';
import { EntityNames } from './entity-names';
import { ModelNode, attributeValue } from './model-node';
import { TreeIndex } from './tree-index';

/**
 * Why a condition cannot reach a link-entity of the query: it is turned off, it only filters, it is a cross apply link
 * or is inside one, it is elsewhere, or its alias is shared. From inside a link: the link-entity of the condition opens
 * a query (`own`), or a cross apply link around it (`fromInside`).
 */
export type Unreachable = 'off' | 'filtering' | 'crossApply' | 'inCrossApply' | 'elsewhere' | 'shared' | 'own' | 'fromInside';

/**
 * Dataverse rejects a `valueof` that names such a link, or a link inside one, from outside. `isFilteringSite` does not
 * cover them on purpose: the column plan, the forms and the node rules treat them in another way.
 */
const SUBQUERY_LINK_TYPES: readonly string[] = ['exists', 'in'];

function isOrSitsIn(site: LinkSite, linkTypes: readonly string[]): boolean {
  return site.tag === 'link-entity' && (linkTypes.includes(site.linkType) || (!!site.parent && isOrSitsIn(site.parent, linkTypes)));
}

/** What one condition can reach. */
export interface Reach {
  /** The link-entities the condition can reach, the outer ones first. */
  readonly links: readonly ModelNode[];
  linkByAlias(alias: string): ModelNode | undefined;
  /** Null when no link-entity with this alias is out of reach. */
  whyUnreachable(alias: string): Unreachable | null;
  /** Whether a link-entity of this table is reachable, but has no alias to name it with. */
  hasUnnamedLink(table: string): boolean;
}

export function columnReferencesOf(index: TreeIndex, names: EntityNames): (condition: ModelNode) => Reach {
  /** Null when a condition outside the links can name the link. */
  const closedToOutside = (link: ModelNode): 'filtering' | 'crossApply' | 'inCrossApply' | null => {
    const site = names.siteOf(link);
    if (isFilteringSite(site) || isOrSitsIn(site, SUBQUERY_LINK_TYPES)) return 'filtering';
    if (site.linkType === CROSS_APPLY_LINK_TYPE) return 'crossApply';
    return isOrSitsIn(site, [CROSS_APPLY_LINK_TYPE]) ? 'inCrossApply' : null;
  };

  let sites: Map<EntitySite, ModelNode> | undefined;

  /** Undefined: no links of several queries share the alias. Null: they do, and Dataverse cannot read one by it. */
  const readOfShared = (alias: string, holder: LinkSite | null, named: readonly LinkSite[]): ModelNode | null | undefined => {
    sites ??= new Map(index.links.map(link => [names.siteOf(link), link]));
    const sharing = sharingAlias([...sites.keys()], alias);
    if (!sharing.length) return undefined;
    // With the subqueries of `entityname` next to the main query, Dataverse rejects an alias used twice among them
    const isTwice = named.length > 0
      && sharing.filter(link => queriesOf(link).some(query => !query || named.includes(query))).length > 1;
    const read = isTwice ? null : linkReadByValueOf(sharing, alias, holder);
    return read && sites.get(read)!;
  };

  /**
   * `around` are the link-entities a condition inside one sits in, the outermost first. It is empty for a condition
   * outside the links, and `named` is then what `subqueriesOf` gives.
   */
  const reachOf = (links: readonly ModelNode[], around: readonly ModelNode[], named: readonly LinkSite[] = []): Reach => {
    const own = around.at(-1);
    const holder = own ? names.siteOf(own) : named[0] ?? null;
    const reachable = new Set(links);
    const byAlias = new Map<string, ModelNode>();
    const unnamed = new Set<string>();
    for (const link of links) {
      const alias = attributeValue(link, AttributeNames.linkAlias);
      const table = attributeValue(link, AttributeNames.linkEntity);
      if (!alias) {
        if (table) unnamed.add(table);
      } else if (!byAlias.has(alias)) {
        byAlias.set(alias, link);
      }
    }
    return {
      links,
      linkByAlias: alias => {
        const shared = readOfShared(alias, holder, named);
        if (shared === undefined) return byAlias.get(alias);
        return shared && reachable.has(shared) ? shared : undefined;
      },
      whyUnreachable: alias => {
        if (readOfShared(alias, holder, named) === null) return 'shared';
        const opener = around.find(link => !reachable.has(link) && attributeValue(link, AttributeNames.linkAlias) === alias);
        if (opener) {
          if (opener === own) return 'own';
          return names.siteOf(opener).linkType === CROSS_APPLY_LINK_TYPE ? 'fromInside' : 'filtering';
        }
        const outOfReach = (index.linksByAlias.get(alias) ?? []).filter(link => !reachable.has(link));
        if (outOfReach.length === 0) return null;
        const inQuery = outOfReach.filter(link => !index.off.has(link.id));
        if (inQuery.length === 0) return 'off';
        const closed = inQuery.map(closedToOutside);
        if (closed.includes('filtering')) return 'filtering';
        // From inside a link, a cross apply link that is not around the condition is just elsewhere
        return (!own && closed.find(Boolean)) || 'elsewhere';
      },
      hasUnnamedLink: table => unnamed.has(table)
    };
  };

  /** Also the turned-off ones, the outermost first. */
  const containingLinks = (node: ModelNode): ModelNode[] => {
    const links: ModelNode[] = [];
    for (let parent = index.parentOf.get(node.id); parent; parent = index.parentOf.get(parent.id)) {
      if (parent.tag === 'link-entity') links.push(parent);
    }
    return links.reverse();
  };

  const namedSubqueries = (condition: ModelNode): LinkSite[] => {
    const entityName = attributeValue(condition, AttributeNames.conditionEntity);
    const named = entityName ? names.find(condition, entityName) : null;
    return named?.tag === 'link-entity' ? subqueriesOf(names.siteOf(named)) : [];
  };

  /** Also the members of the subqueries, not the links that open a query of their own. */
  const reachOutside = (named: readonly LinkSite[]): Reach => reachOf(index.links.filter(link => {
    const [query, opened] = queriesOf(names.siteOf(link));
    return !closedToOutside(link) || (!opened && named.includes(query!));
  }), [], named);

  // Conditions outside the links that work in one subquery reach the same, and so do all conditions of one parent
  const outside = new Map<LinkSite | undefined, Reach>();
  const inside = new Map<ModelNode, Reach>();

  return condition => {
    if (!isInsideLinkSite(names.siteOf(condition))) {
      const named = namedSubqueries(condition);
      let reach = outside.get(named[0]);
      if (!reach) {
        reach = reachOutside(named);
        outside.set(named[0], reach);
      }
      return reach;
    }
    const parent = index.parentOf.get(condition.id)!;
    let reach = inside.get(parent);
    if (!reach) {
      const around = containingLinks(condition);
      reach = reachOf(around.filter(link => !opensQuery(names.siteOf(link))), around);
      inside.set(parent, reach);
    }
    return reach;
  };
}

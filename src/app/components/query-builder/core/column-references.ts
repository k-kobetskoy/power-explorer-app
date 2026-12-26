/**
 * The link-entities `alias.column` of a `valueof` can name (checked in the sandbox). A condition outside the links
 * sees every link-entity, except one that only filters and one that is or sits in a link of type `exists` or `in`.
 * A condition inside a link sees that link and the links around it.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { isInsideLinkSite } from '../models/entity-name-rule';
import { LinkSite, isFilteringSite } from '../models/filtering-link';
import { EntityNames } from './entity-names';
import { ModelNode, attributeValue } from './model-node';
import { TreeIndex } from './tree-index';

/** Why a condition cannot reach a link-entity of the query: it is turned off, it only filters, or it is elsewhere. */
export type Unreachable = 'off' | 'filtering' | 'elsewhere';

/**
 * Dataverse rejects a `valueof` that names such a link, or a link inside one, from outside. `isFilteringSite` does not
 * cover them on purpose: the column plan, the forms and the node rules treat them in another way.
 */
const SUBQUERY_LINK_TYPES: readonly string[] = ['exists', 'in'];

function isInSubquery(site: LinkSite): boolean {
  return site.tag === 'link-entity' && (SUBQUERY_LINK_TYPES.includes(site.linkType) || (!!site.parent && isInSubquery(site.parent)));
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
  const isClosedToOutside = (link: ModelNode): boolean => {
    const site = names.siteOf(link);
    return isFilteringSite(site) || isInSubquery(site);
  };

  const reachOf = (links: readonly ModelNode[]): Reach => {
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
      linkByAlias: alias => byAlias.get(alias),
      whyUnreachable: alias => {
        const outOfReach = (index.linksByAlias.get(alias) ?? []).filter(link => !reachable.has(link));
        if (outOfReach.length === 0) return null;
        const inQuery = outOfReach.filter(link => !index.off.has(link.id));
        if (inQuery.length === 0) return 'off';
        return inQuery.some(isClosedToOutside) ? 'filtering' : 'elsewhere';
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

  // All conditions outside the links reach the same, and so do all conditions of one parent
  let outside: Reach | undefined;
  const inside = new Map<ModelNode, Reach>();

  return condition => {
    if (!isInsideLinkSite(names.siteOf(condition))) {
      return outside ??= reachOf(index.links.filter(link => !isClosedToOutside(link)));
    }
    const parent = index.parentOf.get(condition.id)!;
    let reach = inside.get(parent);
    if (!reach) {
      reach = reachOf(containingLinks(condition));
      inside.set(parent, reach);
    }
    return reach;
  };
}

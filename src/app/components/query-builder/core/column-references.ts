/**
 * The link-entities `alias.column` of a `valueof` can name (checked in the sandbox). A condition outside the links
 * sees every link-entity, except one that only filters. A condition inside a link sees that link and the links
 * around it.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { isInsideLinkSite } from '../models/entity-name-rule';
import { isFilteringSite } from '../models/filtering-link';
import { EntityNames } from './entity-names';
import { ModelNode, attributeValue } from './model-node';
import { TreeIndex } from './tree-index';

/** What one condition can reach. */
export interface Reach {
  /** The link-entities the condition can reach, the outer ones first. */
  readonly links: readonly ModelNode[];
  linkByAlias(alias: string): ModelNode | undefined;
  /** Whether a link-entity with this alias is in the query, though the condition cannot reach it. */
  hasUnreachableLink(alias: string): boolean;
  /** Whether a link-entity of this table is reachable, but has no alias to name it with. */
  hasUnnamedLink(table: string): boolean;
}

export function columnReferencesOf(index: TreeIndex, names: EntityNames): (condition: ModelNode) => Reach {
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
      hasUnreachableLink: alias => (index.linksByAlias.get(alias) ?? []).some(link => !reachable.has(link)),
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
      return outside ??= reachOf(index.links.filter(link => !isFilteringSite(names.siteOf(link))));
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

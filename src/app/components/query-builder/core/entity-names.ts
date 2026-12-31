/** What the `entityname` of a condition or an order refers to, by the rule of models/entity-name-rule.ts. */
import { AttributeNames } from '../models/constants/attribute-names';
import {
  EntityNameScope, EntitySite, aliasRepeatedBeside, entityNameSiteProblem, findEntitySiteNamedBy, findSharedAliasSite, isInsideLinkSite,
  linkSitesNamedBy
} from '../models/entity-name-rule';
import { ModelNode, attributeValue } from './model-node';
import { TreeIndex } from './tree-index';

export interface EntityNames {
  /** The node as the rules of link-entities and `entityname` see it. */
  siteOf(node: ModelNode): EntitySite;
  /** The link-entities, in document order, that the `entityname` of this node may refer to. */
  linksNamedBy(holder: ModelNode): ModelNode[];
  /** The entity the name refers to, or null when the query has none. */
  find(holder: ModelNode, entityName: string): ModelNode | null;
  /** For an alias that several link-entities have: the one Dataverse reads, or null when it cannot read one. */
  findShared(holder: ModelNode, alias: string): ModelNode | null;
  /** The alias, used twice beside the named link, that makes Dataverse reject the name, or null. */
  repeatedAlias(holder: ModelNode, entityName: string): string | null;
  /** The error of the name, or null when Dataverse accepts it. */
  problem(holder: ModelNode, entityName: string): string | null;
}

export function entityNamesOf(index: TreeIndex): EntityNames {
  const sites = new Map<ModelNode, EntitySite>();
  const nodes = new Map<EntitySite, ModelNode>();

  const siteOf = (node: ModelNode): EntitySite => {
    let site = sites.get(node);
    if (!site) {
      const parentOf = () => {
        const parent = index.parentOf.get(node.id);
        return parent ? siteOf(parent) : null;
      };
      site = {
        tag: node.tag,
        linkType: (attributeValue(node, AttributeNames.linkType) ?? '').trim(),
        name: attributeValue(node, AttributeNames.entityName) ?? '',
        alias: attributeValue(node, AttributeNames.linkAlias) ?? '',
        get parent() { return parentOf(); }
      };
      sites.set(node, site);
      nodes.set(site, node);
    }
    return site;
  };

  // The rule reads only the links that answer to the name by alias or by name, in any case: the others are not passed to it
  let linksByName: Map<string, EntitySite[]> | undefined;
  const linksCalled = (entityName: string): readonly EntitySite[] => {
    if (!linksByName) {
      linksByName = new Map();
      for (const link of index.links) {
        const site = siteOf(link);
        for (const name of new Set([site.alias.toLowerCase(), site.name.toLowerCase()])) {
          const same = linksByName.get(name);
          if (same) same.push(site);
          else linksByName.set(name, [site]);
        }
      }
    }
    return linksByName.get(entityName.toLowerCase()) ?? [];
  };

  let turnedOffNames: Set<string> | undefined;
  const namesTurnedOffLink = (entityName: string): boolean => {
    turnedOffNames ??= new Set(index.offLinks.map(link => siteOf(link)).map(site => site.alias || site.name));
    return turnedOffNames.has(entityName);
  };

  let allSites: EntitySite[] | undefined;
  const scopeOf = (holder: ModelNode, entityName: string): EntityNameScope => ({
    holder: siteOf(holder),
    main: index.main && siteOf(index.main),
    links: linksCalled(entityName),
    get allLinks() { return allSites ??= index.links.map(siteOf); }
  });

  // Outside a link-entity the answer depends on the name and on whether an order asks, so it is found once for each
  const cached = <T>(results: Map<string, T>, holder: ModelNode, entityName: string, compute: () => T): T => {
    const key = `${holder.tag === 'order'}|${entityName}`;
    if (!results.has(key)) {
      results.set(key, compute());
    }
    return results.get(key)!;
  };
  const found = new Map<string, ModelNode | null>();
  const problems = new Map<string, string | null>();

  return {
    siteOf,

    linksNamedBy: holder => {
      const links = index.links.map(siteOf);
      return linkSitesNamedBy({ holder: siteOf(holder), main: index.main && siteOf(index.main), links, allLinks: links })
        .map(site => nodes.get(site)!);
    },

    find: (holder, entityName) => cached(found, holder, entityName, () => {
      const site = findEntitySiteNamedBy(scopeOf(holder, entityName), entityName);
      return site ? nodes.get(site) ?? null : null;
    }),

    findShared: (holder, alias) => {
      const site = findSharedAliasSite(scopeOf(holder, alias), alias);
      return site ? nodes.get(site) ?? null : null;
    },

    repeatedAlias: (holder, entityName) => {
      if (holder.tag === 'order') {
        return null;
      }
      const scope = scopeOf(holder, entityName);
      const named = findEntitySiteNamedBy(scope, entityName);
      return named && aliasRepeatedBeside(scope, named);
    },

    problem(holder, entityName) {
      if (!entityName) {
        return null;
      }
      const scope = scopeOf(holder, entityName);
      if (isInsideLinkSite(scope.holder)) {
        return entityNameSiteProblem(scope, entityName);
      }
      return cached(problems, holder, entityName, () =>
        !findEntitySiteNamedBy(scope, entityName) && namesTurnedOffLink(entityName)
          ? `The link-entity '${entityName}' is turned off. Turn it on, or clear Entity.`
          : entityNameSiteProblem(scope, entityName));
    }
  };
}

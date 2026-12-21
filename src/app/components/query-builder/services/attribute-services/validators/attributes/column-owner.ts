import { activeNodes, isOff } from '../../../../models/active-nodes';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import {
  EntityNameScope,
  EntitySite,
  entityNameSiteAmbiguity,
  entityNameSiteProblem,
  findEntitySiteNamedBy,
  isInsideLinkSite,
  linkSitesNamedBy
} from '../../../../models/entity-name-rule';
import { QueryNode } from '../../../../models/query-node';

/** The rule lives in models/entity-name-rule.ts; this class shows the query nodes to it. */
class NodeScope {
  private readonly sites = new Map<QueryNode, EntitySite>();
  private readonly nodes = new Map<EntitySite, QueryNode>();
  readonly scope: EntityNameScope;

  constructor(holder: QueryNode) {
    const root = holder.getRootNode();
    const main = root?.next?.nodeName === QueryNodeData.Entity.NodeName ? root.next : null;
    const links: QueryNode[] = [];
    // A turned-off link is not part of the query, so nothing can refer to it
    for (const candidate of root ? activeNodes(root) : []) {
      if (candidate.nodeName === QueryNodeData.Link.NodeName) links.push(candidate);
    }
    this.scope = {
      holder: this.siteOf(holder),
      main: main && this.siteOf(main),
      links: links.map(link => this.siteOf(link))
    };
  }

  nodeOf(site: EntitySite | null): QueryNode | null {
    return site ? this.nodes.get(site) ?? null : null;
  }

  private siteOf(node: QueryNode): EntitySite {
    let site = this.sites.get(node);
    if (!site) {
      const valueOf = (attributeName: string) => node.findAttribute(attributeName)?.value$.value ?? '';
      const parentOf = () => node.parent ? this.siteOf(node.parent) : null;
      site = {
        tag: node.tagName,
        linkType: valueOf(AttributeNames.linkType).trim(),
        name: valueOf(AttributeNames.entityName),
        alias: valueOf(AttributeNames.linkAlias),
        get parent() { return parentOf(); }
      };
      this.sites.set(node, site);
      this.nodes.set(site, node);
    }
    return site;
  }
}

/** Whether the node sits in a link-entity, so that Dataverse rejects its `entityname`. */
export function isInsideLink(node: QueryNode): boolean {
  return isInsideLinkSite(new NodeScope(node).scope.holder);
}

/** The link-entities, in tree order, that the `entityname` of a condition or an order may refer to. */
export function linksNamedBy(node: QueryNode): QueryNode[] {
  const nodes = new NodeScope(node);
  return linkSitesNamedBy(nodes.scope).flatMap(site => nodes.nodeOf(site) ?? []);
}

/** The name of the main entity, or '' while it has none. */
export function mainEntityName(node: QueryNode): string {
  return new NodeScope(node).scope.main?.name ?? '';
}

/** The entity the `entityname` of a condition or an order refers to, or null when the tree has none. */
export function findEntityNamedBy(node: QueryNode, entityName: string): QueryNode | null {
  const nodes = new NodeScope(node);
  return nodes.nodeOf(findEntitySiteNamedBy(nodes.scope, entityName));
}

/** Why Dataverse cannot tell which entity an `entityname` means, or null. */
export function entityNameAmbiguity(node: QueryNode, entityName: string): string | null {
  return entityNameSiteAmbiguity(new NodeScope(node).scope, entityName);
}

/** The error of the `entityname` of a condition or an order, or null when Dataverse accepts it. */
export function entityNameProblem(node: QueryNode, entityName: string): string | null {
  const { scope } = new NodeScope(node);
  if (entityName && !isInsideLinkSite(scope.holder) && !findEntitySiteNamedBy(scope, entityName) && namesTurnedOffLink(node, entityName)) {
    return `The link-entity '${entityName}' is turned off. Turn it on, or clear Entity.`;
  }
  return entityNameSiteProblem(scope, entityName);
}

function namesTurnedOffLink(node: QueryNode, entityName: string): boolean {
  const valueOf = (link: QueryNode, attributeName: string) => link.findAttribute(attributeName)?.value$.value ?? '';
  for (let candidate: QueryNode | null | undefined = node.getRootNode(); candidate; candidate = candidate.next) {
    if (candidate.nodeName === QueryNodeData.Link.NodeName && isOff(candidate)) {
      const alias = valueOf(candidate, AttributeNames.linkAlias);
      if (alias ? alias === entityName : valueOf(candidate, AttributeNames.entityName) === entityName) return true;
    }
  }
  return false;
}

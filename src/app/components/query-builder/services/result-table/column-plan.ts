import { activeDescendants } from '../../models/active-nodes';
import { AttributeNames } from '../../models/constants/attribute-names';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { QueryNode } from '../../models/query-node';
import { isFilteringLink } from '../../models/filtering-link';

export interface PlannedAttribute {
  readonly name: string | null;
  readonly alias: string | null;
  readonly aggregate: string | null;
  readonly groupBy: boolean;
}

/** The columns one entity or link-entity node contributes to the result. */
export interface PlannedEntity {
  readonly entityName: string;
  /** The alias written in the query; null for the primary entity without one and for unaliased links */
  readonly alias: string | null;
  /** The link-type of a link-entity, lower case; null for the primary entity and for links without one */
  readonly linkType?: string | null;
  /** In the order of the query */
  readonly attributes: readonly PlannedAttribute[];
  /**
   * The node names no attributes, so whatever Dataverse returns for it is shown. Never in an aggregate
   * query, where such a node returns no columns.
   */
  readonly allAttributes: boolean;
}

/**
 * What the result columns are mapped from. Plain data without references to query nodes: it is kept
 * for the next pages, while the tree may be edited or replaced by then.
 */
export interface ColumnPlan {
  readonly aggregate: boolean;
  /** The primary entity first, then every link-entity in document order, nested ones included */
  readonly entities: readonly PlannedEntity[];
}

/** Returns a plan without entities when the query has no named primary entity. */
export function buildColumnPlan(root: QueryNode): ColumnPlan {
  const attributesByNode = new Map<QueryNode, PlannedAttribute[]>();
  const entityNodes: QueryNode[] = [];
  const withAllAttributes = new Set<QueryNode>();

  // pre-order, so an entity node comes before its attributes and entity nodes come in document order
  for (const node of activeDescendants(root)) {
    if (node.tagName === QueryNodeData.Link.TagName && isFilteringLink(node)) {
      // Returns no columns, so it has no part in the plan (and must not take a generated prefix of another link)
      continue;
    }

    if (node.tagName === QueryNodeData.Entity.TagName || node.tagName === QueryNodeData.Link.TagName) {
      entityNodes.push(node);
      attributesByNode.set(node, []);
    } else if (node.tagName === QueryNodeData.AllAttributes.TagName) {
      withAllAttributes.add(node.parent!);
    } else if (node.tagName === QueryNodeData.Attribute.TagName) {
      const name = valueOf(node, AttributeNames.attributeName);
      const alias = valueOf(node, AttributeNames.attributeAlias);

      if (name || alias) {
        attributesByNode.get(node.parent!)?.push({
          name,
          alias,
          aggregate: valueOf(node, AttributeNames.attributeAggregate),
          groupBy: isFetchXmlTrue(valueOf(node, AttributeNames.attributeGroupBy))
        });
      }
    }
  }

  const aggregate = !!root && isFetchXmlTrue(valueOf(root, AttributeNames.rootAggregate));

  if (root?.next?.tagName !== QueryNodeData.Entity.TagName || !valueOf(root.next, AttributeNames.entityName)) {
    return { aggregate, entities: [] };
  }

  const entities = entityNodes
    .filter(node => valueOf(node, AttributeNames.entityName))
    .map((node): PlannedEntity => {
      const attributes = attributesByNode.get(node)!;

      return {
        entityName: valueOf(node, AttributeNames.entityName)!,
        alias: valueOf(node, AttributeNames.entityAlias),
        linkType: valueOf(node, AttributeNames.linkType)?.trim().toLowerCase() || null,
        attributes,
        allAttributes: !aggregate && (attributes.length === 0 || withAllAttributes.has(node))
      };
    });

  return { aggregate, entities };
}

function valueOf(node: QueryNode, attributeName: string): string | null {
  return node.findAttribute(attributeName)?.value$.value || null;
}

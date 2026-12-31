import { entityNamesOf } from '../../core/entity-names';
import { ModelNode, attributeValue } from '../../core/model-node';
import { indexOf } from '../../core/tree-index';
import { isFilteringSite } from '../../models/filtering-link';
import { hiddenNamesakes } from '../../models/link-queries';
import { AttributeNames } from '../../models/constants/attribute-names';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';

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
export function buildColumnPlan(tree: ModelNode): ColumnPlan {
  const index = indexOf(tree);
  const { siteOf } = entityNamesOf(index);
  const attributesByNode = new Map<ModelNode, PlannedAttribute[]>();
  const withAllAttributes = new Set<ModelNode>();
  const read = (node: ModelNode, name: string): string | null => attributeValue(node, name) || null;

  // Document order, so an entity node comes before its attributes
  for (const node of index.active) {
    if (node.tag === 'entity' || node.tag === 'link-entity') {
      // A link that only filters returns no columns, and must not take a generated prefix of another link
      if (node.tag === 'entity' || !isFilteringSite(siteOf(node))) {
        attributesByNode.set(node, []);
      }
    } else if (node.tag === 'all-attributes') {
      withAllAttributes.add(index.parentOf.get(node.id)!);
    } else if (node.tag === 'attribute') {
      const name = read(node, AttributeNames.attributeName);
      const alias = read(node, AttributeNames.attributeAlias);

      if (name || alias) {
        attributesByNode.get(index.parentOf.get(node.id)!)?.push({
          name,
          alias,
          aggregate: read(node, AttributeNames.attributeAggregate),
          groupBy: isFetchXmlTrue(read(node, AttributeNames.attributeGroupBy))
        });
      }
    }
  }

  const aggregate = isFetchXmlTrue(read(tree, AttributeNames.rootAggregate));

  if (!index.main || !read(index.main, AttributeNames.entityName)) {
    return { aggregate, entities: [] };
  }

  const hidden = hiddenNamesakes(index.links.map(siteOf));
  const entities = [...attributesByNode]
    .filter(([node]) => read(node, AttributeNames.entityName) && !(node.tag === 'link-entity' && hidden.has(siteOf(node))))
    .map(([node, attributes]): PlannedEntity => ({
      entityName: read(node, AttributeNames.entityName)!,
      alias: read(node, AttributeNames.entityAlias),
      linkType: read(node, AttributeNames.linkType)?.trim().toLowerCase() || null,
      attributes,
      allAttributes: !aggregate && (attributes.length === 0 || withAllAttributes.has(node))
    }));

  return { aggregate, entities };
}

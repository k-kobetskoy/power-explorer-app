/**
 * Alias and column name collisions, by node id. The rules are those of findAliasCollisions in
 * services/query-warnings.ts, where they are explained. The primary key of the main entity is not checked here:
 * it comes from the entity list.
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { CROSS_APPLY_LINK_TYPE } from '../models/constants/ui/link-type-options';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { ModelNode, attributeValue } from './model-node';
import { TreeIndex } from './tree-index';

interface Column {
  node: ModelNode;
  name: string;
  /** Set for a column without an alias: the same one twice in one entity is a warning, not a collision. */
  bareKey: string | null;
}

const valueOf = (node: ModelNode, name: string): string => (attributeValue(node, name) ?? '').trim();

export function findCollisions(index: TreeIndex): ReadonlyMap<string, string> {
  const root = index.nodes[0];
  const aggregateQuery = isFetchXmlTrue(valueOf(root, AttributeNames.rootAggregate));
  const linkAliases = new Map<string, ModelNode[]>();
  const columns = new Map<string, Column[]>();
  const aliasedCrossApplyColumns: ModelNode[] = [];

  for (const node of index.active) {
    const parent = index.parentOf.get(node.id);
    if (!parent) continue;

    if (node.tag === 'link-entity') {
      const alias = valueOf(node, AttributeNames.linkAlias);
      if (alias) add(linkAliases, alias.toLowerCase(), node);
    } else if (node.tag === 'attribute') {
      const name = valueOf(node, AttributeNames.attributeName);
      const alias = valueOf(node, AttributeNames.attributeAlias);
      const crossApply = parent.tag === 'link-entity' && valueOf(parent, AttributeNames.linkType).toLowerCase() === CROSS_APPLY_LINK_TYPE;
      const countInAggregateQuery = aggregateQuery && valueOf(node, AttributeNames.attributeAggregate) === 'count';
      if (name && alias && crossApply && !countInAggregateQuery) {
        aliasedCrossApplyColumns.push(node);
        continue;
      }
      const column = parent.tag === 'link-entity' && !crossApply ? alias : alias || name;
      if (!name || !column) continue;
      add(columns, column.toLowerCase(), { node, name: column, bareKey: alias ? null : `${parent.id}|${name.toLowerCase()}` });
    }
  }

  const collisions = new Map<string, string>();

  linkAliases.forEach(nodes => {
    if (nodes.length < 2) return;
    nodes.forEach(node => collisions.set(node.id,
      `The alias '${valueOf(node, AttributeNames.linkAlias)}' is already used by another entity or link-entity`));
  });

  columns.forEach(group => {
    if (group.length < 2) return;
    const bareKeys = new Set(group.map(column => column.bareKey));
    if (bareKeys.size === 1 && !bareKeys.has(null)) return;
    group.forEach(({ node, name }) => collisions.set(node.id,
      `The column name '${name}' is used by another attribute; column names must be unique in the query`));
  });

  aliasedCrossApplyColumns.forEach(node => collisions.set(node.id,
    `A link-entity of type '${CROSS_APPLY_LINK_TYPE}' does not accept an alias on its columns: Dataverse rejects the query`));

  return collisions;
}

function add<T>(groups: Map<string, T[]>, key: string, item: T): void {
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
}

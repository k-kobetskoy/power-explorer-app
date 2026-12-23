/**
 * Alias and column name collisions, by node id. They are what Dataverse rejects, verified
 * 2026-12-09 (docs/research/2026-12-09-PER-129-live-check.md in the notes repository).
 * - Link aliases: one name space in the whole query, with the turned-off links too
 *   (0x80041130 "alias names must be unique in the query hierarchy").
 * - Column names: a column is named by its alias, else by its attribute, prefixed with its
 *   link's alias. The result columns are one name space across the entities (0x8004701c,
 *   0x80040203 "already present ... in either SelectList or SelectAllList"). A column
 *   without an alias is named apart from the others under a link without an alias
 *   (Dataverse makes up a different prefix) and under a filtering link (selects nothing).
 * - In an aggregate query the names of one entity must be unique too, also under a filtering
 *   link and also without aliases (0x8004110d "duplicate attribute_alias"). The names of two
 *   entities are one name space only where the column is aliased or the link has an alias.
 * - Of the filtering links only the columns of cross apply are part of the result.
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
  crossApply: boolean;
}

const valueOf = (node: ModelNode, name: string): string => (attributeValue(node, name) ?? '').trim();

/** `primaryKeyOf` is asked only when some columns could collide with the key. Without an answer it is not checked. */
export function findCollisions(
  index: TreeIndex, primaryKeyOf: (columns: readonly ModelNode[]) => string | undefined
): ReadonlyMap<string, string> {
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
      add(columns, column.toLowerCase(), { node, name: column, bareKey: alias ? null : `${parent.id}|${name.toLowerCase()}`, crossApply });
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

  // Dataverse does not add the key to a `distinct` or an `aggregate` query
  if (!aggregateQuery && !isFetchXmlTrue(valueOf(root, AttributeNames.rootDistinct))) {
    const candidates = [...columns.values()].flat().filter(column => column.crossApply && !collisions.has(column.node.id));
    const key = candidates.length ? primaryKeyOf(candidates.map(column => column.node))?.toLowerCase() : undefined;
    if (key) {
      candidates.filter(column => column.name.toLowerCase() === key).forEach(({ node, name }) => collisions.set(node.id,
        `The column name '${name}' is the primary key of the main entity, which Dataverse returns on its own; column names must be unique in the query`));
    }
  }

  aliasedCrossApplyColumns.forEach(node => collisions.set(node.id,
    `A link-entity of type '${CROSS_APPLY_LINK_TYPE}' does not accept an alias on its columns: Dataverse rejects the query`));

  return collisions;
}

function add<T>(groups: Map<string, T[]>, key: string, item: T): void {
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
}

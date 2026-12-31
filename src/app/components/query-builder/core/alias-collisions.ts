/**
 * Alias and column name collisions, by node id. Dataverse rejects the whole query for them, so they are errors of
 * the nodes, not warnings. Every node of a group gets the message, and a node is in one group only: link-entities
 * by alias inside one query, attributes by result column name, ignoring case.
 *
 * Only link-entity aliases count: Dataverse accepts an entity alias, even one equal to a link-entity alias.
 *
 * Dataverse names a link-entity without an alias `{table}{n}`: n counts all link-entities from 1 in document order.
 * That name and a typed alias must be unique inside one query (see models/link-queries.ts), not in the whole FetchXML.
 *
 * The same attribute twice without an alias is accepted too, so it stays a duplicate warning (see warnings.ts).
 * An attribute alias equal to a link-entity alias, or to the name of another attribute that has its own
 * alias, is accepted as well.
 *
 * A link-entity of type `matchfirstrowusingcrossapply` returns its columns without a prefix, so a column of it
 * without an alias is named by its `name` and joins the group of the main entity's columns. That also holds
 * for the primary key of the main entity, which Dataverse returns on its own: `primaryKeyOf` gives it, and
 * without it the key is not checked. Dataverse does not add the key to a `distinct` or an `aggregate`
 * query, so the key is not checked there (sandbox, PER-223). An alias on such a column is an error of its own:
 * Dataverse rejects the query (sandbox, PER-149). The exception is `aggregate="count"` in an aggregate query,
 * which Dataverse accepts with an alias (sandbox, PER-223); the alias is then the column name as usual.
 * An aggregate query needs an alias, so for Group by and the other functions the message names them and not
 * the alias (sandbox, PER-430).
 */
import { AttributeNames } from '../models/constants/attribute-names';
import { CROSS_APPLY_LINK_TYPE } from '../models/constants/ui/link-type-options';
import { isFetchXmlTrue, valueUnlessFalse } from '../models/fetch-xml-boolean';
import { LinkSite } from '../models/filtering-link';
import { queriesOf } from '../models/link-queries';
import { entityNamesOf } from './entity-names';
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
  const columns = new Map<string, Column[]>();
  const aliasedCrossApplyColumns: ModelNode[] = [];

  for (const node of index.active) {
    const parent = index.parentOf.get(node.id);
    if (!parent) continue;

    if (node.tag === 'attribute') {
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

  const collisions = new Map(findLinkNameCollisions(index));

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

  aliasedCrossApplyColumns.forEach(node => collisions.set(node.id, crossApplyColumnProblem(node, aggregateQuery)));

  return collisions;
}

function crossApplyColumnProblem(node: ModelNode, aggregateQuery: boolean): string {
  const subject = `A link-entity of type '${CROSS_APPLY_LINK_TYPE}'`;
  const aggregate = valueUnlessFalse(attributeValue(node, AttributeNames.attributeAggregate));
  const use = isFetchXmlTrue(valueOf(node, AttributeNames.attributeGroupBy)) ? 'groupby' : aggregate && `aggregate '${aggregate}'`;
  return aggregateQuery && use
    ? `${subject} cannot use ${use} on its columns: Dataverse rejects the query. `
      + `Change the link type to 'inner' or 'outer', or delete this column`
    : `${subject} does not accept an alias on its columns: Dataverse rejects the query`;
}

/**
 * Link-entities with one alias, and aliases that are the automatic name of a link-entity without one, inside one query.
 * By the id of every node of the group.
 */
function findLinkNameCollisions(index: TreeIndex): ReadonlyMap<string, string> {
  const { siteOf } = entityNamesOf(index);
  const openers = new Map<LinkSite, string>();
  const queries = new Map<string, { aliased: ModelNode[], unaliased: ModelNode[] }>();

  index.links.forEach((link, at) => {
    openers.set(siteOf(link), link.id);
    const alias = valueOf(link, AttributeNames.linkAlias);
    const table = valueOf(link, AttributeNames.entityName);
    if (!alias && !table) return;
    const name = (alias || `${table}${at + 1}`).toLowerCase();

    for (const query of queriesOf(siteOf(link))) {
      const key = `${query ? openers.get(query) : ''}|${name}`;
      const links = queries.get(key) ?? { aliased: [], unaliased: [] };
      (alias ? links.aliased : links.unaliased).push(link);
      queries.set(key, links);
    }
  });

  const duplicates = new Map<string, string>();
  queries.forEach(({ aliased }) => {
    if (aliased.length < 2) return;
    aliased.forEach(node => duplicates.set(node.id,
      `The alias '${valueOf(node, AttributeNames.linkAlias)}' is already used by another entity or link-entity`));
  });

  const clashes = new Map<string, string>();
  queries.forEach(({ aliased, unaliased }) => {
    if (!aliased.length || !unaliased.length) return;
    const message = `The alias '${valueOf(aliased[0], AttributeNames.linkAlias)}' is also the name Dataverse gives to the `
      + `link-entity to ${valueOf(unaliased[0], AttributeNames.entityName)}, which has no alias. `
      + 'Change the alias, or give that link-entity an alias';
    [...aliased, ...unaliased].forEach(node => clashes.set(node.id, message));
  });
  return new Map([...clashes, ...duplicates]);
}

function add<T>(groups: Map<string, T[]>, key: string, item: T): void {
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
}

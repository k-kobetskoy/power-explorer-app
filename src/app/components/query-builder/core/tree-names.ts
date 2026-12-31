/** What the environment calls the tables and columns a query names, and the labels of the tree with those names. */
import { AttributeNames } from '../models/constants/attribute-names';
import { parseColumnReference } from '../models/constants/column-comparison';
import { Metadata, MetadataKey, NO_METADATA, findByName } from './metadata';
import { ModelNode, attributeValue } from './model-node';
import { EnvironmentName, NameMode, NodeLabel, NodeNames, labelOf, namedLabelOf } from './node-label';
import { ruleContext } from './rule-context';

type TableName = (table: string) => EnvironmentName | undefined;
type ColumnName = (table: string, column: string) => EnvironmentName | undefined;

export interface TreeNames {
  namesOf(node: ModelNode): NodeNames;
  /** The lists the names are read from. Columns only of the tables the environment has. */
  needs(): MetadataKey[];
}

export function treeNamesOf(tree: ModelNode, metadata: Metadata): TreeNames {
  // Only the rules of which table a column is of; they need no metadata
  const { index, columnOwner, reachOf } = ruleContext(tree, NO_METADATA, new Map());
  const entities = metadata.entities();

  const valueOf = (node: ModelNode, name: string): string => (attributeValue(node, name) ?? '').trim();
  const tableOf = (entity: ModelNode | null | undefined): string => entity ? valueOf(entity, AttributeNames.entityName) : '';

  const read = (node: ModelNode, table: TableName, column: ColumnName): NodeNames => {
    switch (node.tag) {
      case 'entity':
      case 'link-entity':
        return { name: table(tableOf(node)) };
      case 'attribute':
        return { name: column(tableOf(index.ownerOf.get(node.id)), valueOf(node, AttributeNames.attributeName)) };
      case 'condition':
      case 'order': {
        const owner = columnOwner(node);
        const ownTable = tableOf(owner);
        const entityName = valueOf(node, AttributeNames.conditionEntity);
        // An alias stays as the query has it, a table name gets its display name
        const namesTable = !!entityName && entityName === ownTable && valueOf(owner!, AttributeNames.linkAlias) !== entityName;
        const names: NodeNames = {
          name: column(ownTable, valueOf(node, AttributeNames.conditionAttribute)),
          owner: namesTable ? table(entityName) : undefined
        };

        const { alias, column: otherColumn } = parseColumnReference(valueOf(node, AttributeNames.conditionValueOf));
        if (node.tag === 'order' || !otherColumn) return names;
        if (!alias) return { ...names, valueof: column(ownTable, otherColumn) };

        // The alias of a link-entity first, then the name of the main entity
        const link = reachOf(node).linkByAlias(alias);
        const main = !link && tableOf(index.main) === alias ? index.main : undefined;
        return { ...names, valueof: column(tableOf(link ?? main), otherColumn), valueofOwner: main ? table(alias) : undefined };
      }
      default:
        return {};
    }
  };

  const tableName: TableName = table => entities.state === 'loaded' ? nameIn(entities.data, table) : undefined;
  const columnName: ColumnName = (table, column) => {
    if (!table || !column) return undefined;
    const columns = metadata.columns(table);
    return columns.state === 'loaded' ? nameIn(columns.data, column) : undefined;
  };

  return {
    namesOf: node => read(node, tableName, columnName),

    needs() {
      const tables = new Set<string>();
      let named = false;
      for (const node of index.nodes) {
        read(node,
          table => {
            named ||= !!table;
            return undefined;
          },
          (table, column) => {
            if (table && column) {
              named = true;
              tables.add(table);
            }
            return undefined;
          });
      }
      if (!named) return [];

      const known = entities.state === 'loaded' ? [...tables].filter(table => findByName(entities.data, table)) : [];
      return [{ kind: 'entities' }, ...known.map((entityName): MetadataKey => ({ kind: 'columns', entityName }))];
    }
  };
}

/** The label of each node of the tree, as the setting has them. */
export function labellerOf(tree: ModelNode, metadata: Metadata, mode: NameMode): (node: ModelNode) => NodeLabel {
  if (mode === 'logical') return labelOf;

  const names = treeNamesOf(tree, metadata);
  return node => namedLabelOf(node, names.namesOf(node), mode);
}

interface Listed {
  readonly logicalName: string;
  readonly displayName: string;
  readonly attributeOf?: string;
}

// A loaded list never changes, so its display names are counted once
const displayCounts = new WeakMap<readonly Listed[], ReadonlyMap<string, number>>();

/** How many items have each display name, in lower case. The companions of other columns do not count. */
function countsOf(list: readonly Listed[]): ReadonlyMap<string, number> {
  let counts = displayCounts.get(list);
  if (!counts) {
    const found = new Map<string, number>();
    for (const { displayName, attributeOf } of list) {
      if (displayName && !attributeOf) {
        const key = displayName.toLowerCase();
        found.set(key, (found.get(key) ?? 0) + 1);
      }
    }
    displayCounts.set(list, counts = found);
  }
  return counts;
}

function nameIn(list: readonly Listed[], logicalName: string): EnvironmentName | undefined {
  const item = findByName(list, logicalName);
  if (!item?.displayName) return undefined;

  const count = countsOf(list).get(item.displayName.toLowerCase()) ?? 0;
  return { display: item.displayName, shared: count > (item.attributeOf ? 0 : 1) };
}

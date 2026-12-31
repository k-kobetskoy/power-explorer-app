/** What the rules see of one tree. What needs a look at the whole tree is found once, on the first use. */
import { AttributeNames } from '../models/constants/attribute-names';
import { isFetchXmlTrue, valueUnlessFalse } from '../models/fetch-xml-boolean';
import { findCollisions } from './alias-collisions';
import { Reach, columnReferencesOf } from './column-references';
import { EntityNames, entityNamesOf } from './entity-names';
import { Lookup, Metadata, MetadataKey, MetadataNeed, findByNameInAnyCase, metadataKeyId } from './metadata';
import { ModelNode, attributeValue } from './model-node';
import { TreeIndex, indexOf } from './tree-index';

/** One thing a rule has to say. Without a field, an attribute rule means its attribute and a node rule no input. */
export interface Finding {
  readonly message: string;
  readonly field?: string;
  readonly afterLeave?: true;
  readonly remedy?: string;
  /** The check did not run to the end. */
  readonly couldNotCheck?: true;
  /** The check waits for metadata. It has no message. */
  readonly checking?: true;
}

export type NameVerdict = 'valid' | 'invalid' | 'couldNotCheck' | 'checking';

export interface RuleContext {
  readonly index: TreeIndex;
  readonly names: EntityNames;
  readonly aggregateQuery: boolean;
  readonly hasEnvironment: boolean;
  /** The metadata as the rules of this node read it: what is not there goes into the needs. */
  metadataFor(node: ModelNode): Metadata;
  needs(): readonly MetadataNeed[];
  /** About the `name` of an entity or a link-entity that has one. */
  nameVerdict(node: ModelNode): NameVerdict;
  /** The entity of a column: the one `entityname` names, or the one above. Null when nothing answers to the name. */
  columnOwner(node: ModelNode): ModelNode | undefined | null;
  /** What `valueof` of a condition can name. */
  reachOf(condition: ModelNode): Reach;
  /** By node id. */
  collisions(): ReadonlyMap<string, string>;
  /** How many filters that are turned on have this `hint`. */
  filtersWithHint(hint: string): number;
  /** The aliases, lower case, an order can sort by among the attributes of an entity or a link-entity. */
  orderAliases(owner: ModelNode): ReadonlySet<string>;
  /** Whether two orders of the same parent and entity sort by the alias of this one. */
  sortsByAliasTwice(order: ModelNode): boolean;
}

/** `nameFindings` holds what the name rule said, by node id: the names are judged before all other rules. */
export function ruleContext(root: ModelNode, metadata: Metadata, nameFindings: ReadonlyMap<string, readonly Finding[]>): RuleContext {
  const index = indexOf(root);
  const names = entityNamesOf(index);
  const needs = new Map<string, { key: MetadataKey; nodeIds: Set<string> }>();
  const orderAliases = new Map<string, Set<string>>();
  let collisions: ReadonlyMap<string, string> | undefined;
  let aliasUses: Map<string, number> | undefined;
  let reach: ((condition: ModelNode) => Reach) | undefined;

  const valueOf = (node: ModelNode, name: string) => (attributeValue(node, name) ?? '').trim();

  const aliasUseKey = (order: ModelNode) => JSON.stringify([
    index.parentOf.get(order.id)?.id,
    valueOf(order, AttributeNames.orderEntity),
    valueOf(order, AttributeNames.orderAlias).toLowerCase()
  ]);

  const read = <T>(node: ModelNode, key: MetadataKey, lookup: Lookup<T>): Lookup<T> => {
    if (lookup.state !== 'none' && lookup.state !== 'loaded') {
      const id = metadataKeyId(key);
      const need = needs.get(id);
      if (need) need.nodeIds.add(node.id);
      else needs.set(id, { key, nodeIds: new Set([node.id]) });
    }
    return lookup;
  };

  const metadataFor = (node: ModelNode): Metadata => ({
    entities: () => read(node, { kind: 'entities' }, metadata.entities()),
    columns: entityName => read(node, { kind: 'columns', entityName }, metadata.columns(entityName)),
    joinColumns: entityName => read(node, { kind: 'joinColumns', entityName }, metadata.joinColumns(entityName)),
    hierarchyKeys: entityName => read(node, { kind: 'hierarchyKeys', entityName }, metadata.hierarchyKeys(entityName)),
    relationships: entityName => read(node, { kind: 'relationships', entityName }, metadata.relationships(entityName)),
    dateColumns: entityName => read(node, { kind: 'dateColumns', entityName }, metadata.dateColumns(entityName)),
    userTimeZone: () => read(node, { kind: 'userTimeZone' }, metadata.userTimeZone())
  });

  /** The primary key of the main entity, for the columns that would collide with it. */
  const primaryKey = (columns: readonly ModelNode[]): string | undefined => {
    const entityName = index.main ? valueOf(index.main, AttributeNames.entityName) : '';
    if (!entityName) {
      return undefined;
    }
    // Each of the columns asks, so that an edit of any of them asks again for a list that failed
    const [entities] = columns.map(column => metadataFor(column).entities());
    return entities.state === 'loaded' ? findByNameInAnyCase(entities.data, entityName)?.primaryIdAttribute : undefined;
  };

  return {
    index,
    names,
    aggregateQuery: isFetchXmlTrue(valueOf(root, AttributeNames.rootAggregate)),
    hasEnvironment: metadata.entities().state !== 'none',
    metadataFor,

    needs: () => [...needs.values()].map(({ key, nodeIds }) => ({ ...key, nodeIds: [...nodeIds] })),

    nameVerdict(node) {
      const findings = nameFindings.get(node.id) ?? [];
      if (findings.some(finding => finding.couldNotCheck)) {
        return 'couldNotCheck';
      }
      if (findings.some(finding => finding.checking)) {
        return 'checking';
      }
      return findings.length ? 'invalid' : 'valid';
    },

    columnOwner(node) {
      const entityName = attributeValue(node, AttributeNames.conditionEntity);
      return entityName ? names.find(node, entityName) : index.ownerOf.get(node.id);
    },

    reachOf: condition => (reach ??= columnReferencesOf(index, names))(condition),

    collisions: () => collisions ??= findCollisions(index, primaryKey),

    filtersWithHint: hint => index.active
      .filter(node => node.tag === 'filter' && attributeValue(node, AttributeNames.filterHint) === hint).length,

    orderAliases(owner) {
      let aliases = orderAliases.get(owner.id);
      if (!aliases) {
        aliases = new Set(owner.children
          .filter(child => child.tag === 'attribute' && !index.off.has(child.id)
            && (isFetchXmlTrue(valueOf(child, AttributeNames.attributeGroupBy))
              || !!valueUnlessFalse(valueOf(child, AttributeNames.attributeAggregate))))
          .map(child => valueOf(child, AttributeNames.attributeAlias).toLowerCase())
          .filter(alias => alias));
        orderAliases.set(owner.id, aliases);
      }
      return aliases;
    },

    sortsByAliasTwice(order) {
      if (!aliasUses) {
        aliasUses = new Map();
        for (const node of index.active) {
          if (node.tag === 'order') {
            const key = aliasUseKey(node);
            aliasUses.set(key, (aliasUses.get(key) ?? 0) + 1);
          }
        }
      }
      return (aliasUses.get(aliasUseKey(order)) ?? 0) > 1;
    }
  };
}

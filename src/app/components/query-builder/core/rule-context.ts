/** What the rules see of one tree. What needs a look at the whole tree is found once, on the first use. */
import { AttributeNames } from '../models/constants/attribute-names';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { findCollisions } from './alias-collisions';
import { EntityNames, entityNamesOf } from './entity-names';
import { Metadata } from './metadata';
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
}

export type NameVerdict = 'valid' | 'invalid' | 'couldNotCheck';

export interface RuleContext {
  readonly index: TreeIndex;
  readonly metadata: Metadata;
  readonly names: EntityNames;
  readonly aggregateQuery: boolean;
  /** About the `name` of an entity or a link-entity that has one. */
  nameVerdict(node: ModelNode): NameVerdict;
  /** By node id. */
  collisions(): ReadonlyMap<string, string>;
  /** The aliases, lower case, an order can sort by among the attributes of an entity or a link-entity. */
  orderAliases(owner: ModelNode): ReadonlySet<string>;
  /** Whether two orders of the same parent and entity sort by the alias of this one. */
  sortsByAliasTwice(order: ModelNode): boolean;
}

/** `nameFindings` holds what the name rule said, by node id: the names are judged before all other rules. */
export function ruleContext(root: ModelNode, metadata: Metadata, nameFindings: ReadonlyMap<string, readonly Finding[]>): RuleContext {
  const index = indexOf(root);
  const orderAliases = new Map<string, Set<string>>();
  let collisions: ReadonlyMap<string, string> | undefined;
  let aliasUses: Map<string, number> | undefined;

  const valueOf = (node: ModelNode, name: string) => (attributeValue(node, name) ?? '').trim();

  const aliasUseKey = (order: ModelNode) => JSON.stringify([
    index.parentOf.get(order.id)?.id,
    valueOf(order, AttributeNames.orderEntity),
    valueOf(order, AttributeNames.orderAlias).toLowerCase()
  ]);

  return {
    index,
    metadata,
    names: entityNamesOf(index),
    aggregateQuery: isFetchXmlTrue(valueOf(root, AttributeNames.rootAggregate)),

    nameVerdict(node) {
      const findings = nameFindings.get(node.id) ?? [];
      if (findings.some(finding => finding.couldNotCheck)) {
        return 'couldNotCheck';
      }
      return findings.length ? 'invalid' : 'valid';
    },

    collisions: () => collisions ??= findCollisions(index),

    orderAliases(owner) {
      let aliases = orderAliases.get(owner.id);
      if (!aliases) {
        aliases = new Set(owner.children
          .filter(child => child.tag === 'attribute' && !index.off.has(child.id)
            && (isFetchXmlTrue(valueOf(child, AttributeNames.attributeGroupBy)) || !!valueOf(child, AttributeNames.attributeAggregate)))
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

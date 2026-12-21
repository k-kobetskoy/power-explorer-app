import { activeNodes, activeDescendants } from '../models/active-nodes';
import { AttributeNames } from '../models/constants/attribute-names';
import { QueryNodeData } from '../models/constants/query-node-data';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { QueryNode } from '../models/query-node';
import { findEntityNamedBy } from './attribute-services/validators/attributes/column-owner';

/** An attribute of an aggregate query that has an alias an order can sort by. */
export interface AggregateAlias {
  alias: string;
  column: string;
  /** `groupby`, or the aggregate function. */
  role: string;
  dateGrouping: string;
  distinct: boolean;
  /** The entity or link-entity the attribute sits in. */
  owner: QueryNode;
}

const valueOf = (node: QueryNode, attributeName: string): string => (node.findAttribute(attributeName)?.value$.value ?? '').trim();

/** The attributes under an entity or link-entity that are grouped or aggregated and have an alias, in tree order. */
export function aggregateAliasesOf(entity: QueryNode): AggregateAlias[] {
  const aliases: AggregateAlias[] = [];

  for (const node of activeDescendants(entity?.getRootNode())) {
    if (node.parent !== entity || node.tagName !== QueryNodeData.Attribute.TagName) {
      continue;
    }

    const alias = valueOf(node, AttributeNames.attributeAlias);
    const groupBy = isFetchXmlTrue(valueOf(node, AttributeNames.attributeGroupBy));
    const aggregate = valueOf(node, AttributeNames.attributeAggregate);
    if (alias && (groupBy || aggregate)) {
      aliases.push({
        alias,
        column: valueOf(node, AttributeNames.attributeName),
        role: groupBy ? 'groupby' : aggregate,
        dateGrouping: groupBy ? valueOf(node, AttributeNames.attributeDateGrouping) : '',
        distinct: isFetchXmlTrue(valueOf(node, AttributeNames.attributeDistinct)),
        owner: entity
      });
    }
  }

  return aliases;
}

/**
 * The entity or link-entity whose aliases an order may sort by: the one its `entityname` names, or the one it sits in.
 * Dataverse looks the alias up there only (checked on an environment). Null when `entityname` names nothing.
 */
export function orderAliasOwner(order: QueryNode): QueryNode | null {
  const entityName = valueOf(order, AttributeNames.orderEntity);
  return entityName ? findEntityNamedBy(order, entityName) : order.getParentEntity();
}

/** The aliases an order can sort by, or null while its owner is not known. */
export function orderAliasChoices(order: QueryNode): AggregateAlias[] | null {
  const owner = orderAliasOwner(order);
  return owner ? aggregateAliasesOf(owner) : null;
}

/** The nodes that do not fit the Aggregate setting of the query: after a switch of the setting, these are the ones to fix. */
export interface AggregateMismatches {
  aggregate: boolean;
  /** Aggregate on: attributes with neither Group by nor a function. Off: attributes that still have one. */
  attributes: QueryNode[];
  /** Aggregate on: orders without an alias. Off: orders that still have one. */
  orders: QueryNode[];
}

export function findAggregateMismatches(root: QueryNode): AggregateMismatches {
  const aggregate = isFetchXmlTrue(valueOf(root, AttributeNames.rootAggregate));
  const mismatches: AggregateMismatches = { aggregate, attributes: [], orders: [] };

  for (const node of activeDescendants(root)) {
    if (node.tagName === QueryNodeData.Attribute.TagName) {
      const hasRole = !!valueOf(node, AttributeNames.attributeAggregate) || isFetchXmlTrue(valueOf(node, AttributeNames.attributeGroupBy));
      if (hasRole !== aggregate) {
        mismatches.attributes.push(node);
      }
    } else if (node.tagName === QueryNodeData.Order.TagName) {
      const hasAlias = !!valueOf(node, AttributeNames.orderAlias);
      if (hasAlias !== aggregate) {
        mismatches.orders.push(node);
      }
    }
  }

  return mismatches;
}

const NBSP = '\u00A0';

/** `3 attributes need Group by or a function. 1 order needs an alias.`; a part with nothing to fix is left out, and so is the whole text when both are. */
export function mismatchText(mismatches: AggregateMismatches): string {
  const attributes = mismatches.attributes.length;
  const orders = mismatches.orders.length;
  const attributeNoun = `attribute${attributes === 1 ? '' : 's'}`;
  const orderNoun = `order${orders === 1 ? '' : 's'}`;

  const parts = mismatches.aggregate
    ? [
      attributes && `${attributes}${NBSP}${attributeNoun} ${attributes === 1 ? 'needs' : 'need'} Group by or a function.`,
      orders && `${orders}${NBSP}${orderNoun} ${orders === 1 ? 'needs' : 'need'} an alias.`
    ]
    : [
      attributes && `${attributes}${NBSP}${attributeNoun} still ${attributes === 1 ? 'uses' : 'use'} Group by or a function.`,
      orders && `${orders}${NBSP}${orderNoun} still ${orders === 1 ? 'uses' : 'use'} an alias.`
    ];

  return parts.filter(Boolean).join(' ');
}

/** The first node to fix, in tree order, with the id of the field to give the focus. */
export function firstMismatch(mismatches: AggregateMismatches): { node: QueryNode; focusId: string } | null {
  const candidates = [...mismatches.attributes, ...mismatches.orders];
  let first: QueryNode | null = null;
  for (const node of activeNodes((mismatches.attributes[0] ?? mismatches.orders[0])?.getRootNode())) {
    if (candidates.includes(node)) {
      first = node;
      break;
    }
  }
  if (!first) {
    return null;
  }

  return {
    node: first,
    focusId: first.tagName === QueryNodeData.Attribute.TagName ? 'attribute-use-as' : mismatches.aggregate ? 'order-alias' : 'order-attribute'
  };
}

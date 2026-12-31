/** What the converters of a query share: they read it node by node and say why they cannot express a part of it. */
import { EntityNames } from '../core/entity-names';
import { Lookup, MetadataKey, metadataKeyId } from '../core/metadata';
import { ModelNode, attributeValue } from '../core/model-node';
import { TreeIndex } from '../core/tree-index';
import { AttributeNames } from '../models/constants/attribute-names';
import { OperatorDefinition } from '../models/constants/condition-operators';
import { isFetchXmlFalse, isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { findAttributeType, NodeTag } from '../models/node-types';
import { CodeNeed, CodeReason } from './code-format';

/** The attributes of one node that its FetchXML carries. A converter takes what it writes, and judges the rest. */
export class NodeAttributes {
  private readonly left: Map<string, string>;

  constructor(node: ModelNode) {
    this.left = new Map(node.attributes
      .filter(({ name, value }) => {
        const type = findAttributeType(node.tag, name);
        return !!value && !type?.text && type?.render !== false && !(type?.ignoreFalse && (value === 'false' || value === '0'));
      })
      .map(({ name, value }) => [name, value]));
  }

  take(name: string): string | undefined {
    const value = this.left.get(name);
    this.left.delete(name);
    return value;
  }

  get rest(): string[] {
    return [...this.left.keys()];
  }
}

/** Collects the reasons and the lists of the environment that a conversion needs. */
export abstract class QueryReading {
  protected readonly reasons: CodeReason[] = [];
  protected readonly needs = new Map<string, CodeNeed>();

  protected constructor(protected readonly index: TreeIndex, protected readonly names: EntityNames) {}

  protected reason(node: ModelNode, message: string): void {
    addReason(this.reasons, node, message);
  }

  /** In the order of the tree. */
  protected sorted(reasons: readonly CodeReason[]): CodeReason[] {
    const order = new Map(this.index.nodes.map((node, at) => [node.id, at]));
    return [...reasons].sort((a, b) => order.get(a.nodeId)! - order.get(b.nodeId)!);
  }

  protected read<T>(key: MetadataKey, lookup: Lookup<T>): T | undefined {
    if (lookup.state === 'loaded') {
      return lookup.data;
    }
    this.needs.set(metadataKeyId(key), { key, lookup });
    return undefined;
  }

  protected flag(node: ModelNode, attributes: NodeAttributes, name: string): boolean {
    const value = attributes.take(name);
    if (value !== undefined && !isFetchXmlTrue(value) && !isFetchXmlFalse(value)) {
      this.reason(node, `'${name}' is not a Boolean.`);
    }
    return isFetchXmlTrue(value);
  }

  protected wholeNumber(node: ModelNode, attributes: NodeAttributes, name: string): number | undefined {
    const value = attributes.take(name)?.trim();
    if (value === undefined) {
      return undefined;
    }
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 2147483647) {
      this.reason(node, `'${name}' is not a whole number of 1 or more.`);
    }
    return Number(value);
  }

  /**
   * The entity or link-entity a condition or an order is about: the one `entityName` names, else the one it stands
   * in. Null, with a reason, when the query has none of that name.
   */
  protected namedEntity(node: ModelNode, entityName: string | undefined, owner: ModelNode): ModelNode | null {
    if (entityName === undefined) {
      return owner;
    }
    const problem = this.names.problem(node, entityName);
    const target = problem ? null : this.names.find(node, entityName);
    if (!target) {
      this.reason(node, problem ?? `No link-entity with alias or name '${entityName}'.`);
    }
    return target;
  }

  /** The texts the operator of a condition compares with, or null with a reason when their number is wrong. */
  protected valuesOf(
    node: ModelNode, definition: OperatorDefinition, value: string | undefined, values: string[]
  ): string[] | null {
    const name = definition.value;
    const problem = {
      'none': value !== undefined || values.length ? `The operator '${name}' takes no value.` : null,
      'one': value === undefined || values.length ? `The operator '${name}' takes one value.` : null,
      'two': value !== undefined || values.length !== 2 ? `The operator '${name}' takes two values.` : null,
      'many': value !== undefined || !values.length ? `The operator '${name}' takes a list of values.` : null
    }[definition.values];

    if (problem) {
      this.reason(node, problem);
      return null;
    }
    return definition.values === 'one' ? [value!] : values;
  }

  protected tableOf(node: ModelNode): string {
    return attributeValue(node, AttributeNames.entityName) ?? '';
  }
}

export function addReason(reasons: CodeReason[], node: ModelNode, message: string): void {
  if (!reasons.some(reason => reason.nodeId === node.id && reason.message === message)) {
    reasons.push({ nodeId: node.id, message });
  }
}

export function childrenOf(node: ModelNode, tag: NodeTag): ModelNode[] {
  return node.children.filter(child => child.tag === tag);
}

/** Whether a filter says anything: a condition or a link, at any depth of filters. */
export function hasCriteria(filter: ModelNode): boolean {
  return filter.children.some(child => child.tag !== 'filter' || hasCriteria(child));
}

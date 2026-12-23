import { Injectable } from '@angular/core';
import { IAttributeFactory } from './abstract/i-attribute-validators-factory';
import { NodeAttribute } from '../../models/node-attribute';
import { QueryNode } from '../../models/query-node';
import { getAttributeData } from '../../models/constants/attribute-data';
import { NodeTag, isNodeTag } from '../../models/node-types';

/**
 * The one attribute factory: what an attribute looks like comes from the node type registry. A name the registry
 * does not know (possible only when unknown attributes are let through) becomes a plain pass-through attribute.
 */
@Injectable({ providedIn: 'root' })
export class AttributeFactoryService implements IAttributeFactory {

  createAttribute(attributeName: string, node: QueryNode, value?: string): NodeAttribute {
    const tag = (isNodeTag(node.tagName) ? node.tagName : null) as NodeTag;

    return new NodeAttribute(node, getAttributeData(tag, attributeName), value);
  }
}

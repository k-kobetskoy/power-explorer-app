import { Injectable } from '@angular/core';
import { QueryNode } from '../../models/query-node';
import { NodeAttribute } from '../../models/node-attribute';
import { INodeData, QueryNodeData } from '../../models/constants/query-node-data';
import { AttributeFactoryService } from './attribute-factory.service';

/** Creates nodes and their attributes from the node type registry (models/node-types.ts). */
@Injectable({ providedIn: 'root' })
export class NodeFactoryService {

  constructor(private attributeFactory: AttributeFactoryService) { }

  createNode(nodeName: string, rootNode: QueryNode | null): QueryNode {
    const nodeData: INodeData = QueryNodeData.getNodeData(nodeName);

    const node = new QueryNode(nodeData, this.attributeFactory, rootNode);

    return node;
  }

  createAttribute(node: QueryNode, attributeName: string, value?: string): NodeAttribute {
    return this.attributeFactory.createAttribute(attributeName, node, value);
  }

}

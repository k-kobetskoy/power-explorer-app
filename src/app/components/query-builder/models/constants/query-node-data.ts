import { NODE_TYPES, NodeTag, findNodeTypeByLabel } from '../node-types';

export interface INodeData
{
    Order: number,
    Actions: string[],
    NodeName: string,
    TagName: string
}

/** The name of the "add" action of a node type. It is the label, except for "Link". */
function actionName(tag: NodeTag): string {
    return tag === 'link-entity' ? 'Link' : NODE_TYPES[tag].label;
}

function toNodeData(tag: NodeTag): INodeData {
    const nodeType = NODE_TYPES[tag];

    return {
        Order: nodeType.order,
        Actions: nodeType.children.map(actionName),
        NodeName: nodeType.label,
        TagName: nodeType.tag
    };
}

/** A view of the node type registry (models/node-types.ts) for the code that works with node names. */
export class QueryNodeData {
    static readonly AllAttributes: INodeData = toNodeData('all-attributes');
    static readonly Attribute: INodeData = toNodeData('attribute');
    static readonly Condition: INodeData = toNodeData('condition');
    static readonly Entity: INodeData = toNodeData('entity');
    static readonly Filter: INodeData = toNodeData('filter');
    static readonly Link: INodeData = toNodeData('link-entity');
    static readonly Order: INodeData = toNodeData('order');
    static readonly Fetch: INodeData = toNodeData('fetch');
    static readonly Value: INodeData = toNodeData('value');

    /** By node name (the label); "Link" is accepted for "Link Entity". */
    static getNodeData(nodeName: string): INodeData {
        const nodeType = findNodeTypeByLabel(nodeName);

        if (nodeType) {
            return toNodeData(nodeType.tag);
        }

        console.warn(`Unknown node type: ${nodeName}, using default configuration`);
        return {
            Order: 99,
            Actions: [],
            NodeName: nodeName || 'Unknown',
            TagName: nodeName?.toLowerCase() || 'unknown'
        };
    }
}

/** The query as Dataverse runs it: turned-off nodes and comments are only for the reader of the editor. */
import { AttributeNames } from '../models/constants/attribute-names';
import { ModelNode, attributeValue } from '../core/model-node';

export function runningTree({ id, tag, attributes, children }: ModelNode): ModelNode {
  return { id, tag, attributes, children: children.filter(child => !child.disabled).map(runningTree) };
}

export function hasEntity(tree: ModelNode): boolean {
  return tree.children.some(child => child.tag === 'entity' && !!attributeValue(child, AttributeNames.entityName)?.trim());
}

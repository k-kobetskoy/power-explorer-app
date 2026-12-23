/** The value nodes of a condition, for specs. */
import { ValueAttributeData } from '../models/constants/attribute-data';
import { TestNode } from './query-testing';

export function valueNodes(condition: TestNode): TestNode[] {
  return condition.children.filter(child => child.tagName === 'value');
}

export function valueText(node: TestNode): string {
  return node.value(ValueAttributeData.InnerText.EditorName) ?? '';
}

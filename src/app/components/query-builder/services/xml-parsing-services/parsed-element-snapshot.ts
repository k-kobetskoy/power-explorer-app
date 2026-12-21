import { ValueAttributeData } from '../../models/constants/attribute-data';
import { NodeSnapshot, newNodeId } from '../../models/query-snapshot';
import { ParsedElement } from './fetch-xml-reader';

/** The query the reader found, as a snapshot with new ids: Parse builds its tree the same way Undo does. */
export function snapshotFromParsed(parsed: ParsedElement): NodeSnapshot {
  const attributes = parsed.attributes.map(attribute => ({ name: attribute.name, value: attribute.value }));

  // The text of a value is kept under an attribute of its own
  if (parsed.tagName === 'value' && parsed.text) {
    attributes.push({ name: ValueAttributeData.InnerText.EditorName, value: parsed.text });
  }

  return {
    id: newNodeId(),
    nodeName: parsed.nodeName,
    attributes,
    comments: parsed.comments,
    disabled: parsed.disabled || undefined,
    isExpanded: true,
    children: parsed.children.map(snapshotFromParsed)
  };
}

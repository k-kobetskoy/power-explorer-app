/**
 * A companion column holds a second form of another column, as `owneridname` of `ownerid`. What Dataverse does with
 * them was found out on a sandbox (PER-363).
 */
import { AttributeModel } from '../../../models/incoming/attrubute/attribute-model';
import { AttributeNames } from '../models/constants/attribute-names';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { Metadata, findByName } from './metadata';
import { ModelNode, attributeValue } from './model-node';
import { indexOf } from './tree-index';
import { NodeWarning, NodeWarnings } from './warnings';

/** The multi-select choice column this one is a companion of. */
export function multiSelectBaseOf(columns: readonly AttributeModel[], name: string): string | undefined {
  const base = findByName(columns, name)?.attributeOf;
  return base && findByName(columns, base)?.attributeType === AttributeType.MULTI_SELECT_PICKLIST ? base : undefined;
}

/** The column a `Virtual` companion belongs to: the other columns that Dataverse calls `Virtual` have their own types here. */
export function virtualBaseOf(columns: readonly AttributeModel[], name: string): string | undefined {
  const column = findByName(columns, name);
  return column?.attributeType === AttributeType.VIRTUAL ? column.attributeOf : undefined;
}

/** The companions of File and Image columns were not checked, so these two types are not here. */
const BASE_TYPES_WITHOUT_VALUE: readonly string[] = [
  AttributeType.LOOKUP, AttributeType.OWNER, AttributeType.CUSTOMER, AttributeType.PICKLIST,
  AttributeType.MULTI_SELECT_PICKLIST, AttributeType.STATE, AttributeType.STATUS, AttributeType.BOOLEAN
];

/** Dataverse accepts such a column in `attribute` and returns no value for it. Reads only the lists that are loaded. */
export function companionWarnings(tree: ModelNode, metadata: Metadata): NodeWarnings {
  const { active, ownerOf } = indexOf(tree);
  const warnings = new Map<string, NodeWarning[]>();

  for (const node of active) {
    if (node.tag !== 'attribute') continue;

    const owner = ownerOf.get(node.id);
    const table = owner && attributeValue(owner, AttributeNames.entityName);
    const lookup = table ? metadata.columns(table) : null;
    if (lookup?.state !== 'loaded') continue;

    const name = attributeValue(node, AttributeNames.attributeName) ?? '';
    const base = findByName(lookup.data, name)?.attributeOf;
    const baseType = base && findByName(lookup.data, base)?.attributeType;
    if (baseType && BASE_TYPES_WITHOUT_VALUE.includes(baseType)) {
      const message = `Dataverse returns no value for '${name}'. Select '${base}' to see it.`;
      warnings.set(node.id, [{ message, field: AttributeNames.attributeName }]);
    }
  }

  return warnings;
}

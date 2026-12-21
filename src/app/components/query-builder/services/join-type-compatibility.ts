import { AttributeType } from '../models/constants/dataverse/attribute-types';

/** One side of a join: the column and the Dataverse type of it, when it is known. */
export interface JoinColumn {
  name: string;
  attributeType: string;
}

/**
 * Types that Dataverse stores alike: joining across groups needs a conversion, which may fail or run slowly.
 * The grouping is ours, Microsoft only says that `from` and `to` must be of the same type.
 */
const TYPE_GROUPS: readonly (readonly string[])[] = [
  [AttributeType.UNIQUE_IDENTIFIER, AttributeType.LOOKUP, AttributeType.OWNER, AttributeType.CUSTOMER],
  [AttributeType.STRING, AttributeType.MEMO, AttributeType.ENTITY_NAME],
  [AttributeType.INTEGER, AttributeType.BIG_INT, AttributeType.DECIMAL, AttributeType.DOUBLE, AttributeType.MONEY,
    AttributeType.PICKLIST, AttributeType.STATE, AttributeType.STATUS],
  [AttributeType.BOOLEAN],
  [AttributeType.DATE_TIME],
  // Dataverse rejects a MultiSelect joined to a Uniqueidentifier (PER-153)
  [AttributeType.MULTI_SELECT_PICKLIST],
  [AttributeType.FILE]
];

function groupOf(attributeType: string): number {
  return TYPE_GROUPS.findIndex(group => group.includes(attributeType));
}

/**
 * What is wrong with joining these two columns, as messages for the form and the tree. Empty when the
 * types are alike, and when one of them is unknown or missing: that says nothing about the join.
 * PartyList cannot be joined at all; it is reported on its own, without the mismatch message.
 */
export function joinTypeWarnings(from: JoinColumn, to: JoinColumn): string[] {
  const partyLists = [from, to].filter(column => column?.attributeType === AttributeType.PARTY_LIST);
  if (partyLists.length) {
    return partyLists.map(column => `'${column.name}' is a PartyList column and can't be used in a join`);
  }

  const fromGroup = groupOf(from?.attributeType);
  const toGroup = groupOf(to?.attributeType);
  if (fromGroup < 0 || toGroup < 0 || fromGroup === toGroup) {
    return [];
  }

  return [`'${from.name}' (${from.attributeType}) and '${to.name}' (${to.attributeType}) have different types, so the join may fail or run slowly`];
}

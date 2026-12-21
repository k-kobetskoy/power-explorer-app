import { AttributeType } from './dataverse/attribute-types';

/** The operators Dataverse lets compare a column with another column (`valueof`). */
const COMPARING_OPERATORS: readonly string[] = ['eq', 'ne', 'gt', 'ge', 'lt', 'le'];

export function comparesColumns(operator: string): boolean {
  return COMPARING_OPERATORS.includes((operator ?? '').trim().toLowerCase());
}

/** Checked in the sandbox: Dataverse refuses the other pairs ("not supported for comparison"). EntityName and Virtual columns were not tried. */
const COMPARABLE_TYPES: readonly (readonly AttributeType[])[] = [
  [AttributeType.STRING, AttributeType.MEMO],
  [AttributeType.INTEGER, AttributeType.PICKLIST, AttributeType.STATE, AttributeType.STATUS],
  [AttributeType.DECIMAL, AttributeType.MONEY],
  [AttributeType.UNIQUE_IDENTIFIER, AttributeType.LOOKUP, AttributeType.OWNER, AttributeType.CUSTOMER]
];

export function sameColumnType(first: string, second: string): boolean {
  return first === second || COMPARABLE_TYPES.some(group => group.some(type => type === first) && group.some(type => type === second));
}

/** A column named by `valueof`: `fullname`, or `pc.fullname` for a column of the link-entity with the alias `pc`. */
export interface ColumnReference {
  /** Empty for a column of the entity of the condition. */
  alias: string;
  column: string;
}

export function parseColumnReference(text: string | null): ColumnReference {
  const value = (text ?? '').trim();
  const dot = value.indexOf('.');
  return dot < 0 ? { alias: '', column: value } : { alias: value.slice(0, dot), column: value.slice(dot + 1) };
}

/**
 * Errors that only follow from another error: the entity above is not valid, and that error is reported on its
 * own. Execute does not list them or count them.
 */
export const PARENT_ENTITY_NOT_VALID = 'Parent entity is not valid';
export const LINK_ENTITY_NAME_NOT_VALID = 'Link entity name is not valid';
export const COLUMN_ENTITY_NOT_VALID = 'The entity of this column is not valid';

const CONSEQUENCES = new Set([PARENT_ENTITY_NOT_VALID, LINK_ENTITY_NAME_NOT_VALID, COLUMN_ENTITY_NOT_VALID]);

export function isConsequenceError(message: string): boolean {
  return CONSEQUENCES.has(message);
}

/**
 * Errors that only follow from another error: the entity above is not valid, and that error is reported on its
 * own. Execute does not list them or count them.
 */
export const PARENT_ENTITY_NOT_VALID = 'Parent entity is not valid';
export const LINK_ENTITY_NAME_NOT_VALID = 'Link entity name is not valid';
export const COLUMN_ENTITY_NOT_VALID = 'The entity of this column is not valid';
/** The same, when the entity name could not be checked at all: the check failed, the name may be right. */
export const PARENT_ENTITY_COULD_NOT_BE_CHECKED = 'Parent entity could not be checked';
export const LINK_ENTITY_COULD_NOT_BE_CHECKED = 'Link entity could not be checked';
export const COLUMN_ENTITY_COULD_NOT_BE_CHECKED = 'The entity of this column could not be checked';

const CONSEQUENCES = new Set([
  PARENT_ENTITY_NOT_VALID, LINK_ENTITY_NAME_NOT_VALID, COLUMN_ENTITY_NOT_VALID,
  PARENT_ENTITY_COULD_NOT_BE_CHECKED, LINK_ENTITY_COULD_NOT_BE_CHECKED, COLUMN_ENTITY_COULD_NOT_BE_CHECKED
]);

export function isConsequenceError(message: string): boolean {
  return CONSEQUENCES.has(message);
}

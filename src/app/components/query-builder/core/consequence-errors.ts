/**
 * Errors that only follow from another error, which is reported where its cause is: Execute does not list them.
 */
export const PARENT_ENTITY_NOT_SET = 'Please setup a parent entity';
export const LINK_ENTITY_NAME_NOT_SET = 'Link entity name is required';
export const PARENT_ENTITY_NOT_VALID = 'Parent entity is not valid';
export const LINK_ENTITY_NAME_NOT_VALID = 'Link entity name is not valid';
export const COLUMN_ENTITY_NOT_VALID = 'The entity of this column is not valid';
export const PARENT_ENTITY_COULD_NOT_BE_CHECKED = 'Parent entity could not be checked';
export const LINK_ENTITY_COULD_NOT_BE_CHECKED = 'Link entity could not be checked';
export const COLUMN_ENTITY_COULD_NOT_BE_CHECKED = 'The entity of this column could not be checked';

const CONSEQUENCES: ReadonlySet<string> = new Set([
  PARENT_ENTITY_NOT_SET, LINK_ENTITY_NAME_NOT_SET,
  PARENT_ENTITY_NOT_VALID, LINK_ENTITY_NAME_NOT_VALID, COLUMN_ENTITY_NOT_VALID,
  PARENT_ENTITY_COULD_NOT_BE_CHECKED, LINK_ENTITY_COULD_NOT_BE_CHECKED, COLUMN_ENTITY_COULD_NOT_BE_CHECKED
]);

export function isConsequenceError(message: string): boolean {
  return CONSEQUENCES.has(message);
}

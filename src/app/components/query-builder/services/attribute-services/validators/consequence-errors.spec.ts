import {
  COLUMN_ENTITY_COULD_NOT_BE_CHECKED, COLUMN_ENTITY_NOT_VALID, LINK_ENTITY_COULD_NOT_BE_CHECKED, LINK_ENTITY_NAME_NOT_VALID,
  PARENT_ENTITY_COULD_NOT_BE_CHECKED, PARENT_ENTITY_NOT_VALID, isConsequenceError
} from './consequence-errors';

describe('consequence errors (PER-153)', () => {
  it('has a text for an entity that could not be checked next to each text for an entity that is not valid', () => {
    expect(PARENT_ENTITY_COULD_NOT_BE_CHECKED).toBe('Parent entity could not be checked');
    expect(LINK_ENTITY_COULD_NOT_BE_CHECKED).toBe('Link entity could not be checked');
    expect(COLUMN_ENTITY_COULD_NOT_BE_CHECKED).toBe('The entity of this column could not be checked');
  });

  it('keeps all six out of the list of errors that stop Execute', () => {
    for (const message of [
      PARENT_ENTITY_NOT_VALID, LINK_ENTITY_NAME_NOT_VALID, COLUMN_ENTITY_NOT_VALID,
      PARENT_ENTITY_COULD_NOT_BE_CHECKED, LINK_ENTITY_COULD_NOT_BE_CHECKED, COLUMN_ENTITY_COULD_NOT_BE_CHECKED
    ]) {
      expect(isConsequenceError(message)).withContext(message).toBeTrue();
    }
    expect(isConsequenceError('Could not check: offline')).toBeFalse();
  });
});

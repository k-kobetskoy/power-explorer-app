import { VALID_RESULT, invalidAt, mergeResults, tiedTo } from './validation-result';
import { errorsOf } from './node-errors';

describe('ValidationResult targets', () => {
  it('keep every error with the field it belongs to when results are merged', () => {
    const merged = mergeResults([
      invalidAt('first', 'name'),
      VALID_RESULT,
      { isValid: false, errors: ['loose'] },
      invalidAt('late', 'alias', { afterLeave: true })
    ]);

    expect(merged.errors).toEqual(['first', 'loose', 'late']);
    expect(errorsOf(merged)).toEqual([
      { message: 'first', field: 'name', afterLeave: false },
      { message: 'loose', field: '', afterLeave: false },
      { message: 'late', field: 'alias', afterLeave: true }
    ]);
  });

  it('carry what to do about an error that no input shows', () => {
    const merged = mergeResults([invalidAt('a', 'name'), invalidAt('b', '', { remedy: 'Delete it.' })]);

    expect(errorsOf(merged).map(error => error.remedy)).toEqual([undefined, 'Delete it.']);
  });

  it('are left out when no result has one', () => {
    expect(mergeResults([VALID_RESULT, { isValid: false, errors: ['x'] }]).targets).toBeUndefined();
  });

  it('are tied by the attribute that has no field of its own, never over one that has', () => {
    const tied = tiedTo(mergeResults([{ isValid: false, errors: ['a'] }, invalidAt('b', 'alias')]), 'name');

    expect(errorsOf(tied).map(error => error.field)).toEqual(['name', 'alias']);
    expect(tiedTo(VALID_RESULT, 'name')).toBe(VALID_RESULT);
  });
});

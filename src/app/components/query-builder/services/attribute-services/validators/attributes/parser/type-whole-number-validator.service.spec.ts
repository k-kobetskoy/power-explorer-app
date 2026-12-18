import { wholeNumberError } from './type-whole-number-validator.service';

describe('wholeNumberError', () => {
  it('accepts empty, 1, 5000 and a padded number for a limited value', () => {
    for (const value of ['', null, undefined, 1, '1', '5000', ' 10', 5000]) {
      expect(wholeNumberError(value, 5000)).toBe('');
    }
  });

  it('rejects 0, negatives, too large, fractions, text and exponents', () => {
    for (const value of ['0', '-1', '5001', '1.5', 'abc', '1e3']) {
      expect(wholeNumberError(value, 5000)).toContain('from 1 to 5000');
    }
    expect(wholeNumberError('abc', 5000)).toBe('Must be a whole number from 1 to 5000 (now "abc").');
  });

  it('has no upper bound without a max', () => {
    expect(wholeNumberError('1')).toBe('');
    expect(wholeNumberError('100000')).toBe('');
    expect(wholeNumberError('0')).toBe('Must be a whole number of 1 or more (now "0").');
  });
});

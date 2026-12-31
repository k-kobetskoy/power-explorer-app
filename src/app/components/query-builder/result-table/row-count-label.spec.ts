import { rowCountLabel } from './row-count-label';

describe('rowCountLabel', () => {
  it('is the plain count without a total', () => {
    expect(rowCountLabel(50, undefined)).toBe('50 rows');
    expect(rowCountLabel(50, null)).toBe('50 rows');
  });

  it('separates thousands as en-US does', () => {
    expect(rowCountLabel(48213, undefined)).toBe('48,213 rows');
    expect(rowCountLabel(500, { count: 3200, limitExceeded: false })).toBe('500 of 3,200 rows');
  });

  it('names the total', () => {
    expect(rowCountLabel(50, { count: 1234, limitExceeded: false })).toBe('50 of 1,234 rows');
  });

  it('says 5,000+ when the limit was exceeded and fewer rows are loaded', () => {
    expect(rowCountLabel(500, { count: null, limitExceeded: true })).toBe('500 of 5,000+ rows');
  });

  it('falls back to the plain count when 5000 rows or more are loaded and the total is unknown', () => {
    expect(rowCountLabel(5000, { count: null, limitExceeded: true })).toBe('5,000 rows');
    expect(rowCountLabel(5200, { count: null, limitExceeded: true })).toBe('5,200 rows');
  });
});

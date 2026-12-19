import { rowCountLabel } from './row-count-label';

describe('rowCountLabel', () => {
  it('is the plain count without a total', () => {
    expect(rowCountLabel(50, undefined, false)).toBe('50 rows');
    expect(rowCountLabel(50, null, true)).toBe('50 rows loaded, more are available');
  });

  it('names the total while more rows are available', () => {
    expect(rowCountLabel(50, { count: 1234, limitExceeded: false }, true)).toBe('50 of 1234 rows loaded');
  });

  it('names the total when everything is loaded', () => {
    expect(rowCountLabel(1234, { count: 1234, limitExceeded: false }, false)).toBe('1234 of 1234 rows');
  });

  it('says 5000+ when the limit was exceeded and fewer rows are loaded', () => {
    expect(rowCountLabel(50, { count: null, limitExceeded: true }, true)).toBe('50 of 5000+ rows loaded');
    expect(rowCountLabel(50, { count: null, limitExceeded: true }, false)).toBe('50 of 5000+ rows');
  });

  it('falls back to the plain count when 5000 rows or more are loaded and the total is unknown', () => {
    expect(rowCountLabel(5000, { count: null, limitExceeded: true }, true)).toBe('5000 rows loaded, more are available');
    expect(rowCountLabel(5200, { count: null, limitExceeded: true }, false)).toBe('5200 rows');
  });
});

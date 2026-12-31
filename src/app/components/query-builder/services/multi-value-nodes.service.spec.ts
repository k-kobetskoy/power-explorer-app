import { isPastedList, splitPastedList, splitTypedValues } from './multi-value-nodes.service';

describe('pasted text', () => {
  it('is a list when it has a line break or a tab', () => {
    expect(isPastedList('a\nb')).toBe(true);
    expect(isPastedList('a\r\nb')).toBe(true);
    expect(isPastedList('a\tb')).toBe(true);
    expect(isPastedList('Smith, John\n')).toBe(true);
  });

  it('is not a list without them', () => {
    expect(isPastedList('a, b')).toBe(false);
    expect(isPastedList('')).toBe(false);
    expect(isPastedList(undefined!)).toBe(false);
  });

  it('splits on lines and tabs, not on commas', () => {
    expect(splitPastedList('a\tb\r\nc\rd\n,\n')).toEqual(['a', 'b', 'c', 'd', ',']);
  });

  it('splits typed text on commas and drops the empty parts', () => {
    expect(splitTypedValues(' a, b ,, ')).toEqual(['a', 'b']);
  });
});

import { queryTimeLabel } from './query-time-label';

describe('queryTimeLabel', () => {
  it('shows milliseconds below a second', () => {
    expect(queryTimeLabel(0)).toBe('0 ms');
    expect(queryTimeLabel(340.4)).toBe('340 ms');
    expect(queryTimeLabel(999.4)).toBe('999 ms');
  });

  it('shows seconds with one decimal below a minute', () => {
    expect(queryTimeLabel(999.6)).toBe('1.0 s');
    expect(queryTimeLabel(1234)).toBe('1.2 s');
    expect(queryTimeLabel(59900)).toBe('59.9 s');
  });

  it('shows minutes and seconds from a minute on', () => {
    expect(queryTimeLabel(59960)).toBe('1 min 0 s');
    expect(queryTimeLabel(72000)).toBe('1 min 12 s');
    expect(queryTimeLabel(3599600)).toBe('60 min 0 s');
  });
});

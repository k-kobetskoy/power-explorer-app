import { likePattern, odataDate, odataLiteral, quoted } from './odata-literals';

describe('OData literals (PER-351)', () => {
  it('doubles the quote of a text', () => {
    expect(quoted(`O'Brien`)).toBe(`'O''Brien'`);
  });

  it.each([
    ['guid', '{B29AEC26-80EB-F111-84E7-7CED8DC695DB}', 'b29aec26-80eb-f111-84e7-7ced8dc695db'],
    ['integer', '007', '7'],
    ['number', '10.50', '10.50'],
    ['boolean', '1', 'true']
  ] as const)('writes a %s without quotes', (kind, value, text) => {
    expect(odataLiteral(value, kind)).toEqual({ text });
  });

  it('says why a value cannot be written', () => {
    expect(odataLiteral('ten', 'integer')).toHaveProperty('problem');
    expect(odataLiteral(' ', 'number')).toHaveProperty('problem');
  });

  it.each([
    ['DateOnly', '2026-03-15', '2026-03-15'],
    ['TimeZoneIndependent', '2026-03-15T08:30', '2026-03-15T08:30:00Z'],
    ['TimeZoneIndependent', '2026-03-15T08:30:00Z', '2026-03-15T08:30:00Z'],
    ['UserLocal', '2026-03-15T08:30:00Z', '2026-03-15T08:30:00Z'],
    ['UserLocal', '2026-03-15T08:30:00+02:00', '2026-03-15T08:30:00+02:00']
  ])('writes a date of a %s column: %s', (behavior, value, text) => {
    expect(odataDate(value, 'createdon', behavior)).toEqual({ text });
  });

  it.each([
    ['DateOnly', '2026-03-15T08:30'],
    ['TimeZoneIndependent', '2026-03-15T08:30:00+02:00'],
    ['UserLocal', '2026-03-15'],
    [undefined, '2026-03-15']
  ])('does not guess the time zone of a date of a %s column: %s', (behavior, value) => {
    expect(odataDate(value, 'createdon', behavior)).toHaveProperty('problem');
  });

  it('leaves a time of the user, which has no time zone, to the caller', () => {
    expect(odataDate('2026-3-15 8:30', 'createdon', 'UserLocal')).toEqual({ localTime: '2026-03-15T08:30:00' });
  });

  it.each([
    ['%ab%', 'contains', 'ab'],
    ['ab%', 'startswith', 'ab'],
    ['%ab', 'endswith', 'ab'],
    ['%%a_b%', 'contains', 'a_b'],
    ['a[0-9]%', 'startswith', 'a[0-9]'],
    ['%a%b%', 'contains', 'a%b'],
    ['%50[%]', 'endswith', '50[%]'],
    ['ab', 'eq', 'ab']
  ])('reads the pattern %s', (pattern, match, text) => {
    expect(likePattern(pattern)).toEqual({ match, text });
  });

  it.each(['%', '', 'a_b', 'a%b', 'a[b]', '%[%', 'ab '])('has no comparison for the pattern "%s"', pattern => {
    expect(likePattern(pattern)).toBeNull();
  });
});

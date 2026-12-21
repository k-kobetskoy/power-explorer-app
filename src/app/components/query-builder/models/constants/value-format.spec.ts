import { ValueKind } from './condition-operators';
import { booleanCode, checkValueFormat, valueInputFor, valueKindFor } from './value-format';

type Case = [text: string, ok: boolean];

// Every case was run on the sandbox (PER-147): ok means Dataverse runs the query, not ok that it answers 400
const CASES: Record<string, { kind: ValueKind; cases: Case[] }> = {
  'a whole number': {
    kind: 'integer',
    cases: [['1', true], ['-1', true], ['+1', true], ['01', true], [' 1 ', true], ['2147483647', true], ['-2147483648', true],
      ['1,5', false], ['1.5', false], ['abc', false], ['1e3', false], ['1 000', false], ['٣', false], ['2147483648', false], ['3000000000', false]]
  },
  'a decimal or money': {
    kind: 'number',
    cases: [['1', true], ['1.5', true], ['-1.5', true], ['+1.5', true], ['.5', true], ['5.', true], [' 1 ', true],
      ['1,5', false], ['1e3', false], ['abc', false], ['1.5.5', false], ['1 5', false]]
  },
  'a floating point number': {
    kind: 'float',
    cases: [['1.5', true], ['-1.5', true], ['1e3', true], ['1E3', true], ['1,5', false], ['abc', false], ['NaN', false]]
  },
  'a GUID': {
    kind: 'guid',
    cases: [['00000000-0000-0000-0000-000000000001', true], ['{00000000-0000-0000-0000-000000000001}', true],
      ['(00000000-0000-0000-0000-000000000001)', true], ['00000000000000000000000000000001', true], ['ABCDEF00-0000-0000-0000-000000000001', true],
      [' 00000000-0000-0000-0000-000000000001 ', true],
      ['{00000000-0000-0000-0000-000000000001', false], ['00000000-0000-0000-0000-000000000001}', false], ['00000000-0000-0000', false],
      ['00000000-0000-0000-0000-0000000000010', false], ['abc', false], ['0000000000000000000000000000000g', false]]
  },
  'a Boolean': {
    kind: 'boolean',
    cases: [['1', true], ['0', true], ['true', true], ['True', true], ['TRUE', true], ['false', true], [' 1 ', true],
      ['2', false], ['-1', false], ['1.0', false], ['yes', false], ['abc', false]]
  },
  'the code of an option': {
    kind: 'option',
    cases: [['1', true], ['0', true], ['-1', true], ['99999', true], [' 1 ', true], ['abc', false], ['1.5', false], ['99999999999', false]]
  },
  'a date and time': {
    kind: 'date',
    cases: [['2026-01-05', true], ['2026-01-05T10:00', true], ['2026-01-05T10:00:00Z', true], ['2026-01-05 10:00', true],
      ['2026-01-05T10:00:00.123+02:00', true], ['2026-1-5', true], ['1/5/2026', true], ['05.01.2026', true], ['2024-02-29', true],
      ['abc', false], ['2026', false], ['1', false], ['2026-02-30', false], ['2025-02-29', false], ['2026-13-01', false],
      ['2026-01-05T25:00', false], ['2026-01-05T10:61', false], ['0001-01-01', false], ['1700-01-01', false], ['13/13/2026', false]]
  },
  'a day': {
    kind: 'day',
    cases: [['2026-01-05', true], ['2026-01-05T10:00', true], ['abc', false], ['2026-02-30', false]]
  },
  'a count': {
    kind: 'count',
    cases: [['1', true], ['365', true], [' 7 ', true], ['0', false], ['-1', false], ['1.5', false], ['abc', false]]
  },
  'a count of fiscal periods or years': {
    kind: 'fiscalCount',
    cases: [['1', true], ['100', true], ['0', false], ['-1', false], ['101', false], ['1.5', false], ['abc', false]]
  },
  'a fiscal year': {
    kind: 'fiscalYear',
    cases: [['2026', true], ['1900', true], ['2100', true], ['1753', true], ['0', false], ['1', false], ['1752', false], ['10000', false],
      ['-2026', false], ['2026.5', false], ['abc', false]]
  },
  'text': {
    kind: 'text',
    cases: [['abc', true], ['1,5', true], ['', true]]
  },
};

describe('checkValueFormat', () => {
  for (const [name, { kind, cases }] of Object.entries(CASES)) {
    it(`takes ${name} as Dataverse does`, () => {
      for (const [text, ok] of cases) {
        expect(checkValueFormat(kind, text) === null).withContext(`${kind}: '${text}'`).toBe(ok);
      }
    });
  }

  it('says which value is wrong and what it should be', () => {
    expect(checkValueFormat('integer', '1,5')).toBe(`'1,5' is not a whole number.`);
    expect(checkValueFormat('integer', ' 1,5 ')).toBe(`'1,5' is not a whole number.`);
    expect(checkValueFormat('number', 'abc')).toBe(`'abc' is not a number.`);
    expect(checkValueFormat('guid', 'x')).toBe(`'x' is not a valid GUID.`);
    expect(checkValueFormat('boolean', '2')).toBe(`'2' is not a Boolean, use 1, 0, true or false.`);
    expect(checkValueFormat('date', 'abc')).toBe(`'abc' is not a valid date.`);
    expect(checkValueFormat('count', '0')).toBe(`'0' is not a whole number of 1 or more.`);
    expect(checkValueFormat('fiscalCount', '101')).toBe(`'101' is not a whole number from 1 to 100.`);
  });

  it('takes an empty or blank value for no error: a missing value is not a format problem', () => {
    for (const kind of ['integer', 'number', 'guid', 'boolean', 'date', 'count', 'fiscalYear'] as ValueKind[]) {
      expect(checkValueFormat(kind, '')).withContext(kind).toBeNull();
      expect(checkValueFormat(kind, '   ')).withContext(kind).toBeNull();
      expect(checkValueFormat(kind, undefined)).withContext(kind).toBeNull();
    }
  });
});

describe('valueKindFor', () => {
  it('follows the type of the column for an operator that takes a value of the column', () => {
    const kinds: [string, string, ValueKind][] = [
      ['eq', 'Integer', 'integer'], ['gt', 'Decimal', 'number'], ['eq', 'Money', 'number'], ['eq', 'Double', 'float'],
      ['eq', 'Boolean', 'boolean'], ['eq', 'Picklist', 'option'], ['eq', 'State', 'option'], ['eq', 'Status', 'option'],
      ['eq', 'Uniqueidentifier', 'guid'], ['eq', 'Lookup', 'guid'], ['in', 'Owner', 'guid'], ['eq', 'Customer', 'guid'],
      ['eq', 'DateTime', 'date'], ['between', 'DateTime', 'date'], ['eq', 'String', 'text'], ['like', 'Memo', 'text'],
      ['eq', 'MultiSelectPicklist', 'option'], ['in', 'MultiSelectPicklist', 'option'], ['contain-values', 'MultiSelectPicklist', 'option'],
      ['not-contain-values', 'MultiSelectPicklist', 'option'],
    ];
    for (const [operator, type, kind] of kinds) {
      expect(valueKindFor(operator, type)).withContext(`${operator} on ${type}`).toBe(kind);
    }
  });

  it('is fixed by the operator for a count, a fiscal year or a day, and the case of the operator does not matter', () => {
    expect(valueKindFor('last-x-days', 'DateTime')).toBe('count');
    expect(valueKindFor('LAST-X-DAYS', 'DateTime')).toBe('count');
    expect(valueKindFor('last-x-fiscal-years', 'DateTime')).toBe('fiscalCount');
    expect(valueKindFor('in-fiscal-year', 'DateTime')).toBe('fiscalYear');
    expect(valueKindFor('in-fiscal-period', 'DateTime')).toBe('integer');
    expect(valueKindFor('on', 'DateTime')).toBe('day');
    expect(valueKindFor('on-or-after', 'DateTime')).toBe('day');
  });

  it('has no kind when there is no value, no such operator, or the form does not offer the operator for the type', () => {
    expect(valueKindFor('null', 'Integer')).toBeUndefined();
    expect(valueKindFor('eq-userid', 'Owner')).toBeUndefined();
    expect(valueKindFor('zz', 'Integer')).toBeUndefined();
    expect(valueKindFor('', 'Integer')).toBeUndefined();
    expect(valueKindFor('like', 'Integer')).toBeUndefined();
    expect(valueKindFor('last-x-days', 'Integer')).toBeUndefined();
    expect(valueKindFor('not-on', 'DateTime')).toBeUndefined();
    expect(valueKindFor('neq', 'Integer')).toBeUndefined();
    expect(valueKindFor('eq', 'Virtual')).toBeUndefined();
    expect(valueKindFor('null', 'MultiSelectPicklist')).toBeUndefined();
    expect(valueKindFor('contain-values', 'Picklist')).toBeUndefined();
    expect(valueKindFor('contain-values', 'File')).toBeUndefined();
  });

  it('checks the values of a multi-select choice column as numbers of options (PER-215)', () => {
    const kind = valueKindFor('contain-values', 'MultiSelectPicklist');

    expect(checkValueFormat(kind, '727000000')).toBeNull();
    expect(checkValueFormat(kind, '727000000,727000002')).toBe("'727000000,727000002' is not the number of an option.");
    expect(checkValueFormat(kind, 'red')).toBe("'red' is not the number of an option.");
  });
});

describe('booleanCode', () => {
  it('maps true and false, any case, to the options 1 and 0', () => {
    for (const text of ['1', 'true', 'True', 'TRUE', ' true ']) expect(booleanCode(text)).withContext(text).toBe('1');
    for (const text of ['0', 'false', 'False', ' 0 ']) expect(booleanCode(text)).withContext(text).toBe('0');
    expect(booleanCode(1)).toBe('1');
    expect(booleanCode(0)).toBe('0');
  });

  it('knows nothing about other text', () => {
    for (const text of ['2', 'yes', '', 'abc', null, undefined]) expect(booleanCode(text)).withContext(String(text)).toBeUndefined();
  });
});

describe('valueInputFor', () => {
  it('gives a date without a time to a day, a date with a time to a date, a text input to the rest', () => {
    expect(valueInputFor('day')).toEqual({ type: 'date', placeholder: 'Choose a date' });
    expect(valueInputFor('date')).toEqual({ type: 'datetime-local', placeholder: 'Choose a date and time' });
    expect(valueInputFor('count')?.type).toBe('text');
    expect(valueInputFor('guid')?.placeholder).toBe('Enter GUID or ID value');
    expect(valueInputFor('number')?.placeholder).toBe('Enter numeric value');
    expect(valueInputFor('boolean')).toBeUndefined();
    expect(valueInputFor(undefined)).toBeUndefined();
  });
});

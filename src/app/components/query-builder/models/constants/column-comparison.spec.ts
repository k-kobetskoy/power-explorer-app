import { comparesColumns, parseColumnReference, sameColumnType } from './column-comparison';

describe('column comparison (PER-173)', () => {
  it('lets only Equal, Not Equal, Greater Than, Greater Equal, Less Than and Less Equal compare columns', () => {
    for (const operator of ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'EQ', ' ne ']) {
      expect(comparesColumns(operator)).withContext(operator).toBeTrue();
    }
    for (const operator of ['like', 'in', 'null', 'between', 'on', '', undefined]) {
      expect(comparesColumns(operator)).withContext(String(operator)).toBeFalse();
    }
  });

  it('splits a column name at the first dot into the alias and the column', () => {
    expect(parseColumnReference('fullname')).toEqual({ alias: '', column: 'fullname' });
    expect(parseColumnReference(' pc.fullname ')).toEqual({ alias: 'pc', column: 'fullname' });
    expect(parseColumnReference('pc.')).toEqual({ alias: 'pc', column: '' });
    expect(parseColumnReference(undefined)).toEqual({ alias: '', column: '' });
  });

  it('compares a type with itself', () => {
    expect(sameColumnType('String', 'String')).toBeTrue();
    expect(sameColumnType('String', 'Money')).toBeFalse();
    expect(sameColumnType('BigInt', 'BigInt')).toBeTrue();
  });

  it('compares the types that the sandbox compared in both directions', () => {
    for (const [first, second] of [['String', 'Memo'], ['Integer', 'Picklist'], ['Integer', 'Status'], ['State', 'Status'], ['Decimal', 'Money'],
      ['Lookup', 'Owner'], ['Customer', 'Uniqueidentifier'], ['Lookup', 'Uniqueidentifier']]) {
      expect(sameColumnType(first, second)).withContext(first + ' ' + second).toBeTrue();
      expect(sameColumnType(second, first)).withContext(second + ' ' + first).toBeTrue();
    }
  });

  it('keeps apart the types that the sandbox refused to compare', () => {
    for (const [first, second] of [['Integer', 'BigInt'], ['Double', 'Decimal'], ['Double', 'Money'], ['String', 'Integer'], ['Boolean', 'Integer'], ['DateTime', 'String'], ['Lookup', 'String']]) {
      expect(sameColumnType(first, second)).withContext(first + ' ' + second).toBeFalse();
    }
  });
});

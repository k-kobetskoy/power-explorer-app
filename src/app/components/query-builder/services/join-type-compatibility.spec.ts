import { joinTypeWarnings } from './join-type-compatibility';

const column = (name: string, attributeType: string) => ({ name, attributeType });

describe('joinTypeWarnings', () => {
  const groups: Record<string, string[]> = {
    guid: ['Uniqueidentifier', 'Lookup', 'Owner', 'Customer'],
    text: ['String', 'Memo', 'EntityName'],
    number: ['Integer', 'BigInt', 'Decimal', 'Double', 'Money', 'Picklist', 'State', 'Status'],
    boolean: ['Boolean'],
    dateTime: ['DateTime'],
    multiSelect: ['MultiSelectPicklist'],
    file: ['File']
  };

  for (const [group, types] of Object.entries(groups)) {
    it(`accepts every pair inside the ${group} group`, () => {
      for (const a of types) {
        for (const b of types) {
          expect(joinTypeWarnings(column('a', a), column('b', b))).toEqual([]);
        }
      }
    });
  }

  it('warns for every pair of different groups', () => {
    const names = Object.keys(groups);
    for (const first of names) {
      for (const second of names.filter(name => name !== first)) {
        expect(joinTypeWarnings(column('a', groups[first][0]), column('b', groups[second][0])).length, `${first} / ${second}`).toBe(1);
      }
    }
  });

  it('words the mismatch with both columns and types, without a full stop', () => {
    expect(joinTypeWarnings(column('pet_projectid', 'Uniqueidentifier'), column('pet_estimatehours', 'Decimal'))).toEqual([
      `'pet_projectid' (Uniqueidentifier) and 'pet_estimatehours' (Decimal) have different types, so the join may fail or run slowly`
    ]);
  });

  it('warns about a MultiSelect joined to a Uniqueidentifier, which Dataverse rejects, and not about two MultiSelect columns (PER-215)', () => {
    expect(joinTypeWarnings(column('pet_projectid', 'Uniqueidentifier'), column('pet_channels', 'MultiSelectPicklist'))).toEqual([
      `'pet_projectid' (Uniqueidentifier) and 'pet_channels' (MultiSelectPicklist) have different types, so the join may fail or run slowly`
    ]);
    expect(joinTypeWarnings(column('pet_channels', 'MultiSelectPicklist'), column('pet_channels', 'MultiSelectPicklist'))).toEqual([]);
  });

  it('says nothing about an EntityName joined to text, as before (PER-215)', () => {
    expect(joinTypeWarnings(column('owneridtype', 'EntityName'), column('name', 'String'))).toEqual([]);
  });

  it('reports a PartyList column on one side only, instead of the mismatch', () => {
    expect(joinTypeWarnings(column('to', 'PartyList'), column('id', 'Uniqueidentifier'))).toEqual([
      `'to' is a PartyList column and can't be used in a join`
    ]);
    expect(joinTypeWarnings(column('id', 'Uniqueidentifier'), column('cc', 'PartyList'))).toEqual([
      `'cc' is a PartyList column and can't be used in a join`
    ]);
  });

  it('reports a PartyList column on each side that has one', () => {
    expect(joinTypeWarnings(column('to', 'PartyList'), column('cc', 'PartyList'))).toEqual([
      `'to' is a PartyList column and can't be used in a join`,
      `'cc' is a PartyList column and can't be used in a join`
    ]);
  });

  it('says nothing about an unknown, empty or missing type', () => {
    expect(joinTypeWarnings(column('a', 'Virtual'), column('b', 'Integer'))).toEqual([]);
    expect(joinTypeWarnings(column('a', 'Integer'), column('b', ''))).toEqual([]);
    expect(joinTypeWarnings(column('a', undefined!), column('b', 'String'))).toEqual([]);
    expect(joinTypeWarnings(null, column('b', 'String'))).toEqual([]);
    expect(joinTypeWarnings(column('a', 'CalendarRules'), column('b', 'Lookup'))).toEqual([]);
  });
});

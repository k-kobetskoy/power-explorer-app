import { ResultRow, buildResultModel } from '../services/result-table/result-rows';
import { matchingRows, searchTexts } from './row-filter';

describe('row filter', () => {
  const cell = (name: string, raw: string, formatted?: string) =>
    [name, { attributeLogicalName: name, attributeRawValue: raw, attributeFormattedValue: formatted }] as const;
  const column = (name: string) => ({ logicalName: name, displayName: name, type: 'String' });
  const { rows } = buildResultModel({
    header: { name: column('name'), state: column('state') },
    rows: [['Contoso', '0', 'Active'], ['Fabrikam', '1', 'Inactive']].map(([name, state, label], rowIndex) => ({
      rowIndex,
      attributes: new Map([cell('name', name), cell('state', state, label)]),
      rowJson: {},
      dataverseRowLink: ''
    }))
  });

  const matches = (filter: string, columns = ['name', 'state'], formatted = true): number[] =>
    matchingRows(rows, searchTexts(rows, columns, formatted), filter).map((row: ResultRow) => row.number);

  it('finds a part of a value without regard to case', () => {
    expect(matches('NTOS')).toEqual([1]);
    expect(matches('active')).toEqual([1, 2]);
  });

  it('searches the values as they are shown', () => {
    expect(matches('inactive')).toEqual([2]);
    expect(matches('inactive', ['name', 'state'], false)).toEqual([]);
    expect(matches('1', ['state'], false)).toEqual([2]);
  });

  it('searches only the given columns, so the row number never matches', () => {
    expect(matches('active', ['name'])).toEqual([]);
    expect(matches('2')).toEqual([]);
  });

  it('does not match over the border of two cells', () => {
    expect(matches('contosoactive')).toEqual([]);
  });
});

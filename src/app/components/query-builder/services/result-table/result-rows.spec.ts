import { MatTableRawData } from '../xml-executor.service';
import { buildResultModel, headerTooltip, ROW_NUMBER_COLUMN } from './result-rows';

describe('buildResultModel', () => {
  const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const attr = (name: string, raw: any, formatted?: string, link?: string) =>
    [name, { attributeLogicalName: name, attributeRawValue: raw, attributeFormattedValue: formatted, link }] as const;

  const result: MatTableRawData = {
    header: {
      name: { logicalName: 'name', displayName: 'Account Name', type: 'String' },
      revenue: { logicalName: 'revenue', displayName: 'Annual Revenue', type: 'Money' },
      _parentid_value: { logicalName: '_parentid_value', displayName: 'Parent', type: 'Lookup' },
      accountid: { logicalName: 'accountid', displayName: 'Account', type: 'Uniqueidentifier' },
      note: { logicalName: 'note', displayName: '', type: 'Memo' }
    },
    rows: [
      {
        rowIndex: 0,
        attributes: new Map([
          attr('name', 'ACC-10230'),
          attr('revenue', 1500, '$1,500.00'),
          attr('_parentid_value', guid, 'Contoso', 'https://org.example.com/x'),
          attr('accountid', guid),
          attr('note', '')
        ]),
        rowJson: { name: 'ACC-10230' },
        dataverseRowLink: 'https://org.example.com/row/1'
      },
      { rowIndex: 1, attributes: new Map([attr('name', 'ACC-2')]), rowJson: {}, dataverseRowLink: '' }
    ]
  };

  const model = buildResultModel(result);
  const cell = (row: number, column: string) => model.rows[row].cells[column];

  it('puts the row number first and keeps the order of the header', () => {
    expect(model.columns.map(column => column.key)).toEqual([ROW_NUMBER_COLUMN, 'name', 'revenue', '_parentid_value', 'accountid', 'note']);
    expect(model.columns[0].name.formatted).toBe('#');
    expect(model.columns[0].description).toBeUndefined();
  });

  it('numbers the rows from 1 and keeps the original row', () => {
    expect(model.rows.map(row => row.number)).toEqual([1, 2]);
    expect(model.rows[0].rowData).toBe(result.rows[0]);
  });

  it('describes the type of each column', () => {
    const typeLabels = model.columns.map(column => column.description?.typeLabel);
    expect(typeLabels).toEqual([undefined, 'Text', 'Currency', 'Lookup', 'Unique identifier', 'Multiline text']);
    expect(model.columns[2].description!.numeric).toBe(true);
  });

  it('works out the text of a cell for formatted and for raw values', () => {
    expect(cell(0, 'revenue').formatted.text).toBe('$1,500.00');
    expect(cell(0, 'revenue').raw.text).toBe('1500');
    expect(cell(0, 'name').formatted.text).toBe('ACC-10230');
    expect(cell(0, 'name').raw.text).toBe('ACC-10230');
  });

  it('tells a GUID by the text that is shown, in both modes', () => {
    expect(cell(0, '_parentid_value').formatted.isGuid).toBe(false);
    expect(cell(0, '_parentid_value').raw.isGuid).toBe(true);
    expect(cell(0, 'accountid').formatted.isGuid).toBe(true);
    expect(cell(0, 'accountid').raw.isGuid).toBe(true);
    expect(cell(0, 'name').raw.isGuid).toBe(false);
  });

  it('marks a cell whose formatted value differs from the raw one', () => {
    expect(cell(0, 'revenue').hasFormattedValue).toBe(true);
    expect(cell(0, '_parentid_value').hasFormattedValue).toBe(true);
    expect(cell(0, 'name').hasFormattedValue).toBe(false);
  });

  it('marks empty and missing cells', () => {
    expect(cell(0, 'note').empty).toBe(true);
    expect(cell(0, 'name').empty).toBe(false);
    // a row that has no value in the column
    expect(cell(1, 'revenue').empty).toBe(true);
    expect(cell(1, 'revenue').formatted.text).toBe('');
    expect(cell(1, 'revenue').raw.text).toBe('');
    expect(cell(1, 'revenue').hasFormattedValue).toBe(false);
    expect(cell(1, 'revenue').raw.isGuid).toBe(false);
  });

  it('keeps the link of a lookup', () => {
    expect(cell(0, '_parentid_value').link).toBe('https://org.example.com/x');
    expect(cell(0, 'name').link).toBeUndefined();
  });

  it('names the headers in both modes, falling back to the column key', () => {
    const [, name, , , , note] = model.columns;
    expect(name.name).toEqual({ formatted: 'Account Name', raw: 'name' });
    expect(note.name).toEqual({ formatted: 'note', raw: 'note' });
  });

  it('builds the header tooltip in both modes, with and without the type', () => {
    const [, name, revenue, , , note] = model.columns;
    expect(headerTooltip(revenue, true, true)).toBe('Currency · revenue');
    expect(headerTooltip(revenue, false, true)).toBe('Currency · Annual Revenue');
    expect(headerTooltip(name, true, false)).toBe('name');
    expect(headerTooltip(note, false, true)).toBe('Multiline text');
    expect(headerTooltip(model.columns[0], true, true)).toBe('');
  });

  it('makes the cells of a row on the first read and keeps them', () => {
    const reads = vi.spyOn(result.rows[0].attributes, 'get');
    const [row] = buildResultModel(result).rows;
    expect(reads).not.toHaveBeenCalled();

    expect(row.cells).toBe(row.cells);
    expect(reads).toHaveBeenCalledTimes(Object.keys(result.header).length);
  });

  it('handles a result without rows or a header', () => {
    expect(buildResultModel({ header: undefined!, rows: undefined! }).rows).toEqual([]);
  });
});

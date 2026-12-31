import { ResultRow, buildResultModel } from '../services/result-table/result-rows';
import { ExportColumn, csvFileName, toCsv, toTsv } from './row-export';

const column = (key: string, numeric = false): ExportColumn => ({ key, name: key, numeric });

/** One row per value of the column "value"; a value is [raw, formatted] */
function rowsOf(...values: [unknown, string?][]): ResultRow[] {
  return buildResultModel({
    header: { value: { logicalName: 'value', displayName: 'Value', type: undefined } },
    rows: values.map(([raw, formatted], rowIndex) => ({
      rowIndex,
      attributes: new Map([['value', { attributeLogicalName: 'value', attributeRawValue: raw as string, attributeFormattedValue: formatted }]]),
      rowJson: {},
      dataverseRowLink: ''
    }))
  }).rows;
}

/** The exported text of one value, without the header */
const exported = (value: [unknown, string?], numeric = false, formatted = true): string =>
  toTsv([column('value', numeric)], rowsOf(value), formatted).slice('value\r\n'.length);

describe('row export', () => {
  const table = buildResultModel({
    header: { name: { logicalName: 'name', displayName: 'Name', type: undefined }, city: { logicalName: 'city', displayName: 'City', type: undefined } },
    rows: [['Contoso, Ltd.', 'Київ'], ['A "quoted"; name', 'two\nlines']].map(([name, city], rowIndex) => ({
      rowIndex,
      attributes: new Map([
        ['name', { attributeLogicalName: 'name', attributeRawValue: name }],
        ['city', { attributeLogicalName: 'city', attributeRawValue: city }]
      ]),
      rowJson: {},
      dataverseRowLink: ''
    }))
  }).rows;
  const columns: ExportColumn[] = [{ key: 'name', name: 'Name', numeric: false }, { key: 'city', name: 'City, "town"', numeric: false }];

  it('writes a CSV file with the byte order mark, CRLF lines and quotes where the comma needs them', () => {
    expect(toCsv(columns, table, true, ',')).toBe(
      '\uFEFFName,"City, ""town"""\r\n"Contoso, Ltd.",Київ\r\n"A ""quoted""; name","two\nlines"\r\n');
  });

  it('quotes by the separator that was chosen', () => {
    expect(toCsv(columns, table, true, ';')).toBe(
      '\uFEFFName;"City, ""town"""\r\nContoso, Ltd.;Київ\r\n"A ""quoted""; name";"two\nlines"\r\n');
  });

  it('keeps a BOM, Cyrillic text and no separator of its own in an empty result', () => {
    expect(toCsv([column('value')], [], true, ',')).toBe('\uFEFFvalue\r\n');
  });

  it('writes tab separated text that keeps a line break inside its cell', () => {
    expect(toTsv(columns, table, true)).toBe(
      'Name\t"City, ""town"""\r\nContoso, Ltd.\tКиїв\r\n"A ""quoted""; name"\t"two\nlines"');
    expect(exported(['a\tb'])).toBe('"a\tb"');
  });

  it('takes the formatted or the raw value, whichever the table shows', () => {
    expect(exported([1500, '$1,500.00'], true, true)).toBe('$1,500.00');
    expect(exported([1500.5, '$1,500.50'], true, false)).toBe('1500.5');
  });

  it.each(['=1+1', '+380441234567', '-abc', '@SUM(A1)', '-2+3', '-1+cmd|\' /C calc\'!A0'])('keeps %s from being a formula', text => {
    expect(exported([text])).toBe(`'${text}`);
  });

  it('keeps a tab or a return in front of a formula from hiding it', () => {
    expect(exported(['\t=1'])).toBe('"\'\t=1"');
    expect(exported(['\r=1'])).toBe('"\'\r=1"');
  });

  it('guards a text that starts like a number, as a phone does', () => {
    expect(exported(['-5'])).toBe('\'-5');
    expect(exported(['+380 44 123'])).toBe('\'+380 44 123');
  });

  it('leaves numbers as they are', () => {
    expect(exported([-5, '-5'], true)).toBe('-5');
    expect(exported([-5, '-$5.00'], true)).toBe('-$5.00');
    expect(exported([-1234.5, '-1 234,50 грн'], true)).toBe('-1 234,50 грн');
    expect(exported([-1e-7], true, false)).toBe('-1e-7');
  });

  it('leaves numbers of a column of an unknown type as they are', () => {
    expect(exported([-5])).toBe('-5');
    expect(exported([-5, '-$5.00'])).toBe('-$5.00');
    expect(exported([-5, '-R$ 5,00'])).toBe('-R$ 5,00');
    expect(exported([-5, '-5,00 грн'])).toBe('-5,00 грн');
    expect(exported([-5, '-CHF 5.00'])).toBe('-CHF 5.00');
  });

  it('guards the label of a choice, although its raw value is a number', () => {
    expect(exported([3, '-Not set-'])).toBe('\'-Not set-');
    expect(exported([3, '=HYPERLINK("x")'])).toBe('"\'=HYPERLINK(""x"")"');
    expect(exported([3, '-A1'])).toBe('\'-A1');
    expect(exported([3, '-1+1'])).toBe('\'-1+1');
  });

  it('guards the names of the columns too', () => {
    expect(toTsv([{ key: 'value', name: '=name', numeric: true }], [], true)).toBe('\'=name');
  });

  it('names the file by the table and the local time', () => {
    const at = new Date(2026, 0, 5, 9, 7);

    expect(csvFileName('account', at)).toBe('account 2026-01-05 09-07.csv');
    expect(csvFileName(undefined, at)).toBe('result 2026-01-05 09-07.csv');
  });
});

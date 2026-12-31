import { ColumnDescription, cellText, describeColumn, isGuidText } from '../../result-table/result-columns';
import { CellData, RowData } from './shape-result';
import { MatTableRawData } from '../xml-executor.service';

/** The key of the first column, the row number. It is shown as "#". */
export const ROW_NUMBER_COLUMN = 'No.';

/** One value for each of the two ways the table shows its values */
export interface ByValueFormat<T> {
  formatted: T;
  raw: T;
}

export interface ResultColumn {
  key: string;
  /** Unlike the key it stays when more rows arrive, so the layout of the table is kept by it */
  id: string;
  /** Undefined for the row number */
  description?: ColumnDescription;
  name: ByValueFormat<string>;
  /** The second line of the header tooltip: the logical name with formatted values, the display name with raw ones */
  secondName: ByValueFormat<string>;
}

export interface ResultCellText {
  text: string;
  /** The text is a GUID: it is set in monospace */
  isGuid: boolean;
}

export interface ResultCell extends ByValueFormat<ResultCellText> {
  /** The formatted value differs from the raw one */
  hasFormattedValue: boolean;
  /** The row has no value in the column, or an empty one */
  empty: boolean;
  /** The record a lookup points to */
  link?: string;
}

export interface ResultRow {
  /** Counted from 1 */
  number: number;
  rowData: RowData;
  /**
   * By the key of each column of the header. Made on the first read and kept: read them only for rows on screen,
   * and use `textsReader` to go over many rows.
   */
  readonly cells: { [column: string]: ResultCell };
}

export interface ResultModel {
  /** The row number first, then the columns of the header in the order of the query */
  columns: ResultColumn[];
  rows: ResultRow[];
}

function toCellText(cell: CellData | undefined, showFormattedValues: boolean): ResultCellText {
  const text = cellText(cell, showFormattedValues);
  return { text, isGuid: isGuidText(text) };
}

function toCell(cell: CellData | undefined): ResultCell {
  return {
    formatted: toCellText(cell, true),
    raw: toCellText(cell, false),
    hasFormattedValue: !!(cell?.attributeFormattedValue && cell.attributeFormattedValue !== cell.attributeRawValue),
    empty: !cell || cell.attributeRawValue === '',
    link: cell?.link
  };
}

class LazyResultRow implements ResultRow {
  private madeCells: ResultRow['cells'] | undefined;

  constructor(readonly number: number, readonly rowData: RowData, private readonly keys: readonly string[]) {}

  get cells(): ResultRow['cells'] {
    return this.madeCells ??= Object.fromEntries(this.keys.map(key => [key, toCell(this.rowData.attributes?.get(key))]));
  }
}

/**
 * What the table shows of a result: the types of the columns and the names of the headers, worked out once, and the
 * texts of the cells of a row, worked out when the row is shown. Both formatted and raw values are kept, so showing
 * one or the other is a choice, not a rebuild.
 */
export function buildResultModel(result: MatTableRawData): ResultModel {
  const header = result.header || {};
  const keys = Object.keys(header);

  const columns: ResultColumn[] = [
    { key: ROW_NUMBER_COLUMN, id: ROW_NUMBER_COLUMN, name: { formatted: '#', raw: '#' }, secondName: { formatted: '', raw: '' } },
    ...keys.map((key): ResultColumn => ({
      key,
      id: header[key]?.id ?? key,
      description: describeColumn(header[key]?.type, key),
      name: { formatted: header[key]?.displayName || key, raw: header[key]?.logicalName || key },
      secondName: { formatted: header[key]?.logicalName || '', raw: header[key]?.displayName || '' }
    }))
  ];

  const rows = (result.rows || []).map((rowData, index): ResultRow => new LazyResultRow(index + 1, rowData, keys));

  return { columns, rows };
}

/** The tooltip of a header: "type · second name" when the header shows an icon, only the second name with a caption */
export function headerTooltip(column: ResultColumn, showFormattedValues: boolean, includeType: boolean): string {
  const secondName = showFormattedValues ? column.secondName.formatted : column.secondName.raw;
  return [includeType ? column.description?.typeLabel : '', secondName].filter(Boolean).join(' · ');
}

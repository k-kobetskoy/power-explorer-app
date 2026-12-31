import { ResultRow } from '../services/result-table/result-rows';
import { textsReader } from '../services/result-table/shape-result';
import { safeFileName } from '../../../services/file.service';

export interface ExportColumn {
  key: string;
  name: string;
  /** A column of numbers or money */
  numeric: boolean;
}

export type CsvSeparator = ',' | ';';

/** Excel reads a CSV file as UTF-8 only with this mark */
const BYTE_ORDER_MARK = '\uFEFF';
const LINE_END = '\r\n';

/** Excel takes such a text for a formula */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * A signed amount such as "-5", "-$5.00" or "-1 234,50 Kč". A column of an unknown type can hold numbers, and a
 * choice has a number as its raw value and any text as its label: only a text like this is safe to leave as it is.
 */
const SIGNED_AMOUNT = /^[+-]\s?(?:\p{L}{0,3}\p{Sc}\s?|\p{L}{2,4}\.?\s)?\d[\d\s.,'’]*(?:\s?\p{Sc}|\s\p{L}{1,4}\.?|\s?%)?$/u;

/** A text that Excel must not run: an apostrophe in front keeps it a text */
const guarded = (text: string): string => FORMULA_START.test(text) ? `'${text}` : text;

function exportedText(row: ResultRow, column: ExportColumn, text: string): string {
  if (!FORMULA_START.test(text)) return text;

  const raw: unknown = row.rowData.attributes.get(column.key)?.attributeRawValue;
  const isNumber = typeof raw === 'number' && (column.numeric || text === String(raw) || SIGNED_AMOUNT.test(text));

  return isNumber ? text : guarded(text);
}

function delimited(columns: readonly ExportColumn[], rows: readonly ResultRow[], formatted: boolean, separator: string): string {
  const needsQuotes = new RegExp(`[${separator}"\r\n]`);
  const field = (text: string): string => needsQuotes.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  const header = columns.map(column => field(guarded(column.name))).join(separator);
  const read = textsReader(columns.map(column => column.key), formatted);
  const lines = rows.map(row =>
    read(row.rowData.attributes).map((text, index) => field(exportedText(row, columns[index], text))).join(separator));

  return [header, ...lines].join(LINE_END);
}

/** The text of a CSV file with the names of the columns in its first line */
export const toCsv = (columns: readonly ExportColumn[], rows: readonly ResultRow[], formatted: boolean, separator: CsvSeparator): string =>
  BYTE_ORDER_MARK + delimited(columns, rows, formatted, separator) + LINE_END;

/** Tab separated text: Excel pastes it column by column */
export const toTsv = (columns: readonly ExportColumn[], rows: readonly ResultRow[], formatted: boolean): string =>
  delimited(columns, rows, formatted, '\t');

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** "account 2026-12-28 14-32.csv", in local time */
export function csvFileName(entityName: string | undefined, now: Date): string {
  const date = `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`;
  const time = `${twoDigits(now.getHours())}-${twoDigits(now.getMinutes())}`;

  return `${safeFileName(`${entityName ?? 'result'} ${date} ${time}`, 'result')}.csv`;
}

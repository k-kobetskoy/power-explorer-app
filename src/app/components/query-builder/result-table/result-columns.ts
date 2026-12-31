/** The icon names are lucide icons registered by the result table. */
export interface ColumnDescription {
  /** Name of the lucide icon shown in the header, null when the type is unknown */
  icon: string | null;
  /** Human readable name of the type, '' when the type is unknown */
  typeLabel: string;
  /** Right aligned, tabular figures */
  numeric: boolean;
  /** Tabular figures without right alignment (dates) */
  tabular: boolean;
}

const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NO_TYPE: ColumnDescription = { icon: null, typeLabel: '', numeric: false, tabular: false };
const TEXT: ColumnDescription = { icon: 'lucideType', typeLabel: 'Text', numeric: false, tabular: false };
const MULTILINE: ColumnDescription = { icon: 'lucideText', typeLabel: 'Multiline text', numeric: false, tabular: false };
const NUMBER: ColumnDescription = { icon: 'lucideHash', typeLabel: 'Number', numeric: true, tabular: true };
const CURRENCY: ColumnDescription = { icon: 'lucideBanknote', typeLabel: 'Currency', numeric: true, tabular: true };
const YES_NO: ColumnDescription = { icon: 'lucideToggleLeft', typeLabel: 'Yes/No', numeric: false, tabular: false };
const DATE_TIME: ColumnDescription = { icon: 'lucideCalendar', typeLabel: 'Date and time', numeric: false, tabular: true };
const LOOKUP: ColumnDescription = { icon: 'lucideLink', typeLabel: 'Lookup', numeric: false, tabular: false };
const UNIQUE_IDENTIFIER: ColumnDescription = { icon: 'lucideKeyRound', typeLabel: 'Unique identifier', numeric: false, tabular: false };
const CHOICE: ColumnDescription = { icon: 'lucideList', typeLabel: 'Choice', numeric: false, tabular: false };

/** Every icon a description can name, for `provideIcons` */
export const COLUMN_ICON_NAMES: readonly string[] = [TEXT, MULTILINE, NUMBER, CURRENCY, YES_NO, DATE_TIME, LOOKUP, UNIQUE_IDENTIFIER, CHOICE]
  .flatMap(description => description.icon ?? []);

/** How a column is drawn, by its Dataverse attribute type (compared without case) and its name */
export function describeColumn(type: string | undefined, columnName: string): ColumnDescription {
  switch (type?.toLowerCase()) {
    case 'string': return TEXT;
    case 'memo': return MULTILINE;
    case 'integer':
    case 'bigint':
    case 'decimal':
    case 'double': return NUMBER;
    case 'money': return CURRENCY;
    case 'boolean': return YES_NO;
    case 'datetime': return DATE_TIME;
    case 'lookup':
    case 'customer':
    case 'owner': return LOOKUP;
    case 'uniqueidentifier': return UNIQUE_IDENTIFIER;
    case 'picklist':
    case 'state':
    case 'status':
    case 'multiselectpicklist': return CHOICE;
  }

  // A column without a type that is named like a lookup value (_accountid_value)
  return !type && /^_.+_value$/.test(columnName) ? LOOKUP : NO_TYPE;
}

/** True for a GUID: it is set in monospace when it is the text that is shown, whatever the type of the column */
export function isGuidText(text: string | null | undefined): boolean {
  return typeof text === 'string' && GUID_PATTERN.test(text);
}

/** The text of a cell: the formatted value when it is asked for and there is one, the raw value otherwise */
export function cellText(
  cell: { attributeRawValue?: any; attributeFormattedValue?: any } | null | undefined,
  showFormattedValues: boolean
): string {
  const value = showFormattedValues && cell?.attributeFormattedValue ? cell.attributeFormattedValue : cell?.attributeRawValue;
  return value === undefined || value === null ? '' : String(value);
}

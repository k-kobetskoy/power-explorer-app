import { AttributeType } from './dataverse/attribute-types';
import { ValueKind, findOperator } from './condition-operators';

// What Dataverse accepts was found out on a sandbox (PER-147). A text that it runs is never an error here.

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const FISCAL_COUNT_MAX = 100;
const FISCAL_YEAR_MIN = 1753;
const FISCAL_YEAR_MAX = 2100;
const FIRST_YEAR = 1753;

const WHOLE_NUMBER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const FLOAT = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const HEX_GUID = /^[0-9a-f]{32}$/i;
const DASHED_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOOLEAN = /^(1|0|true|false)$/i;
const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;
const NUMERIC_DATE = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/;

/** The kind of value of an operator on a column, or undefined when nothing is checked: no value, an operator the form does not offer for the type. */
export function valueKindFor(operator: string, attributeType: string): ValueKind | undefined {
  const definition = findOperator(operator);
  if (!definition || definition.values === 'none' || !(definition.types as readonly string[]).includes(attributeType)) {
    return undefined;
  }
  return definition.operand === 'column' ? kindOfColumn(attributeType) : definition.operand;
}

export function kindOfColumn(attributeType: string): ValueKind {
  switch (attributeType) {
    case AttributeType.INTEGER:
      return 'integer';
    case AttributeType.DECIMAL:
    case AttributeType.MONEY:
      return 'number';
    case AttributeType.DOUBLE:
      return 'float';
    case AttributeType.BOOLEAN:
      return 'boolean';
    case AttributeType.PICKLIST:
    case AttributeType.STATE:
    case AttributeType.STATUS:
    case AttributeType.MULTI_SELECT_PICKLIST:
      return 'option';
    case AttributeType.UNIQUE_IDENTIFIER:
    case AttributeType.LOOKUP:
    case AttributeType.OWNER:
    case AttributeType.CUSTOMER:
      return 'guid';
    case AttributeType.DATE_TIME:
      return 'date';
    default:
      return 'text';
  }
}

/** The option of a Boolean column a text stands for: `1` for `1` and `true`, `0` for `0` and `false` (any case), else undefined. */
export function booleanCode(value: unknown): '1' | '0' | undefined {
  const text = String(value ?? '').trim().toLowerCase();
  return text === '1' || text === 'true' ? '1' : text === '0' || text === 'false' ? '0' : undefined;
}

/** Why a text is not a value of this kind, or null when it is, or when it is empty (a missing value is the business of the required parts). */
export function checkValueFormat(kind: ValueKind, text: string): string | null {
  const value = (text ?? '').trim();
  if (!value) {
    return null;
  }
  return isValueOfKind(kind, value) ? null : `'${value}' is ${DESCRIPTIONS[kind]}.`;
}

const DESCRIPTIONS: Record<ValueKind, string> = {
  text: 'not valid',
  integer: 'not a whole number',
  number: 'not a number',
  float: 'not a number',
  guid: 'not a valid GUID',
  boolean: 'not a Boolean, use 1, 0, true or false',
  option: 'not the number of an option',
  date: 'not a valid date',
  day: 'not a valid date',
  count: 'not a whole number of 1 or more',
  fiscalCount: `not a whole number from 1 to ${FISCAL_COUNT_MAX}`,
  fiscalYear: 'not a valid fiscal year'
};

function isValueOfKind(kind: ValueKind, value: string): boolean {
  switch (kind) {
    case 'integer':
    case 'option':
      return isInt32(value);
    case 'number':
      return DECIMAL.test(value);
    case 'float':
      return FLOAT.test(value);
    case 'guid':
      return isGuid(value);
    case 'boolean':
      return BOOLEAN.test(value);
    case 'date':
    case 'day':
      return isDate(value);
    case 'count':
      return isInt32(value) && Number(value) >= 1;
    case 'fiscalCount':
      return isInt32(value) && Number(value) >= 1 && Number(value) <= FISCAL_COUNT_MAX;
    case 'fiscalYear':
      return isInt32(value) && Number(value) >= FISCAL_YEAR_MIN && Number(value) <= FISCAL_YEAR_MAX;
    default:
      return true;
  }
}

function isInt32(value: string): boolean {
  return WHOLE_NUMBER.test(value) && Number(value) >= INT32_MIN && Number(value) <= INT32_MAX;
}

/** A GUID with or without hyphens, bare, in braces or in brackets. */
function isGuid(value: string): boolean {
  const bare = /^\{.*\}$/.test(value) || /^\(.*\)$/.test(value) ? value.slice(1, -1) : value;
  return HEX_GUID.test(bare) || DASHED_GUID.test(bare);
}

/** The id in the form Dataverse gives it (lower case, hyphens, no braces), or undefined when the text is not a GUID. */
export function recordIdOf(text: string): string | undefined {
  const value = (text ?? '').trim();
  if (!isGuid(value)) {
    return undefined;
  }
  const hex = value.replace(/[{}()-]/g, '').toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isCalendarDay(year: number, month: number, day: number): boolean {
  return year >= FIRST_YEAR && month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);
}

/**
 * A date with an optional time, as Dataverse reads it: a year-month-day text, a month/day/year or day.month.year
 * text, or any other text that is not just digits and that a date parser reads. Years before 1753 are rejected.
 */
function isDate(value: string): boolean {
  const iso = ISO_DATE.exec(value);
  if (iso) {
    const [year, month, day, hour, minute, second] = iso.slice(1, 7).map(part => (part === undefined ? 0 : Number(part)));
    return isCalendarDay(year, month, day) && hour < 24 && minute < 60 && second < 60;
  }

  const numeric = NUMERIC_DATE.exec(value);
  if (numeric) {
    const [first, second, year] = numeric.slice(1, 4).map(Number);
    return isCalendarDay(year, first, second) || isCalendarDay(year, second, first);
  }

  return !/^\d+$/.test(value) && !Number.isNaN(Date.parse(value));
}

export interface ValueInput {
  /** The `type` of the input. */
  type: 'text' | 'date' | 'datetime-local';
  placeholder: string;
}

/** The input a scalar value of this kind is typed into. Undefined: a kind that has no input of its own (text, Boolean, option). */
export function valueInputFor(kind: ValueKind | undefined): ValueInput | undefined {
  switch (kind) {
    case 'integer':
    case 'count':
    case 'fiscalCount':
    case 'fiscalYear':
      return { type: 'text', placeholder: 'Enter a whole number' };
    case 'number':
    case 'float':
      return { type: 'text', placeholder: 'Enter numeric value' };
    case 'guid':
      return { type: 'text', placeholder: 'Enter GUID or ID value' };
    case 'date':
      return { type: 'datetime-local', placeholder: 'Choose a date and time' };
    case 'day':
      return { type: 'date', placeholder: 'Choose a date' };
    default:
      return undefined;
  }
}

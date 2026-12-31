/**
 * Condition values as OData literals. A text that could be read in another way than in FetchXML is a problem.
 * What Dataverse does was compared on a sandbox: research note 2026-12-28-PER-351-odata-sandbox-facts.md.
 */
import { ValueKind } from '../models/constants/condition-operators';
import { booleanCode, checkValueFormat, recordIdOf } from '../models/constants/value-format';

export type ODataLiteral = { readonly text: string } | { readonly problem: string };

/** `'` is doubled, as OData reads a string. */
export const quoted = (text: string): string => `'${text.replace(/'/g, '\'\'')}'`;

/** For every kind but text and date. */
export function odataLiteral(text: string, kind: ValueKind): ODataLiteral {
  const value = text.trim();
  const problem = value ? checkValueFormat(kind, value) : 'A value is empty.';
  if (problem) {
    return { problem };
  }
  switch (kind) {
    case 'guid':
      return { text: recordIdOf(value)! };
    case 'boolean':
      return { text: booleanCode(value) === '1' ? 'true' : 'false' };
    case 'number':
    case 'float':
      return { text: numberText(value) };
    default:
      return { text: `${BigInt(value)}` };
  }
}

/** `+.5` is written `0.5`: no plus sign, no bare point, no leading zeros. */
function numberText(value: string): string {
  const [, sign, whole, fraction, exponent = ''] = /^([+-])?(\d*)(?:\.(\d*))?([eE][+-]?\d+)?$/.exec(value)!;
  return `${sign === '-' ? '-' : ''}${whole.replace(/^0+(?=\d)/, '') || '0'}${fraction ? `.${fraction}` : ''}${exponent}`;
}

const DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?(Z|[+-]\d{2}:?\d{2})?)?$/i;

/** A date and time of the time zone of the user: the text has no time zone of its own. */
export type ODataDate = ODataLiteral | { readonly localTime: string };

/** `behavior` is the `DateTimeBehavior` of the column. */
export function odataDate(text: string, column: string, behavior: string | undefined): ODataDate {
  const value = text.trim();
  const problem = value ? checkValueFormat('date', value) : 'A value is empty.';
  if (problem) {
    return { problem };
  }
  const match = DATE.exec(value);
  if (!match) {
    return { problem: `'${value}' is not written as year-month-day, so OData cannot take it.` };
  }
  const [, year, month, day, hour, minute, second = '00', zone] = match;
  const date = `${year}-${two(month)}-${two(day)}`;
  const dateTime = `${date}T${two(hour ?? '0')}:${minute ?? '00'}:${second}`;

  switch (behavior) {
    case 'DateOnly':
      return hour === undefined ? { text: date } : { problem: `'${column}' holds a day only. Remove the time from '${value}'.` };
    case 'TimeZoneIndependent':
      return !zone || zone.toUpperCase() === 'Z'
        ? { text: `${dateTime}Z` }
        : { problem: `'${column}' has no time zone. Remove the offset from '${value}'.` };
    case 'UserLocal':
      return zone
        ? { text: `${dateTime}${zone.toUpperCase() === 'Z' ? 'Z' : zone.replace(/^([+-]\d{2}):?(\d{2})$/, '$1:$2')}` }
        : hour !== undefined ? { localTime: dateTime } : {
          problem: `'${value}' is a day without a time. Add a time, or use On, On or After or On or Before.`
        };
    default:
      return { problem: `The time zone rule of '${column}' is unknown, so OData cannot take '${value}'.` };
  }
}

const two = (digits: string): string => digits.padStart(2, '0');

export interface LikePattern {
  readonly match: 'contains' | 'startswith' | 'endswith' | 'eq';
  readonly text: string;
}

/**
 * A FetchXML `like` pattern as one OData comparison, or null when there is none. `%`, `_` and `[...]` mean the same
 * inside `contains`, `startswith` and `endswith`, so only the `%` at the ends is turned into the function.
 */
export function likePattern(pattern: string): LikePattern | null {
  const tokens: string[] = pattern.match(/\[[^\]]*\]|[[%_]|[^%_[]+/g) ?? [];
  let start = 0;
  let end = tokens.length;
  while (tokens[start] === '%') start++;
  while (end > start && tokens[end - 1] === '%') end--;

  const text = tokens.slice(start, end).join('');
  if (!text || tokens.includes('[')) {
    return null;
  }
  if (start > 0) {
    return { match: end < tokens.length ? 'contains' : 'endswith', text };
  }
  if (end < tokens.length) {
    return { match: 'startswith', text };
  }
  // Without `%` at an end only a plain text is left, and `eq` ignores the spaces at its end, `like` does not
  return tokens.some(token => /^[%_[]/.test(token)) || /\s$/.test(text) ? null : { match: 'eq', text };
}

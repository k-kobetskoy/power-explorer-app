/** Condition values and names as C# literals, in the type of the column. */
import { ValueKind } from '../models/constants/condition-operators';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { booleanCode, checkValueFormat, recordIdOf } from '../models/constants/value-format';

const ESCAPES: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

export function csharpString(value: string): string {
  // eslint-disable-next-line no-control-regex -- control characters and the line breaks of Unicode cannot stand in a literal
  const escaped = value.replace(/[\\"\u0000-\u001F\u007F-\u009F\u2028\u2029]/g,
    character => ESCAPES[character] ?? `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `"${escaped}"`;
}

/** Above these the literal does not compile. */
const MAX_LONG = BigInt('9223372036854775807');
const MAX_DECIMAL = BigInt('79228162514264337593543950335');

export type Literal = { readonly code: string } | { readonly problem: string };

/**
 * The value a condition compares with. A date stays the text of the FetchXML, so that Dataverse reads it the same
 * way: a `DateTime` would add a time zone of its own.
 */
export function csharpValue(text: string, kind: ValueKind, columnType: string | undefined): Literal {
  if (columnType === AttributeType.BIG_INT && kind === 'text') {
    const whole = /^[+-]?\d+$/.test(text.trim()) ? BigInt(text.trim()) : undefined;
    return whole !== undefined && whole <= MAX_LONG && whole >= -MAX_LONG
      ? { code: `${whole}L` }
      : { problem: `'${text}' is not a whole number.` };
  }
  if (kind === 'text') {
    return { code: csharpString(text) };
  }

  const value = text.trim();
  const problem = value ? checkValueFormat(kind, value) : 'A value is empty.';
  if (problem) {
    return { problem };
  }

  switch (kind) {
    case 'date':
    case 'day':
      return { code: csharpString(text) };
    case 'guid':
      return { code: `new Guid("${recordIdOf(value)}")` };
    case 'boolean':
      return { code: booleanCode(value) === '1' ? 'true' : 'false' };
    case 'number':
      return numberLiteral(value, 'm');
    case 'float':
      return numberLiteral(value, 'd');
    default:
      return { code: `${BigInt(value)}` };
  }
}

/** `+.5` is `0.5m`: C# has no sign, no bare point and no leading zeros of this kind. */
function numberLiteral(value: string, suffix: 'm' | 'd'): Literal {
  const [, sign, whole, fraction, exponent = ''] = /^([+-])?(\d*)(?:\.(\d*))?([eE][+-]?\d+)?$/.exec(value)!;
  const integer = whole.replace(/^0+(?=\d)/, '') || '0';
  const tooLarge = suffix === 'm' ? BigInt(integer) > MAX_DECIMAL : !Number.isFinite(Number(value));
  if (tooLarge) {
    return { problem: `'${value}' is too large a number.` };
  }
  return { code: `${sign === '-' ? '-' : ''}${integer}${fraction ? `.${fraction}` : ''}${exponent}${suffix}` };
}

/** The pieces of a T-SQL text: names, literals, comments and conditions. */

/** https://learn.microsoft.com/sql/t-sql/language-elements/reserved-keywords-transact-sql */
export const RESERVED_WORDS: readonly string[] = ('add all alter and any as asc authorization backup begin between break '
  + 'browse bulk by cascade case check checkpoint close clustered coalesce collate column commit compute constraint contains '
  + 'containstable continue convert create cross current current_date current_time current_timestamp current_user cursor '
  + 'database dbcc deallocate declare default delete deny desc disk distinct distributed double drop dump else end errlvl '
  + 'escape except exec execute exists exit external fetch file fillfactor for foreign freetext freetexttable from full '
  + 'function goto grant group having holdlock identity identity_insert identitycol if in index inner insert intersect into '
  + 'is join key kill left like lineno load merge national nocheck nonclustered not null nullif of off offsets on open '
  + 'opendatasource openquery openrowset openxml option or order outer over percent pivot plan precision primary print proc '
  + 'procedure public raiserror read readtext reconfigure references replication restore restrict return revert revoke right '
  + 'rollback rowcount rowguidcol rule save schema securityaudit select semantickeyphrasetable semanticsimilaritydetailstable '
  + 'semanticsimilaritytable session_user set setuser shutdown some statistics system_user table tablesample textsize then to '
  + 'top tran transaction trigger truncate try_convert tsequal union unique unpivot update updatetext use user values varying '
  + 'view waitfor when where while with within writetext').split(' ');

const RESERVED = new Set(RESERVED_WORDS);

/** The longest name T-SQL reads. */
const MAX_NAME = 128;

/** A table, column or alias name, in brackets when it is not a plain word. */
export function sqlName(name: string): string {
  const cut = name.slice(0, MAX_NAME) || '?';
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(cut) && !RESERVED.has(cut.toLowerCase()) ? cut : `[${cut.replace(/]/g, ']]')}]`;
}

/** `'` is doubled. A text that is not ASCII needs `N`, or SQL reads it in the code page of the database. */
export function sqlString(text: string): string {
  const literal = `'${text.replace(/'/g, '\'\'')}'`;
  // eslint-disable-next-line no-control-regex -- the whole ASCII range
  return /^[\u0000-\u007F]*$/.test(text) ? literal : `N${literal}`;
}

const DATE_TIME = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i;

/**
 * A date of FetchXML. SQL Server reads a `datetime` with a time only with its seconds and three digits of a second,
 * and one with an offset only as `datetimeoffset`. A text that is no date with a time stays as it is.
 */
export function sqlDate(text: string): string {
  const parts = DATE_TIME.exec(text.trim());
  if (!parts) {
    return sqlString(text);
  }
  const [, year, month, day, hour, minute, second = '00', fraction = '', zone = ''] = parts;
  const two = (part: string) => part.padStart(2, '0');
  const local = `${year}-${two(month)}-${two(day)}T${two(hour)}:${minute}:${second}`;
  if (zone.length > 1) {
    const offset = `${zone.slice(0, 3)}:${zone.slice(-2)}`;
    return `CAST('${local}${fraction.slice(0, 8)}${offset}' AS datetimeoffset)`;
  }
  return `'${local}${fraction.slice(0, 4)}${zone.toUpperCase()}'`;
}

/** A comment of one line: a line break of a value must not end it. */
export function sqlComment(text: string): string {
  // eslint-disable-next-line no-control-regex -- control characters and the line breaks of Unicode
  return `-- ${text.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, ' ')}`;
}

/**
 * A condition: one that is written by itself, or several joined with one word. An item of `lines` is never split,
 * so a line break inside a string stays as it is.
 */
export type SqlCondition =
  | { readonly lines: readonly string[]; readonly comment?: string }
  | { readonly word: 'AND' | 'OR'; readonly parts: readonly SqlCondition[] };

export const condition = (text: string, comment?: string): SqlCondition => ({ lines: [text], comment });

/** Null without any part. A part that is joined with the same word adds its own parts. */
export function joined(word: 'AND' | 'OR', conditions: readonly (SqlCondition | null)[]): SqlCondition | null {
  const parts = conditions.flatMap(part => part === null ? [] : 'word' in part && part.word === word ? part.parts : [part]);
  return parts.length < 2 ? parts[0] ?? null : { word, parts };
}

export const indented = (lines: readonly string[]): string[] => lines.map(line => `    ${line}`);

export const prefixed = (prefix: string, [first, ...rest]: readonly string[]): string[] => [`${prefix}${first}`, ...rest];

export function conditionLines(of: SqlCondition): string[] {
  if ('lines' in of) {
    const [first, ...rest] = of.lines;
    return [of.comment === undefined ? first : `${first} ${sqlComment(of.comment)}`, ...rest];
  }
  return of.parts.flatMap((part, at) => {
    const lines = 'word' in part ? ['(', ...indented(conditionLines(part)), ')'] : conditionLines(part);
    return at ? prefixed(`${of.word} `, lines) : lines;
  });
}

/** `keyword` and the condition: on one line when there is one, else under it. */
export function clause(keyword: string, of: SqlCondition): string[] {
  const lines = conditionLines(of);
  return lines.length === 1 ? [`${keyword} ${lines[0]}`] : [keyword, ...indented(lines)];
}

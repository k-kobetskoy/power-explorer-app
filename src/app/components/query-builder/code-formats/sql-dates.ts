/**
 * The relative date operators of FetchXML as T-SQL. The bounds were read on a sandbox: research note
 * 2026-12-28-PER-352-fetchxml-as-sql-sandbox-facts.md. A form whose bounds the data did not show is approximate.
 */

export type SqlVariable = 'userId' | 'userLanguage' | 'now' | 'today' | 'weekStart';

export const DECLARATIONS: Readonly<Record<SqlVariable, string>> = {
  userId: 'DECLARE @userId uniqueidentifier; -- your user id',
  userLanguage: 'DECLARE @userLanguage int; -- your language code',
  now: 'DECLARE @now datetime = GETUTCDATE(); -- now, in UTC',
  today: 'DECLARE @today date = GETUTCDATE(); -- today: FetchXML takes the day of your time zone',
  weekStart: 'DECLARE @weekStart date = DATEADD(day, 1 - DATEPART(weekday, @today), @today); -- the Sunday of this week'
};

export interface SqlDate {
  readonly text: string;
  /** In the order they are declared in. */
  readonly variables: readonly SqlVariable[];
  readonly approximate: boolean;
}

type Unit = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

const UNITS: Readonly<Record<string, Unit>> = {
  minutes: 'minute', hours: 'hour', days: 'day', weeks: 'week', months: 'month', years: 'year'
};

const ROLLING = /^(last|next|olderthan)-x-(minutes|hours|days|weeks|months|years)$/;
const CALENDAR = /^(this|last|next)-(week|month|year)$/;
const DAYS: Readonly<Record<string, number>> = { 'yesterday': -1, 'today': 0, 'tomorrow': 1 };
const OFFSETS: Readonly<Record<string, number>> = { 'last': -1, 'this': 0, 'next': 1 };

/** Operators whose bounds the sandbox data did not show. */
const APPROXIMATE: readonly string[] = [
  'last-x-years', 'next-x-days', 'next-x-weeks', 'next-x-months', 'next-x-years', 'olderthan-x-years'
];

/** The start of the hour that is `offset` hours away from now. */
const hourStart = (offset: string): string => `DATEADD(hour, DATEDIFF(hour, 0, @now) ${offset}, 0)`;

/** Null for an operator that is no relative date, or has no counterpart in SQL. `count` is the number of an `x` operator. */
export function relativeDate(operator: string, column: string, count: string): SqlDate | null {
  const of = (text: string, ...variables: SqlVariable[]): SqlDate =>
    ({ text, variables, approximate: APPROXIMATE.includes(operator) });

  if (operator === 'last-seven-days' || operator === 'next-seven-days') {
    return relativeDate(operator === 'last-seven-days' ? 'last-x-days' : 'next-x-days', column, '7');
  }
  if (operator in DAYS) {
    const day = DAYS[operator];
    return of(`CAST(${column} AS date) = ${day ? `DATEADD(day, ${day}, @today)` : '@today'}`, 'today');
  }

  const rolling = ROLLING.exec(operator);
  if (rolling) {
    const [, direction, plural] = rolling;
    const unit = UNITS[plural];
    const time = unit === 'minute' || unit === 'hour';
    const variables: SqlVariable[] = time ? ['now'] : ['now', 'today'];
    const from = time ? '@now' : '@today';
    if (direction === 'olderthan') {
      return of(`${column} < DATEADD(${unit}, -${count}, ${from})`, time ? 'now' : 'today');
    }
    if (direction === 'last') {
      const start = unit === 'hour' ? hourStart(`- ${count}`) : `DATEADD(${unit}, -${count}, ${from})`;
      return of(`${column} >= ${start} AND ${column} <= @now`, ...variables);
    }
    // To the end of the last hour or day
    const end = unit === 'hour' ? hourStart(`+ ${count} + 1`)
      : unit === 'minute' ? `DATEADD(minute, ${count}, @now)` : `DATEADD(day, 1, DATEADD(${unit}, ${count}, @today))`;
    return of(`${column} >= @now AND ${column} < ${end}`, ...variables);
  }

  const calendar = CALENDAR.exec(operator);
  if (!calendar) {
    return null;
  }
  const [, which, period] = calendar;
  const offset = OFFSETS[which];
  if (period === 'week') {
    const week = (at: number) => at ? `DATEADD(week, ${at}, @weekStart)` : '@weekStart';
    return of(`${column} >= ${week(offset)} AND ${column} < ${week(offset + 1)}`, 'today', 'weekStart');
  }
  if (period === 'year') {
    return of(`YEAR(${column}) = YEAR(@today)${offset ? ` ${offset < 0 ? '-' : '+'} 1` : ''}`, 'today');
  }
  const month = offset ? `DATEADD(month, ${offset}, @today)` : '@today';
  return of(`YEAR(${column}) = YEAR(${month}) AND MONTH(${column}) = MONTH(${month})`, 'today');
}

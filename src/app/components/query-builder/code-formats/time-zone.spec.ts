import { ClockChange, TimeZoneRule } from '../core/metadata';
import { utcOfLocalTime } from './time-zone';

const change = (month: number, week: number, hour: number): ClockChange => ({ month, week, dayOfWeek: 0, hour, minute: 0 });

function rule(bias: number, daylight?: [ClockChange, ClockChange], from = '1900-01-01'): TimeZoneRule {
  const [toDaylight, toStandard] = daylight ?? [null, null];
  return {
    effectiveFrom: Date.parse(`${from}T00:00:00Z`), bias, standardBias: 0, daylightBias: daylight ? -60 : 0,
    toDaylight, toStandard
  };
}

// Pacific: second Sunday of March to first Sunday of November, and before 2007 April to October
const PACIFIC = [
  rule(480, [change(4, 1, 2), change(10, 5, 2)]),
  rule(480, [change(3, 2, 2), change(11, 1, 2)], '2007-01-01')
];
const INDIA = [rule(-330)];
// South of the equator: daylight time from October to April
const SYDNEY = [rule(-600, [change(10, 1, 2), change(4, 1, 3)])];
const CENTRAL_EUROPE = [rule(-60, [change(3, 5, 2), change(10, 5, 3)])];

describe('a local time as UTC (PER-351)', () => {
  it.each([
    ['in winter', PACIFIC, '2026-01-15T10:00:00', '2026-01-15T18:00:00Z'],
    ['in summer', PACIFIC, '2026-07-15T10:00:00', '2026-07-15T17:00:00Z'],
    ['before the clock goes forward', PACIFIC, '2026-03-08T01:59:00', '2026-03-08T09:59:00Z'],
    ['that the clock skips', PACIFIC, '2026-03-08T02:30:00', '2026-03-08T10:30:00Z'],
    ['after the clock goes forward', PACIFIC, '2026-03-08T03:00:00', '2026-03-08T10:00:00Z'],
    ['before the clock goes back', PACIFIC, '2026-11-01T00:59:00', '2026-11-01T07:59:00Z'],
    ['that the clock shows twice', PACIFIC, '2026-11-01T01:30:00', '2026-11-01T09:30:00Z'],
    ['under an older rule', PACIFIC, '2006-03-20T10:00:00', '2006-03-20T18:00:00Z'],
    ['under a newer rule', PACIFIC, '2007-03-20T10:00:00', '2007-03-20T17:00:00Z'],
    ['with half an hour', INDIA, '2026-07-15T10:00:00', '2026-07-15T04:30:00Z'],
    ['on the day before in UTC', INDIA, '2026-01-01T02:00:00', '2025-12-31T20:30:00Z'],
    ['in the southern summer', SYDNEY, '2026-01-15T10:00:00', '2026-01-14T23:00:00Z'],
    ['in the southern winter', SYDNEY, '2026-07-15T10:00:00', '2026-07-15T00:00:00Z'],
    ['before the last Sunday of March', CENTRAL_EUROPE, '2026-03-28T12:00:00', '2026-03-28T11:00:00Z'],
    ['after the last Sunday of March', CENTRAL_EUROPE, '2026-03-29T12:00:00', '2026-03-29T10:00:00Z'],
    ['with a fraction of a second', INDIA, '2026-07-15T10:00:00.125', '2026-07-15T04:30:00.125Z']
  ])('%s', (_, rules, local, utc) => {
    expect(utcOfLocalTime(local, rules)).toBe(utc);
  });
});

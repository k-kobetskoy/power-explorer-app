/**
 * A wall-clock time of a Dataverse time zone as UTC. The Web API has no function for this direction, so the rules of
 * the zone are applied here. They are shaped as the time zone of Windows: UTC is the local time plus the bias.
 */
import { ClockChange, TimeZoneRule } from '../core/metadata';

const MINUTE = 60_000;

/**
 * `local` is `YYYY-MM-DDTHH:mm:ss`, with or without a fraction of a second. `rules` are the oldest first, and there is
 * at least one. A time that the clock skips or shows twice is read as standard time.
 */
export function utcOfLocalTime(local: string, rules: readonly TimeZoneRule[]): string {
  const [whole, fraction = ''] = local.split('.');
  const wall = Date.parse(`${whole}Z`);
  const rule = [...rules].reverse().find(({ effectiveFrom }) => effectiveFrom <= wall) ?? rules[0];
  const bias = rule.bias + (isDaylight(wall, rule) ? rule.daylightBias : rule.standardBias);
  const utc = new Date(wall + bias * MINUTE).toISOString().slice(0, 19);
  return `${utc}${fraction && `.${fraction}`}Z`;
}

function isDaylight(wall: number, { standardBias, daylightBias, toDaylight, toStandard }: TimeZoneRule): boolean {
  if (!toDaylight || !toStandard) {
    return false;
  }
  const year = new Date(wall).getUTCFullYear();
  // How far the clock goes forward at the start of daylight time. A few zones turn it back
  const forward = (standardBias - daylightBias) * MINUTE;
  const from = momentOf(year, toDaylight) + Math.max(forward, 0);
  const to = momentOf(year, toStandard) - Math.max(forward, 0);
  // South of the equator daylight time runs over the new year
  return momentOf(year, toDaylight) < momentOf(year, toStandard) ? wall >= from && wall < to : wall >= from || wall < to;
}

/** The `week`th such day of the month, and the last one when the month has fewer. */
function momentOf(year: number, { month, week, dayOfWeek, hour, minute }: ClockChange): number {
  const firstDayOfWeek = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  let day = 1 + (dayOfWeek - firstDayOfWeek + 7) % 7 + (week - 1) * 7;
  while (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) {
    day -= 7;
  }
  return Date.UTC(year, month - 1, day, hour, minute);
}

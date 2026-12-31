import { Injectable, inject } from '@angular/core';
import { Observable, switchMap } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { CacheKeys } from 'src/app/config/cache-keys';
import { TimeZoneRuleRawResponse, UserSettingsRawResponse } from 'src/app/models/incoming/time-zone/time-zone-response-model';
import { ClockChange, TimeZoneRule } from '../../core/metadata';
import { MetadataLoader } from './abstract/metadata-loader';

/** The time zone of the Dataverse settings of the user, which FetchXML reads dates in. */
@Injectable()
export class TimeZoneService {
  private readonly loader = inject(MetadataLoader);

  getUserTimeZone(): Observable<readonly TimeZoneRule[]> {
    return this.loader.load<{ value: UserSettingsRawResponse[] }, { code: number } | null>({
      kind: CacheKeys.UserTimeZoneCode,
      url: envUrl => API_ENDPOINTS.timeZone.getUserCodeUrl(envUrl),
      map: response => ({ code: required(response.value[0]?.timezonecode, 'Dataverse gives no time zone in your settings.') }),
      empty: null
    }).pipe(switchMap(zone => this.rules(zone!.code)));
  }

  private rules(code: number): Observable<readonly TimeZoneRule[]> {
    return this.loader.load<{ value: TimeZoneRuleRawResponse[] }, readonly TimeZoneRule[]>({
      kind: CacheKeys.TimeZoneRules,
      parts: [`${code}`],
      url: envUrl => API_ENDPOINTS.timeZone.getRulesUrl(envUrl, code),
      map: response => {
        required(response.value[0], `Dataverse gives no rules for the time zone ${code}.`);
        return response.value.map(toRule).sort((a, b) => a.effectiveFrom - b.effectiveFrom);
      },
      empty: []
    });
  }
}

function required<T>(value: T | null | undefined, message: string): T {
  if (value === null || value === undefined) {
    throw new Error(message);
  }
  return value;
}

function toRule(rule: TimeZoneRuleRawResponse): TimeZoneRule {
  return {
    effectiveFrom: Date.parse(rule.effectivedatetime),
    bias: rule.bias,
    standardBias: rule.standardbias,
    daylightBias: rule.daylightbias,
    toDaylight: toChange(rule.daylightmonth, rule.daylightday, rule.daylightdayofweek, rule.daylighthour, rule.daylightminute),
    toStandard: toChange(rule.standardmonth, rule.standardday, rule.standarddayofweek, rule.standardhour, rule.standardminute)
  };
}

/** Month 0 means that the clock does not change. */
function toChange(month: number, week: number, dayOfWeek: number, hour: number, minute: number): ClockChange | null {
  return month ? { month, week, dayOfWeek, hour, minute } : null;
}

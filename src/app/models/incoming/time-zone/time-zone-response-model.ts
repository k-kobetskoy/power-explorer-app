export interface UserSettingsRawResponse {
  timezonecode: number | null;
}

/** A `timezonerule`: the fields of the time zone of Windows. */
export interface TimeZoneRuleRawResponse {
  effectivedatetime: string;
  bias: number;
  standardbias: number;
  daylightbias: number;
  daylightmonth: number;
  daylightday: number;
  daylightdayofweek: number;
  daylighthour: number;
  daylightminute: number;
  standardmonth: number;
  standardday: number;
  standarddayofweek: number;
  standardhour: number;
  standardminute: number;
}

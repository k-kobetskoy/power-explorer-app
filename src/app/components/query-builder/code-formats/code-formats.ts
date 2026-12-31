/** The formats the panel offers, in the order of its list. A new format is one entry here. */
import { CodeFormat, CodeFormatId } from './code-format';
import { FETCH_EXPRESSION_FORMAT, JAVASCRIPT_FORMAT, PAC_FORMAT } from './fetch-xml-formats';
import { POWER_AUTOMATE_FORMAT, WEB_API_FORMAT } from './odata-formats';
import { QUERY_EXPRESSION_FORMAT } from './query-expression';
import { SQL_FORMAT } from './sql';

export const CODE_FORMATS: readonly CodeFormat[] = [
  FETCH_EXPRESSION_FORMAT,
  QUERY_EXPRESSION_FORMAT,
  JAVASCRIPT_FORMAT,
  PAC_FORMAT,
  WEB_API_FORMAT,
  POWER_AUTOMATE_FORMAT,
  SQL_FORMAT
];

export function codeFormatOf(id: string | null | undefined): CodeFormat {
  return CODE_FORMATS.find(format => format.id === id) ?? CODE_FORMATS[0];
}

export type { CodeFormatId };

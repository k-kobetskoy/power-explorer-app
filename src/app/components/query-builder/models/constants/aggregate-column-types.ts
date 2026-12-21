/** Checked on an environment: Dataverse rejects Sum and Average on any other type, and Minimum and Maximum on text, choice, lookup, yes/no and memo. */
export const NUMERIC_TYPES: readonly string[] = ['Money', 'Integer', 'BigInt', 'Decimal', 'Double'];
export const DATE_TYPE = 'DateTime';

const FUNCTION_NAMES: { [fn: string]: string } = { sum: 'Sum', avg: 'Average', min: 'Minimum', max: 'Maximum' };

export const isNumericType = (type: string): boolean => NUMERIC_TYPES.includes(type);
export const isMinMaxType = (type: string): boolean => isNumericType(type) || type === DATE_TYPE;

/** What is wrong with the function on a column of this type, or null when it works or the type is not known. */
export function aggregateTypeProblem(fn: string, type: string | null | undefined, column: string): string | null {
  if (!type) {
    return null;
  }
  if ((fn === 'sum' || fn === 'avg') && !isNumericType(type)) {
    return `${FUNCTION_NAMES[fn]} works only on number columns, and '${column}' is not one.`;
  }
  if ((fn === 'min' || fn === 'max') && !isMinMaxType(type)) {
    return `${FUNCTION_NAMES[fn]} works only on number and date columns, and '${column}' is not one.`;
  }
  return null;
}

export const DATE_GROUPING_REQUIRED = 'Choose a date grouping. Group by on a date column needs one.';

/**
 * The values of `options` of fetch.
 * https://learn.microsoft.com/power-apps/developer/data-platform/fetchxml/reference/fetch
 */
export const SQL_OPTIONS: readonly string[] = [
  'ForceOrder', 'DisableRowGoal', 'EnableOptimizerHotfixes', 'LoopJoin', 'MergeJoin', 'HashJoin',
  'NO_PERFORMANCE_SPOOL', 'ENABLE_HIST_AMENDMENT_FOR_ASC_KEYS'
];

/** The only `hint` of a filter, and only of the type `or`. */
export const UNION_HINT = 'union';

/** The values of the attribute as written, with their spaces and order. Empty items are dropped. */
export function sqlOptionItems(value: string): string[] {
  return value.split(',').filter(item => item.trim() !== '');
}

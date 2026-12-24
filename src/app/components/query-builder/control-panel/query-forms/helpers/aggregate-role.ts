import { ModelNode, attributeValue } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { isFetchXmlTrue, valueUnlessFalse } from '../../../models/fetch-xml-boolean';

/** The control value of Use as for Group by. A function is its own XML name. */
export const GROUP_BY = 'groupby';
const BOTH_SEPARATOR = '+';

export interface RoleChoice {
  value: string;
  label: string;
  description: string;
}

/** The aggregate functions in the order the list shows them. `count` counts rows, `countcolumn` the rows that have a value. */
export const FUNCTION_CHOICES: readonly RoleChoice[] = [
  { value: 'count', label: 'Count rows', description: 'count' },
  { value: 'countcolumn', label: 'Count values', description: 'countcolumn' },
  { value: 'sum', label: 'Sum', description: 'sum' },
  { value: 'avg', label: 'Average', description: 'avg' },
  { value: 'min', label: 'Minimum', description: 'min' },
  { value: 'max', label: 'Maximum', description: 'max' }
];

export const DATE_GROUPING_CHOICES: readonly { value: string; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
  { value: 'fiscal-period', label: 'Fiscal period' },
  { value: 'fiscal-year', label: 'Fiscal year' }
];

/** Control values of the Time zone field: no attribute (the user's own zone) or `usertimezone="false"`. */
export const TIME_ZONE_DEFAULT = 'default';
export const TIME_ZONE_UTC = 'utc';

const valueOf = (node: ModelNode, attributeName: string): string => (attributeValue(node, attributeName) ?? '').trim();

/** The control value of Use as: '' for none, Group by, a function, or both together when the XML says so. */
export function roleOf(aggregate: string, groupBy: string): string {
  const function_ = valueUnlessFalse(aggregate);
  const grouped = isFetchXmlTrue(groupBy) || (!!function_ && !!valueUnlessFalse(groupBy));
  if (grouped && function_) {
    return `${GROUP_BY}${BOTH_SEPARATOR}${function_}`;
  }
  return grouped ? GROUP_BY : function_;
}

/** What the closed field shows: `Group by`, `Sum (sum)`, `Group by + Sum (sum)`; a function that is not known as it is. */
export function roleText(role: string): string {
  if (role === GROUP_BY) {
    return 'Group by';
  }
  if (role.startsWith(GROUP_BY + BOTH_SEPARATOR)) {
    return `Group by + ${roleText(role.slice(GROUP_BY.length + 1))}`;
  }
  const choice = FUNCTION_CHOICES.find(candidate => candidate.value === role);
  return choice ? `${choice.label} (${choice.value})` : role;
}

export function isBothRoles(role: string): boolean {
  return role.startsWith(GROUP_BY + BOTH_SEPARATOR);
}

export function functionOf(role: string): string {
  return isBothRoles(role) ? role.slice(GROUP_BY.length + 1) : role === GROUP_BY ? '' : role;
}

export function isGrouped(role: string): boolean {
  return role === GROUP_BY || isBothRoles(role);
}

/** The control value of Time zone for what the node holds. Only `false` and `0` mean UTC. */
export function timeZoneOf(userTimeZone: string): string {
  const value = (userTimeZone ?? '').trim();
  return value === 'false' || value === '0' ? TIME_ZONE_UTC : TIME_ZONE_DEFAULT;
}

/** The part after the column in a suggested alias: `sum`, `month`, `fiscal_period`, `distinct`, `group`. */
function suffixOf(node: ModelNode): string {
  const role = roleOf(valueOf(node, AttributeNames.attributeAggregate), valueOf(node, AttributeNames.attributeGroupBy));
  if (isGrouped(role)) {
    const dateGrouping = valueOf(node, AttributeNames.attributeDateGrouping);
    return dateGrouping ? dateGrouping.replace(/-/g, '_') : 'group';
  }
  if (role === 'countcolumn' && isFetchXmlTrue(valueOf(node, AttributeNames.attributeDistinct))) {
    return 'distinct';
  }
  return role;
}

/**
 * An alias for an attribute that has a column and a role, such as `revenue_sum`; null while either is missing. A name
 * another attribute of the query uses as an alias or as a column name (ignoring case) gets `_2`, `_3` and so on.
 */
export function suggestAlias(tree: ModelNode, nodeId: string): string | null {
  const { byId, active } = indexOf(tree);
  const node = byId.get(nodeId);
  if (!node) {
    return null;
  }

  const column = valueOf(node, AttributeNames.attributeName);
  const suffix = suffixOf(node);
  if (!column || !suffix) {
    return null;
  }

  const taken = new Set<string>();
  for (const other of active) {
    if (other !== node && other.tag === 'attribute') {
      taken.add(valueOf(other, AttributeNames.attributeAlias).toLowerCase());
      taken.add(valueOf(other, AttributeNames.attributeName).toLowerCase());
    }
  }

  const base = `${column}_${suffix}`;
  let candidate = base;
  for (let number = 2; taken.has(candidate.toLowerCase()); number++) {
    candidate = `${base}_${number}`;
  }
  return candidate;
}

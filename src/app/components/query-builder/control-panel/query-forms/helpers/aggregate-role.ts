import { activeDescendants } from '../../../models/active-nodes';
import { AttributeData } from '../../../models/constants/attribute-data';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { isFetchXmlTrue } from '../../../models/fetch-xml-boolean';
import { QueryNode } from '../../../models/query-node';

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

const valueOf = (node: QueryNode, attributeName: string): string => (node.findAttribute(attributeName)?.value$.value ?? '').trim();

/** The control value of Use as: '' for none, Group by, a function, or both together when the XML says so. */
export function roleOf(aggregate: string, groupBy: string): string {
  const function_ = (aggregate ?? '').trim();
  const grouped = isFetchXmlTrue(groupBy) || (!!function_ && !!(groupBy ?? '').trim());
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

/**
 * Sets the role of an attribute node the way the user picked it: only the chosen one stays, and what does not belong
 * to it goes (Date grouping and Time zone without Group by, Distinct without `countcolumn`). Values are removed, not
 * written empty, so no check sees a missing value.
 */
export function applyRole(node: QueryNode, role: string | null): void {
  if (role === GROUP_BY) {
    node.setAttribute(AttributeData.Attribute.GroupBy, 'true');
    node.removeAttribute(AttributeNames.attributeAggregate);
    node.removeAttribute(AttributeNames.attributeDistinct);
    return;
  }

  node.removeAttribute(AttributeNames.attributeGroupBy);
  node.removeAttribute(AttributeNames.attributeDateGrouping);
  node.removeAttribute(AttributeNames.attributeUserTimeZone);

  if (role) {
    node.setAttribute(AttributeData.Attribute.Aggregate, role);
  } else {
    node.removeAttribute(AttributeNames.attributeAggregate);
  }
  if (role !== 'countcolumn') {
    node.removeAttribute(AttributeNames.attributeDistinct);
  }
}

/** Date grouping, or none; none takes the time zone with it, which means nothing without it. */
export function applyDateGrouping(node: QueryNode, dateGrouping: string | null): void {
  if (dateGrouping) {
    node.setAttribute(AttributeData.Attribute.DateGrouping, dateGrouping);
    return;
  }
  node.removeAttribute(AttributeNames.attributeDateGrouping);
  node.removeAttribute(AttributeNames.attributeUserTimeZone);
}

/** UTC writes `usertimezone="false"`; the user's own zone is what no attribute means. */
export function applyTimeZone(node: QueryNode, timeZone: string | null): void {
  if (timeZone === TIME_ZONE_UTC) {
    node.setAttribute(AttributeData.Attribute.UserTimeZone, 'false');
  } else {
    node.removeAttribute(AttributeNames.attributeUserTimeZone);
  }
}

export function applyDistinct(node: QueryNode, distinct: boolean | null): void {
  if (distinct) {
    node.setAttribute(AttributeData.Attribute.Distinct, 'true');
  } else {
    node.removeAttribute(AttributeNames.attributeDistinct);
  }
}

/** The part after the column in a suggested alias: `sum`, `month`, `fiscal_period`, `distinct`, `group`. */
function suffixOf(node: QueryNode): string {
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
export function suggestAlias(node: QueryNode): string | null {
  const column = valueOf(node, AttributeNames.attributeName);
  const suffix = suffixOf(node);
  if (!column || !suffix) {
    return null;
  }

  const taken = new Set<string>();
  for (const other of activeDescendants(node.getRootNode())) {
    if (other !== node && other.tagName === QueryNodeData.Attribute.TagName) {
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

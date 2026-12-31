import { AttributeType } from './dataverse/attribute-types';

/** How many values an operator takes: none, one (`value`), exactly two or any number of `<value>` nodes. */
export type ValueCount = 'none' | 'one' | 'two' | 'many';

/**
 * What the value of an operator is. `column` means the type of the column decides (see value-format.ts); the rest
 * are fixed by the operator, whatever the column: a count, a fiscal year, a day.
 */
export type ValueKind =
  | 'text'
  | 'integer'
  | 'number'
  | 'float'
  | 'guid'
  | 'boolean'
  | 'option'
  | 'date'
  | 'day'
  | 'count'
  | 'fiscalCount'
  | 'fiscalYear';

/** What the catalog knows of a column: its type always, the rest only once the metadata has it. */
export interface OperatorColumn {
  readonly type: string;
  /** The logical name of the column. */
  readonly name?: string;
  /** The tables a lookup points to. Unknown while the metadata is not loaded. */
  readonly targets?: readonly string[];
  /** The columns the hierarchical relationships of the table point to, in lower case. Empty: no hierarchy. Unknown while the metadata is not loaded. */
  readonly hierarchyKeys?: readonly string[];
  /** A date column that holds a day, not a time. Unknown while the metadata is not loaded. */
  readonly dateOnly?: boolean;
}

export interface OperatorDefinition {
  /** The operator as written in FetchXML. */
  readonly value: string;
  /** The text of the operator select. */
  readonly label: string;
  readonly values: ValueCount;
  /** `column`: the value follows the type of the column. */
  readonly operand: 'column' | ValueKind;
  /** The column types the form offers the operator for. None: FetchXML accepts it, the form does not offer it. */
  readonly types: readonly AttributeType[];
  /**
   * A further condition on the column, for an operator that suits a type only in some columns. It does not change
   * `types`, which decides how a value is checked. Missing data counts as met: the form then shows the full list.
   */
  readonly column?: (column: OperatorColumn) => boolean;
  /** Dataverse answers "Unknown Condition Operator". The parser keeps the condition, the validator reports it and the editor does not offer it. */
  readonly rejected?: boolean;
}

const T = AttributeType;

const NUMBERS = [T.INTEGER, T.DECIMAL, T.BIG_INT, T.MONEY, T.DOUBLE] as const;
const CHOICES = [T.PICKLIST, T.STATE, T.STATUS] as const;
const IDS = [T.UNIQUE_IDENTIFIER, T.LOOKUP, T.OWNER, T.CUSTOMER] as const;
// Dataverse rejects the hierarchy operators on an owner ("is NOT a primary key") and compares a business unit id with it in vain
const IDS_BUT_OWNER = [T.UNIQUE_IDENTIFIER, T.LOOKUP, T.CUSTOMER] as const;
const DATES = [T.DATE_TIME] as const;
const OWNERS = [T.OWNER] as const;
const MULTI_SELECTS = [T.MULTI_SELECT_PICKLIST] as const;
// `Virtual` here is the name column of a choice or a yes/no: Dataverse filters it as text (PER-363)
const TEXTS = [T.STRING, T.MEMO, T.ENTITY_NAME, T.CALENDAR_RULES, T.MANAGED_PROPERTY, T.PARTY_LIST, T.VIRTUAL] as const;
const ALL = [...NUMBERS, ...CHOICES, ...IDS, ...DATES, ...TEXTS, ...MULTI_SELECTS, T.BOOLEAN] as const;
// The content of a File or an Image cannot be compared with a text: only "is it there" was checked (PER-363)
const WITH_NULL_CHECK = [...ALL, T.FILE, T.IMAGE] as const;
const NOT_OFFERED = [] as const;

function operator(
  value: string, label: string, values: ValueCount, types: readonly AttributeType[], operand: OperatorDefinition['operand'] = 'column',
  column?: OperatorDefinition['column']
): OperatorDefinition {
  return { value, label, values, operand, types, ...(column && { column }) };
}

// A column that holds the id of a row of the table: its primary key, or a lookup that can point to the table.
// The key is told by its name, in any table: `systemuserroles` has a `systemuserid` that holds a user id.
function holdsIdOf(table: string, primaryKey: string): (column: OperatorColumn) => boolean {
  return ({ type, name, targets }) => {
    if (type === T.UNIQUE_IDENTIFIER) {
      return name === undefined || name.toLowerCase() === primaryKey;
    }
    if (type === T.LOOKUP || type === T.CUSTOMER) {
      return !targets?.length || targets.some(target => target.toLowerCase() === table);
    }
    return true;
  };
}

// The hierarchy operators work on the primary key of a table with a hierarchical relationship, never on a lookup
function isHierarchyKey({ type, name, hierarchyKeys }: OperatorColumn): boolean {
  if (type === T.LOOKUP || type === T.CUSTOMER) {
    return false;
  }
  if (type === T.UNIQUE_IDENTIFIER) {
    return name === undefined || !hierarchyKeys || hierarchyKeys.includes(name.toLowerCase());
  }
  return true;
}

// Dataverse rejects the operators of hours and minutes on a column that holds only a day
function holdsTime({ dateOnly }: OperatorColumn): boolean {
  return !dateOnly;
}

const HOLDS_USER_ID = holdsIdOf('systemuser', 'systemuserid');
const HOLDS_BUSINESS_UNIT_ID = holdsIdOf('businessunit', 'businessunitid');

/**
 * Everything the app knows about a condition operator. The lists of the forms, the operators the parser and the
 * editor accept, and the checks of the number of values and of the format of a value are all derived from this table.
 * The order is the order of the operator selects: each select shows the operators of its column type in this order.
 */
export const CONDITION_OPERATORS: readonly OperatorDefinition[] = [
  operator('eq', 'Equal', 'one', ALL),
  operator('ne', 'Not Equal', 'one', ALL),
  operator('in', 'In', 'many', ALL),
  operator('not-in', 'Not In', 'many', ALL),
  operator('null', 'Null', 'none', WITH_NULL_CHECK),
  operator('not-null', 'Not Null', 'none', WITH_NULL_CHECK),
  operator('between', 'Between', 'two', [...NUMBERS, ...CHOICES, ...DATES]),
  operator('not-between', 'Not Between', 'two', [...NUMBERS, ...CHOICES, ...DATES]),
  operator('gt', 'Greater Than', 'one', [...NUMBERS, ...CHOICES, ...DATES]),
  operator('ge', 'Greater Equal', 'one', [...NUMBERS, ...CHOICES, ...DATES]),
  operator('lt', 'Less Than', 'one', [...NUMBERS, ...CHOICES, ...DATES]),
  operator('le', 'Less Equal', 'one', [...NUMBERS, ...CHOICES, ...DATES]),
  operator('in-fiscal-period', 'In Fiscal Period', 'one', DATES, 'integer'),
  operator('in-fiscal-period-and-year', 'In Fiscal Period And Year', 'two', DATES, 'integer'),
  operator('in-fiscal-year', 'In Fiscal Year', 'one', DATES, 'fiscalYear'),
  operator('in-or-after-fiscal-period-and-year', 'In Or After Fiscal Period And Year', 'two', DATES, 'integer'),
  operator('in-or-before-fiscal-period-and-year', 'In Or Before Fiscal Period And Year', 'two', DATES, 'integer'),
  operator('last-seven-days', 'Last 7 Days', 'none', DATES),
  operator('last-fiscal-period', 'Last Fiscal Period', 'none', DATES),
  operator('last-fiscal-year', 'Last Fiscal Year', 'none', DATES),
  operator('last-month', 'Last Month', 'none', DATES),
  operator('last-week', 'Last Week', 'none', DATES),
  operator('last-x-days', 'Last X Days', 'one', DATES, 'count'),
  operator('last-x-fiscal-periods', 'Last X Fiscal Periods', 'one', DATES, 'fiscalCount'),
  operator('last-x-fiscal-years', 'Last X Fiscal Years', 'one', DATES, 'fiscalCount'),
  operator('last-x-hours', 'Last X Hours', 'one', DATES, 'count', holdsTime),
  operator('last-x-months', 'Last X Months', 'one', DATES, 'count'),
  operator('last-x-weeks', 'Last X Weeks', 'one', DATES, 'count'),
  operator('last-x-years', 'Last X Years', 'one', DATES, 'count'),
  operator('last-year', 'Last Year', 'none', DATES),
  operator('next-seven-days', 'Next 7 Days', 'none', DATES),
  operator('next-fiscal-period', 'Next Fiscal Period', 'none', DATES),
  operator('next-fiscal-year', 'Next Fiscal Year', 'none', DATES),
  operator('next-month', 'Next Month', 'none', DATES),
  operator('next-week', 'Next Week', 'none', DATES),
  operator('next-x-days', 'Next X Days', 'one', DATES, 'count'),
  operator('next-x-fiscal-periods', 'Next X Fiscal Periods', 'one', DATES, 'fiscalCount'),
  operator('next-x-fiscal-years', 'Next X Fiscal Years', 'one', DATES, 'fiscalCount'),
  operator('next-x-hours', 'Next X Hours', 'one', DATES, 'count', holdsTime),
  operator('next-x-months', 'Next X Months', 'one', DATES, 'count'),
  operator('next-x-weeks', 'Next X Weeks', 'one', DATES, 'count'),
  operator('next-x-years', 'Next X Years', 'one', DATES, 'count'),
  operator('next-year', 'Next Year', 'none', DATES),
  operator('olderthan-x-years', 'Older Than X Years', 'one', DATES, 'count'),
  operator('olderthan-x-months', 'Older Than X Months', 'one', DATES, 'count'),
  operator('olderthan-x-weeks', 'Older Than X Weeks', 'one', DATES, 'count'),
  operator('olderthan-x-days', 'Older Than X Days', 'one', DATES, 'count'),
  operator('olderthan-x-hours', 'Older Than X Hours', 'one', DATES, 'count', holdsTime),
  operator('olderthan-x-minutes', 'Older Than X Minutes', 'one', DATES, 'count', holdsTime),
  operator('on', 'On', 'one', DATES, 'day'),
  operator('on-or-after', 'On Or After', 'one', DATES, 'day'),
  operator('on-or-before', 'On Or Before', 'one', DATES, 'day'),
  operator('this-fiscal-period', 'This Fiscal Period', 'none', DATES),
  operator('this-fiscal-year', 'This Fiscal Year', 'none', DATES),
  operator('this-month', 'This Month', 'none', DATES),
  operator('this-week', 'This Week', 'none', DATES),
  operator('this-year', 'This Year', 'none', DATES),
  operator('today', 'Today', 'none', DATES),
  operator('tomorrow', 'Tomorrow', 'none', DATES),
  operator('yesterday', 'Yesterday', 'none', DATES),
  { ...operator('not-on', 'Not On', 'one', NOT_OFFERED, 'day'), rejected: true },
  operator('begins-with', 'Begins With', 'one', TEXTS),
  operator('not-begin-with', 'Does Not Begin With', 'one', TEXTS),
  operator('ends-with', 'Ends With', 'one', TEXTS),
  operator('not-end-with', 'Does Not End With', 'one', TEXTS),
  operator('like', 'Like', 'one', TEXTS),
  operator('not-like', 'Not Like', 'one', TEXTS),
  operator('above', 'Above', 'one', IDS_BUT_OWNER, 'column', isHierarchyKey),
  operator('eq-or-above', 'Above Or Equal', 'one', IDS_BUT_OWNER, 'column', isHierarchyKey),
  operator('under', 'Under', 'one', IDS_BUT_OWNER, 'column', isHierarchyKey),
  operator('eq-or-under', 'Under Or Equal', 'one', IDS_BUT_OWNER, 'column', isHierarchyKey),
  operator('not-under', 'Not Under', 'one', IDS_BUT_OWNER, 'column', isHierarchyKey),
  operator('eq-businessid', 'Equal Business ID', 'none', IDS_BUT_OWNER, 'column', HOLDS_BUSINESS_UNIT_ID),
  operator('ne-businessid', 'Not Equal Business ID', 'none', IDS_BUT_OWNER, 'column', HOLDS_BUSINESS_UNIT_ID),
  operator('eq-userid', 'Equal User ID', 'none', IDS, 'column', HOLDS_USER_ID),
  operator('ne-userid', 'Not Equal User ID', 'none', IDS, 'column', HOLDS_USER_ID),
  operator('eq-useroruserteams', 'Equal User Or User Teams', 'none', OWNERS),
  operator('eq-userteams', 'Equal User Teams', 'none', OWNERS),
  operator('eq-useroruserhierarchy', 'Equal User Or User Hierarchy', 'none', OWNERS),
  operator('eq-useroruserhierarchyandteams', 'Equal User Or User Hierarchy And Teams', 'none', OWNERS),
  operator('eq-userlanguage', 'Equal User Language', 'none', [T.INTEGER]),
  operator('contain-values', 'Contain Values', 'many', MULTI_SELECTS),
  operator('not-contain-values', 'Does Not Contain Values', 'many', MULTI_SELECTS),
  operator('neq', 'Not Equal', 'one', NOT_OFFERED),
];

const BY_VALUE = new Map(CONDITION_OPERATORS.map(definition => [definition.value, definition]));

/** The definition of an operator, whatever the case of the text. Undefined for an operator FetchXML does not have. */
export function findOperator(value: string | null | undefined): OperatorDefinition | undefined {
  return BY_VALUE.get((value ?? '').toLowerCase());
}

/** The operators the select of a column offers, in the order of the table. Without `facts` it is the list of the column type. */
export function operatorsFor(attributeType: string, facts: Omit<OperatorColumn, 'type'> = {}): OperatorDefinition[] {
  const column: OperatorColumn = { ...facts, type: attributeType };
  return CONDITION_OPERATORS.filter(definition => suitsColumn(definition, column));
}

/** The operator names FetchXML accepts, sorted: the list the parser uses. */
export function allOperatorNames(): string[] {
  return CONDITION_OPERATORS.map(definition => definition.value).sort();
}

/** The operator names the editor completion offers, sorted: those that Dataverse does not reject. */
export function completionOperatorNames(): string[] {
  return CONDITION_OPERATORS.filter(definition => !definition.rejected).map(definition => definition.value).sort();
}

/**
 * Whether the operator may stand on the column: the type of the column is one the operator is offered for, and
 * `column` holds. A hierarchy operator on a lookup or on an id that is not the key of a table with a hierarchy is not.
 */
export function suitsColumn(definition: OperatorDefinition, column: OperatorColumn): boolean {
  return (definition.types as readonly string[]).includes(column.type) && (definition.column?.(column) ?? true);
}

const WHOLE_NUMBER_KINDS: readonly string[] = ['integer', 'count', 'fiscalCount', 'fiscalYear'];

/** The operator takes a whole number (a count, a year, a fiscal period), whatever the column type. */
export function takesWholeNumber(definition: OperatorDefinition | undefined): boolean {
  return !!definition && WHOLE_NUMBER_KINDS.includes(definition.operand);
}

/** The operator works only on the primary key of a table with a hierarchical relationship (above, under and the like). */
export function isHierarchyOperator(definition: OperatorDefinition): boolean {
  return definition.column === isHierarchyKey;
}

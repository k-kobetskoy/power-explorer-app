import { AttributeType } from './dataverse/attribute-types';
import { CONDITION_OPERATORS, allOperatorNames, findOperator, isHierarchyOperator, operatorsFor } from './condition-operators';
import { AttributeData } from './attribute-data';
import { FilterStaticData } from './ui/filter-static-data';
import { checkValueFormat, valueKindFor } from './value-format';

// The lists the app had before the catalog, as [operator, label]
const OLD_FilterBooleanOperators: [string, string][] = [
    ['eq', 'Equal'],
    ['ne', 'Not Equal'],
    ['in', 'In'],
    ['not-in', 'Not In'],
    ['null', 'Null'],
    ['not-null', 'Not Null']
  ];

const OLD_FilterDateTimeOperators: [string, string][] = [
    ['eq', 'Equal'],
    ['ne', 'Not Equal'],
    ['in', 'In'],
    ['not-in', 'Not In'],
    ['null', 'Null'],
    ['not-null', 'Not Null'],
    ['between', 'Between'],
    ['not-between', 'Not Between'],
    ['gt', 'Greater Than'],
    ['ge', 'Greater Equal'],
    ['lt', 'Less Than'],
    ['le', 'Less Equal'],
    ['in-fiscal-period', 'In Fiscal Period'],
    ['in-fiscal-period-and-year', 'In Fiscal Period And Year'],
    ['in-fiscal-year', 'In Fiscal Year'],
    ['in-or-after-fiscal-period-and-year', 'In Or After Fiscal Period And Year'],
    ['in-or-before-fiscal-period-and-year', 'In Or Before Fiscal Period And Year'],
    ['last-seven-days', 'Last 7 Days'],
    ['last-fiscal-period', 'Last Fiscal Period'],
    ['last-fiscal-year', 'Last Fiscal Year'],
    ['last-month', 'Last Month'],
    ['last-week', 'Last Week'],
    ['last-x-days', 'Last X Days'],
    ['last-x-fiscal-periods', 'Last X Fiscal Periods'],
    ['last-x-fiscal-years', 'Last X Fiscal Years'],
    ['last-x-hours', 'Last X Hours'],
    ['last-x-months', 'Last X Months'],
    ['last-x-weeks', 'Last X Weeks'],
    ['last-x-years', 'Last X Years'],
    ['last-year', 'Last Year'],
    ['next-seven-days', 'Next 7 Days'],
    ['next-fiscal-period', 'Next Fiscal Period'],
    ['next-fiscal-year', 'Next Fiscal Year'],
    ['next-month', 'Next Month'],
    ['next-week', 'Next Week'],
    ['next-x-days', 'Next X Days'],
    ['next-x-fiscal-periods', 'Next X Fiscal Periods'],
    ['next-x-fiscal-years', 'Next X Fiscal Years'],
    ['next-x-hours', 'Next X Hours'],
    ['next-x-months', 'Next X Months'],
    ['next-x-weeks', 'Next X Weeks'],
    ['next-x-years', 'Next X Years'],
    ['next-year', 'Next Year'],
    ['olderthan-x-years', 'Older Than X Years'],
    ['olderthan-x-months', 'Older Than X Months'],
    ['olderthan-x-weeks', 'Older Than X Weeks'],
    ['olderthan-x-days', 'Older Than X Days'],
    ['olderthan-x-hours', 'Older Than X Hours'],
    ['olderthan-x-minutes', 'Older Than X Minutes'],
    ['on', 'On'],
    ['on-or-after', 'On Or After'],
    ['on-or-before', 'On Or Before'],
    ['this-fiscal-period', 'This Fiscal Period'],
    ['this-fiscal-year', 'This Fiscal Year'],
    ['this-month', 'This Month'],
    ['this-week', 'This Week'],
    ['this-year', 'This Year'],
    ['today', 'Today'],
    ['tomorrow', 'Tomorrow'],
    ['yesterday', 'Yesterday'],
    ['not-on', 'Not On']
  ];

const OLD_FilterNumberOperators: [string, string][] = [
    ['eq', 'Equal'],
    ['ne', 'Not Equal'],
    ['in', 'In'],
    ['not-in', 'Not In'],
    ['null', 'Null'],
    ['not-null', 'Not Null'],
    ['between', 'Between'],
    ['not-between', 'Not Between'],
    ['gt', 'Greater Than'],
    ['ge', 'Greater Equal'],
    ['lt', 'Less Than'],
    ['le', 'Less Equal']
  ];

const OLD_FilterStringOperators: [string, string][] = [
    ['eq', 'Equal'],
    ['ne', 'Not Equal'],
    ['in', 'In'],
    ['not-in', 'Not In'],
    ['null', 'Null'],
    ['not-null', 'Not Null'],
    ['begins-with', 'Begins With'],
    ['not-begin-with', 'Does Not Begin With'],
    ['ends-with', 'Ends With'],
    ['not-end-with', 'Does Not End With'],
    ['like', 'Like'],
    ['not-like', 'Not Like']
  ];

const OLD_FilterIdOperators: [string, string][] = [
    ['eq', 'Equal'],
    ['ne', 'Not Equal'],
    ['in', 'In'],
    ['not-in', 'Not In'],
    ['null', 'Null'],
    ['not-null', 'Not Null'],
    ['above', 'Above'],
    ['eq-or-above', 'Above Or Equal'],
    ['under', 'Under'],
    ['eq-or-under', 'Under Or Equal'],
    ['not-under', 'Not Under'],
    ['eq-businessid', 'Equal Business ID'],
    ['ne-businessid', 'Not Equal Business ID'],
    ['eq-userid', 'Equal User ID'],
    ['ne-userid', 'Not Equal User ID']
  ];

const OLD_FilterPickListOperators: [string, string][] = [
    ['eq', 'Equal'],
    ['ne', 'Not Equal'],
    ['in', 'In'],
    ['not-in', 'Not In'],
    ['null', 'Null'],
    ['not-null', 'Not Null'],
    ['between', 'Between'],
    ['not-between', 'Not Between'],
    ['gt', 'Greater Than'],
    ['ge', 'Greater Equal'],
    ['lt', 'Less Than'],
    ['le', 'Less Equal']
  ];

const OLD_ValuelessOperators = [
    'null',
    'not-null',
    'yesterday',
    'today',
    'tomorrow',
    'last-seven-days',
    'next-seven-days',
    'last-week',
    'this-week',
    'next-week',
    'last-month',
    'this-month',
    'next-month',
    'last-year',
    'this-year',
    'next-year',
    'last-fiscal-period',
    'this-fiscal-period',
    'next-fiscal-period',
    'last-fiscal-year',
    'this-fiscal-year',
    'next-fiscal-year',
    'eq-userid',
    'ne-userid',
    'eq-businessid',
    'ne-businessid',
    'eq-useroruserteams',
    'eq-userteams',
    'eq-useroruserhierarchy',
    'eq-useroruserhierarchyandteams',
    'eq-userlanguage'
  ];

const OLD_MultiValueOperators = [
    'in',
    'not-in',
    'between',
    'not-between',
    'in-fiscal-period-and-year',
    'in-or-after-fiscal-period-and-year',
    'in-or-before-fiscal-period-and-year',
    'contain-values',
    'not-contain-values'
  ];

const OLD_TwoValueOperators = [
    'between',
    'not-between',
    'in-fiscal-period-and-year',
    'in-or-after-fiscal-period-and-year',
    'in-or-before-fiscal-period-and-year'
  ];

const OLD_IntegerOperators = [
    'last-x-hours',
    'last-x-days',
    'last-x-weeks',
    'last-x-months',
    'last-x-years',
    'last-x-fiscal-periods',
    'last-x-fiscal-years',
    'next-x-hours',
    'next-x-days',
    'next-x-weeks',
    'next-x-months',
    'next-x-years',
    'next-x-fiscal-periods',
    'next-x-fiscal-years',
    'olderthan-x-minutes',
    'olderthan-x-hours',
    'olderthan-x-days',
    'olderthan-x-weeks',
    'olderthan-x-months',
    'olderthan-x-years',
    'in-fiscal-year',
    'in-fiscal-period',
    'in-fiscal-period-and-year',
    'in-or-after-fiscal-period-and-year',
    'in-or-before-fiscal-period-and-year'
  ];

const OLD_ConditionOperators = [
    'above',
    'begins-with',
    'between',
    'contain-values',
    'ends-with',
    'eq',
    'eq-businessid',
    'eq-or-above',
    'eq-or-under',
    'eq-userid',
    'eq-userlanguage',
    'eq-useroruserhierarchy',
    'eq-useroruserhierarchyandteams',
    'eq-useroruserteams',
    'eq-userteams',
    'ge',
    'gt',
    'in',
    'in-fiscal-period',
    'in-fiscal-period-and-year',
    'in-fiscal-year',
    'in-or-after-fiscal-period-and-year',
    'in-or-before-fiscal-period-and-year',
    'last-fiscal-period',
    'last-fiscal-year',
    'last-month',
    'last-seven-days',
    'last-week',
    'last-x-days',
    'last-x-fiscal-periods',
    'last-x-fiscal-years',
    'last-x-hours',
    'last-x-months',
    'last-x-weeks',
    'last-x-years',
    'last-year',
    'le',
    'like',
    'lt',
    'ne',
    'ne-businessid',
    'ne-userid',
    'neq',
    'next-fiscal-period',
    'next-fiscal-year',
    'next-month',
    'next-seven-days',
    'next-week',
    'next-x-days',
    'next-x-fiscal-periods',
    'next-x-fiscal-years',
    'next-x-hours',
    'next-x-months',
    'next-x-weeks',
    'next-x-years',
    'next-year',
    'not-begin-with',
    'not-between',
    'not-contain-values',
    'not-end-with',
    'not-in',
    'not-like',
    'not-null',
    'not-on',
    'not-under',
    'null',
    'olderthan-x-days',
    'olderthan-x-hours',
    'olderthan-x-minutes',
    'olderthan-x-months',
    'olderthan-x-weeks',
    'olderthan-x-years',
    'on',
    'on-or-after',
    'on-or-before',
    'this-fiscal-period',
    'this-fiscal-year',
    'this-month',
    'this-week',
    'this-year',
    'today',
    'tomorrow',
    'under',
    'yesterday'
  ];

const pairs = (options: { name: string; value: string }[]): string[][] => options.map(option => [option.value, option.name]);

describe('The condition operator catalog', () => {
  const listOf = (type: string) => pairs(FilterStaticData.operatorOptions(type));
  const without = (list: string[][], operator: string) => list.filter(([value]) => value !== operator);

  it('gives the form lists the operators, labels and order they had before', () => {
    expect(listOf(AttributeType.BOOLEAN)).toEqual(OLD_FilterBooleanOperators);
    expect(listOf(AttributeType.STRING)).toEqual(OLD_FilterStringOperators);
    expect(listOf(AttributeType.MEMO)).toEqual(OLD_FilterStringOperators);
    for (const type of [AttributeType.PICKLIST, AttributeType.STATE, AttributeType.STATUS]) {
      expect(listOf(type), type).toEqual(OLD_FilterPickListOperators);
    }
    for (const type of [AttributeType.DECIMAL, AttributeType.BIG_INT, AttributeType.MONEY, AttributeType.DOUBLE]) {
      expect(listOf(type), type).toEqual(OLD_FilterNumberOperators);
    }
    expect(listOf(AttributeType.UNIQUE_IDENTIFIER)).toEqual(OLD_FilterIdOperators);
    // PER-176: the hierarchy operators work on a primary key only
    const hierarchy = ['above', 'eq-or-above', 'under', 'eq-or-under', 'not-under'];
    for (const type of [AttributeType.LOOKUP, AttributeType.CUSTOMER]) {
      expect(listOf(type), type).toEqual(OLD_FilterIdOperators.filter(([value]) => !hierarchy.includes(value)));
    }
  });

  it('does not offer not-on, which Dataverse rejects, for a date', () => {
    expect(listOf(AttributeType.DATE_TIME)).toEqual(without(OLD_FilterDateTimeOperators, 'not-on'));
    expect(findOperator('not-on')).toBeDefined();
    expect(AttributeData.ConditionOperators).toContain('not-on');
  });

  it('marks not-on as rejected and keeps it out of the editor completion only (PER-208)', () => {
    expect(CONDITION_OPERATORS.filter(definition => definition.rejected).map(definition => definition.value)).toEqual(['not-on']);
    expect(AttributeData.CompletionConditionOperators).not.toContain('not-on');
    expect(AttributeData.CompletionConditionOperators).toEqual(OLD_ConditionOperators.filter(name => name !== 'not-on'));
  });

  it('tells the hierarchy operators from the rest (PER-208)', () => {
    expect(CONDITION_OPERATORS.filter(isHierarchyOperator).map(definition => definition.value).sort())
      .toEqual(['above', 'eq-or-above', 'eq-or-under', 'not-under', 'under']);
  });

  it('offers eq-userlanguage for an integer column only, after the operators it had', () => {
    expect(listOf(AttributeType.INTEGER)).toEqual([...OLD_FilterNumberOperators, ['eq-userlanguage', 'Equal User Language']]);
    expect(listOf(AttributeType.DECIMAL).map(([value]) => value)).not.toContain('eq-userlanguage');
    expect(listOf(AttributeType.LOOKUP).map(([value]) => value)).not.toContain('eq-userlanguage');
  });

  it('gives an owner the operators on the user and the teams, and none that Dataverse rejects for it', () => {
    expect(listOf(AttributeType.OWNER).map(([value]) => value)).toEqual([
      'eq', 'ne', 'in', 'not-in', 'null', 'not-null', 'eq-userid', 'ne-userid',
      'eq-useroruserteams', 'eq-userteams', 'eq-useroruserhierarchy', 'eq-useroruserhierarchyandteams'
    ]);
  });

  it('keeps the full list of operators in its order', () => {
    expect(AttributeData.ConditionOperators).toEqual(OLD_ConditionOperators);
  });

  it('keeps the sets of operators without values, with several values, with two values and with a whole number', () => {
    expect([...FilterStaticData.ValuelessOperators].sort()).toEqual([...OLD_ValuelessOperators].sort());
    expect([...FilterStaticData.MultiValueOperators].sort()).toEqual([...OLD_MultiValueOperators].sort());
    expect([...FilterStaticData.TwoValueOperators].sort()).toEqual([...OLD_TwoValueOperators].sort());
    expect([...FilterStaticData.IntegerOperators].sort()).toEqual([...OLD_IntegerOperators].sort());
  });

  it('has each operator once, in lower case', () => {
    const names = CONDITION_OPERATORS.map(definition => definition.value);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every(name => name === name.toLowerCase())).toBe(true);
    expect(allOperatorNames()).toEqual([...names].sort());
  });

  it('finds an operator whatever its case', () => {
    expect(findOperator('NOT-NULL')?.values).toBe('none');
    expect(findOperator('zz')).toBeUndefined();
    expect(findOperator(undefined)).toBeUndefined();
  });

  it('offers an operator for a column type only when the table says so', () => {
    expect(operatorsFor(AttributeType.STRING).map(definition => definition.value)).toContain('like');
    expect(operatorsFor(AttributeType.INTEGER).map(definition => definition.value)).not.toContain('like');
  });
});

describe('The operators of a multi-select choice column (PER-215)', () => {
  const listOf = (type: string) => operatorsFor(type).map(definition => definition.value);

  it('are the ones Dataverse accepted on a sandbox, with the two that take several values last', () => {
    expect(listOf(AttributeType.MULTI_SELECT_PICKLIST)).toEqual([
      'eq', 'ne', 'in', 'not-in', 'null', 'not-null', 'contain-values', 'not-contain-values'
    ]);
  });

  it('are the only columns that get Contain Values and Does Not Contain Values', () => {
    for (const type of Object.values(AttributeType).filter(type => type !== AttributeType.MULTI_SELECT_PICKLIST)) {
      expect(listOf(type), type).not.toContain('contain-values');
      expect(listOf(type), type).not.toContain('not-contain-values');
    }
  });

  it('take several values, like In', () => {
    expect(FilterStaticData.isMultiValueOperator('contain-values')).toBe(true);
    expect(FilterStaticData.isMultiValueOperator('not-contain-values')).toBe(true);
    expect(FilterStaticData.isTwoValueOperator('contain-values')).toBe(false);
  });

  it('are not offered for a File or an Image, which only say whether they hold something (PER-363)', () => {
    for (const type of [AttributeType.FILE, AttributeType.IMAGE]) {
      expect(listOf(type), type).toEqual(['null', 'not-null']);
    }
  });

  it('are not offered for another Virtual column, which is filtered as text (PER-363)', () => {
    expect(listOf(AttributeType.VIRTUAL)).toEqual(listOf(AttributeType.STRING));
  });

  it('do not change the list of a choice column', () => {
    expect(pairs(FilterStaticData.operatorOptions(AttributeType.PICKLIST))).toEqual(OLD_FilterPickListOperators);
  });
});

describe('The operators that depend on the column (PER-172)', () => {
  const USER = ['eq-userid', 'ne-userid'];
  const BUSINESS_UNIT = ['eq-businessid', 'ne-businessid'];
  const offered = (type: string, facts?: { name?: string; targets?: readonly string[] }) =>
    operatorsFor(type, facts).map(definition => definition.value);
  const hasAll = (list: string[], operators: string[]) => operators.every(operator => list.includes(operator));
  const hasNone = (list: string[], operators: string[]) => operators.every(operator => !list.includes(operator));

  it('offers the user operators for a lookup to systemuser and the business unit ones for a lookup to businessunit', () => {
    const toUser = offered(AttributeType.LOOKUP, { name: 'createdby', targets: ['systemuser'] });
    expect(hasAll(toUser, USER)).toBe(true);
    expect(hasNone(toUser, BUSINESS_UNIT)).toBe(true);

    const toUnit = offered(AttributeType.LOOKUP, { name: 'owningbusinessunit', targets: ['businessunit'] });
    expect(hasAll(toUnit, BUSINESS_UNIT)).toBe(true);
    expect(hasNone(toUnit, USER)).toBe(true);
  });

  it('offers neither for a lookup to another table, whatever the case of the target', () => {
    expect(hasNone(offered(AttributeType.LOOKUP, { name: 'primarycontactid', targets: ['contact'] }), [...USER, ...BUSINESS_UNIT])).toBe(true);
    expect(hasAll(offered(AttributeType.LOOKUP, { targets: ['SystemUser'] }), USER)).toBe(true);
  });

  it('offers both when a lookup can point to both tables', () => {
    expect(hasAll(offered(AttributeType.LOOKUP, { targets: ['account', 'systemuser', 'businessunit'] }), [...USER, ...BUSINESS_UNIT])).toBe(true);
  });

  it('offers neither for a Customer column with its targets, and both without them', () => {
    expect(hasNone(offered(AttributeType.CUSTOMER, { targets: ['account', 'contact'] }), [...USER, ...BUSINESS_UNIT])).toBe(true);
    expect(hasAll(offered(AttributeType.CUSTOMER), [...USER, ...BUSINESS_UNIT])).toBe(true);
  });

  it('gives the full list when there is no data or the list of targets is empty', () => {
    expect(hasAll(offered(AttributeType.LOOKUP), [...USER, ...BUSINESS_UNIT])).toBe(true);
    expect(hasAll(offered(AttributeType.LOOKUP, { name: 'x', targets: [] }), [...USER, ...BUSINESS_UNIT])).toBe(true);
  });

  it('tells the keys systemuserid and businessunitid by the name of the column, in any table', () => {
    const user = offered(AttributeType.UNIQUE_IDENTIFIER, { name: 'SystemUserId' });
    expect(hasAll(user, USER)).toBe(true);
    expect(hasNone(user, BUSINESS_UNIT)).toBe(true);

    const unit = offered(AttributeType.UNIQUE_IDENTIFIER, { name: 'businessunitid' });
    expect(hasAll(unit, BUSINESS_UNIT)).toBe(true);
    expect(hasNone(unit, USER)).toBe(true);
  });

  it('offers neither for the other keys, such as accountid', () => {
    expect(hasNone(offered(AttributeType.UNIQUE_IDENTIFIER, { name: 'accountid' }), [...USER, ...BUSINESS_UNIT])).toBe(true);
  });

  it('leaves the list of an owner as it was', () => {
    expect(offered(AttributeType.OWNER, { name: 'ownerid', targets: ['systemuser', 'team'] })).toEqual(offered(AttributeType.OWNER));
    expect(hasAll(offered(AttributeType.OWNER), USER)).toBe(true);
    expect(hasNone(offered(AttributeType.OWNER), BUSINESS_UNIT)).toBe(true);
  });

  it('does not change the column types of the operators, which decide how a value is checked', () => {
    for (const operator of [...USER, ...BUSINESS_UNIT]) {
      expect(findOperator(operator)!.types).toContain(AttributeType.LOOKUP);
      expect(findOperator(operator)!.types).toContain(AttributeType.UNIQUE_IDENTIFIER);
    }
  });

  it('gives an operator without a condition to every column of its types', () => {
    expect(offered(AttributeType.LOOKUP, { targets: ['contact'] })).toEqual(expect.arrayContaining(['eq', 'ne', 'in']));
  });
});

describe('The hierarchy operators (PER-176)', () => {
  const HIERARCHY = ['above', 'eq-or-above', 'under', 'eq-or-under', 'not-under'];
  const offered = (type: string, facts?: { name?: string; hierarchyKeys?: readonly string[] }) =>
    operatorsFor(type, facts).map(definition => definition.value);
  const hasAll = (list: string[]) => HIERARCHY.every(operator => list.includes(operator));
  const hasNone = (list: string[]) => HIERARCHY.every(operator => !list.includes(operator));

  it('offers them on the key a hierarchical relationship points to, whatever the case of the name', () => {
    expect(hasAll(offered(AttributeType.UNIQUE_IDENTIFIER, { name: 'AccountId', hierarchyKeys: ['accountid'] }))).toBe(true);
  });

  it('offers none on another Uniqueidentifier column of a table with a hierarchy', () => {
    expect(hasNone(offered(AttributeType.UNIQUE_IDENTIFIER, { name: 'processid', hierarchyKeys: ['accountid'] }))).toBe(true);
  });

  it('offers none on any Uniqueidentifier column of a table without a hierarchy', () => {
    expect(hasNone(offered(AttributeType.UNIQUE_IDENTIFIER, { name: 'pet_taskid', hierarchyKeys: [] }))).toBe(true);
  });

  it('offers all of them while the hierarchy or the name of the column is not known', () => {
    expect(hasAll(offered(AttributeType.UNIQUE_IDENTIFIER, { name: 'accountid' }))).toBe(true);
    expect(hasAll(offered(AttributeType.UNIQUE_IDENTIFIER, { hierarchyKeys: [] }))).toBe(true);
    expect(hasAll(offered(AttributeType.UNIQUE_IDENTIFIER))).toBe(true);
  });

  it('offers none on a lookup or a Customer column, with or without data', () => {
    for (const type of [AttributeType.LOOKUP, AttributeType.CUSTOMER]) {
      expect(hasNone(offered(type))).toBe(true);
      expect(hasNone(offered(type, { name: 'parentaccountid', hierarchyKeys: ['accountid'] }))).toBe(true);
    }
  });

  it('does not change the column types of the operators, so a bad GUID after under on a lookup is still an error', () => {
    for (const operator of HIERARCHY) {
      expect(findOperator(operator)!.types).toEqual(expect.arrayContaining([AttributeType.UNIQUE_IDENTIFIER, AttributeType.LOOKUP, AttributeType.CUSTOMER]));
      expect(checkValueFormat(valueKindFor(operator, AttributeType.LOOKUP)!, 'not-a-guid')).not.toBeNull();
    }
  });
});

describe('The operators of hours and minutes (PER-175)', () => {
  const TIME_OPERATORS = ['last-x-hours', 'next-x-hours', 'olderthan-x-hours', 'olderthan-x-minutes'];
  const offered = (type: string, facts?: { dateOnly?: boolean }) => operatorsFor(type, facts).map(definition => definition.value);
  const hasAll = (list: string[]) => TIME_OPERATORS.every(operator => list.includes(operator));
  const hasNone = (list: string[]) => TIME_OPERATORS.every(operator => !list.includes(operator));

  it('are offered on a date column that holds a time', () => {
    expect(hasAll(offered(AttributeType.DATE_TIME, { dateOnly: false }))).toBe(true);
  });

  it('are not offered on a date column that holds only a day, and the other date operators stay', () => {
    const list = offered(AttributeType.DATE_TIME, { dateOnly: true });
    expect(hasNone(list)).toBe(true);
    expect(list).toEqual(expect.arrayContaining(['eq', 'gt', 'between', 'on', 'last-x-days', 'last-x-weeks', 'today', 'olderthan-x-days']));
  });

  it('are offered while it is not known what the column holds', () => {
    expect(hasAll(offered(AttributeType.DATE_TIME))).toBe(true);
    expect(hasAll(offered(AttributeType.DATE_TIME, {}))).toBe(true);
  });

  it('do not change the column types, so a value after them is still checked as a count', () => {
    for (const operator of TIME_OPERATORS) {
      expect(findOperator(operator)!.types).toEqual([AttributeType.DATE_TIME]);
      expect(checkValueFormat(valueKindFor(operator, AttributeType.DATE_TIME)!, 'abc')).not.toBeNull();
    }
  });

  it('leave the list of every other column type as it is', () => {
    for (const type of [AttributeType.INTEGER, AttributeType.STRING, AttributeType.LOOKUP]) {
      expect(operatorsFor(type, { dateOnly: true }).map(definition => definition.value)).toEqual(operatorsFor(type).map(definition => definition.value));
    }
  });
});

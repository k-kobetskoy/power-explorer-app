import { AttributeType } from './dataverse/attribute-types';
import { CONDITION_OPERATORS, allOperatorNames, findOperator, operatorsFor } from './condition-operators';
import { AttributeData } from './attribute-data';
import { FilterStaticData } from './ui/filter-static-data';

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
      expect(listOf(type)).withContext(type).toEqual(OLD_FilterPickListOperators);
    }
    for (const type of [AttributeType.DECIMAL, AttributeType.BIG_INT, AttributeType.MONEY, AttributeType.DOUBLE]) {
      expect(listOf(type)).withContext(type).toEqual(OLD_FilterNumberOperators);
    }
    for (const type of [AttributeType.UNIQUE_IDENTIFIER, AttributeType.LOOKUP, AttributeType.CUSTOMER]) {
      expect(listOf(type)).withContext(type).toEqual(OLD_FilterIdOperators);
    }
  });

  it('does not offer not-on, which Dataverse rejects, for a date', () => {
    expect(listOf(AttributeType.DATE_TIME)).toEqual(without(OLD_FilterDateTimeOperators, 'not-on'));
    expect(findOperator('not-on')).toBeDefined();
    expect(AttributeData.ConditionOperators).toContain('not-on');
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
    expect(names.every(name => name === name.toLowerCase())).toBeTrue();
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

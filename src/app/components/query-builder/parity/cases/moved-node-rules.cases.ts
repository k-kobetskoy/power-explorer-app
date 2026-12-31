/** Behaviour of the node rules that the tables of the other case files do not reach. */
import { ExpectedError, ParityCase } from '../case-types';
import {
  account, aggregateAccount, at, attribute, condition, contactLink, entityOf, fetchOf, filter, link, order, values, where
} from './case-xml';
import { Scenarios as CaseGroup } from './checking-scenarios.cases';

const COULD_NOT_CHECK = 'Could not check: *';
const COLUMN_TAKEN = (name: string) => `The column name '${name}' is used by another attribute; column names must be unique in the query`;
const ALIAS_TAKEN = (alias: string) => `The alias '${alias}' is already used by another entity or link-entity`;
const KEY_TAKEN = (name: string) =>
  `The column name '${name}' is the primary key of the main entity, which Dataverse returns on its own; column names must be unique in the query`;
const NO_ALIAS_IN_CROSS_APPLY =
  'A link-entity of type \'matchfirstrowusingcrossapply\' does not accept an alias on its columns: Dataverse rejects the query';
const NOT_IN_CROSS_APPLY = (use: string) => `A link-entity of type 'matchfirstrowusingcrossapply' cannot use ${use} on its columns: `
  + 'Dataverse rejects the query. Change the link type to \'inner\' or \'outer\', or delete this column';
const NOT_A_COLUMN = (name: string) => `'${name}' is not a valid attribute.`;
const ALIAS_MISSING = 'Alias attribute is required when using aggregation.';
const NO_ROLE = 'Choose Group by or a function. Every attribute of an aggregate query needs one.';
const NO_AGGREGATE_FOR_FUNCTION = 'Turn on Aggregate on the Fetch node to use an aggregate function';
const ONLY_PRIMARY_KEY = (operator: string, column: string) =>
  `Operator '${operator}' works only on the primary key of a table with a hierarchy. '${column}' is not one.`;
const NEEDS_VALUE = (operator: string) => `Operator '${operator}' needs a value.`;
const NEEDS_VALUES = (operator: string) => `Operator '${operator}' needs at least one value.`;
const NEEDS_TWO = (operator: string) => `Operator '${operator}' needs exactly two values.`;
const TAKES_ONE = (operator: string) => `Operator '${operator}' takes one value in the 'value' attribute, not <value> elements.`;
const CANNOT_COMPARE = 'Only Equal, Not Equal, Greater Than, Greater Equal, Less Than and Less Equal can compare with a column. '
  + 'Change the operator, or clear the column to type a value.';
const A_TYPE = (type: string) => `${type === 'Integer' ? 'an' : 'a'} ${type}`;
const DIFFERENT_TYPES = (other: string, otherType: string, own: string, ownType: string) =>
  `'${other}' is ${A_TYPE(otherType)} column, '${own}' is ${A_TYPE(ownType)} column. Compare columns of the same type.`;
const NO_SUCH_LINK = (name: string) => `No link-entity with alias or name '${name}'.`;
const NO_SUCH_ALIAS = (alias: string) => `No attribute with Group by or a function has the alias '${alias}'.`;
const SORTED_TWICE = (alias: string) => `The alias '${alias}' is already used in another order of this entity.`;
const SORTS_BY_ALIAS = (column: string) => `An aggregate query sorts by an alias. Choose one to replace the column '${column}'.`;

const GUID = '00000000-0000-0000-0000-000000000001';
const CROSS = 'link-type="matchfirstrowusingcrossapply"';
const valid = { canExecute: true };
const consequence = { consequence: true } as const;
const leaving = { afterLeave: true } as const;

const invalid = (errors: Record<string, ExpectedError[]>) => ({ canExecute: false, errors });
const node = 'entity/filter/condition';
const numbered = (path: string, index: number) => index ? `${path}[${index}]` : path;

const accountLink = (attributes: string, body = '') => link(`name="account" from="accountid" to="parentaccountid" ${attributes}`, body);
const crossApply = (body: string) => accountLink(CROSS, body);
const compare = (column: string, valueOf: string, operator = 'eq') => condition(`attribute="${column}" operator="${operator}" valueof="${valueOf}"`);
const grouped = attribute('name="name" alias="n" groupby="true"');

/** One condition for each text of attributes and body, with the errors each of them gets. */
function conditionsWith(...rows: [attributes: string, body: string, errors: ExpectedError[]][]) {
  const errors = rows.map(([, , ofRow], index) => [numbered(node, index), ofRow] as const).filter(([, ofRow]) => ofRow.length > 0);
  return {
    xml: where(rows.map(([attributes, body]) => condition(attributes, body)).join('')),
    expected: errors.length ? invalid(Object.fromEntries(errors)) : valid
  };
}

/** None, one, two and three values, and two values with an empty or blank third one. Only two filled ones pass. */
function twoValueCase(operator: string, column: string, first: string, second: string): ParityCase {
  const attributes = `attribute="${column}" operator="${operator}"`;
  const refused = [at('values', NEEDS_TWO(operator))];
  return {
    name: `${operator} takes exactly two filled values`,
    ...conditionsWith(
      [attributes, '', refused],
      [attributes, values(first), refused],
      [attributes, values(first, second), []],
      [attributes, values(first, second, second), refused],
      [attributes, values(first, second, ''), refused],
      [attributes, values(first, second, '   '), refused])
  };
}

export const MOVED_NODE_RULES: CaseGroup[] = [
  {
    topic: 'alias and column name collisions',
    cases: [
      {
        name: 'link aliases at different depths',
        xml: account(contactLink('alias="c"')
          + contactLink('alias="other"', link('name="account" from="accountid" to="parentcustomerid" alias="c"'))),
        expected: invalid({
          'entity/link-entity': [at('alias', ALIAS_TAKEN('c'))],
          'entity/link-entity[1]/link-entity': [at('alias', ALIAS_TAKEN('c'))],
        })
      },
      {
        name: 'an aliased column of a link named like a column of the entity',
        xml: account(attribute('name="name"') + contactLink('', attribute('name="fullname" alias="name"'))),
        expected: invalid({
          'entity/attribute': [at('name', COLUMN_TAKEN('name'))],
          'entity/link-entity/attribute': [at('alias', COLUMN_TAKEN('name'))],
        })
      },
      {
        name: 'one alias on two aggregates',
        xml: aggregateAccount(attribute('name="revenue" alias="t" aggregate="sum"')
          + attribute('name="numberofemployees" alias="t" aggregate="sum"')),
        expected: invalid({
          'entity/attribute': [at('alias', COLUMN_TAKEN('t'))],
          'entity/attribute[1]': [at('alias', COLUMN_TAKEN('t'))],
        })
      },
      {
        name: 'one column twice with one alias, next to another column with it',
        xml: account(attribute('name="name" alias="x"') + attribute('name="name" alias="x"') + attribute('name="revenue" alias="x"')),
        expected: invalid({
          'entity/attribute': [at('alias', COLUMN_TAKEN('x'))],
          'entity/attribute[1]': [at('alias', COLUMN_TAKEN('x'))],
          'entity/attribute[2]': [at('alias', COLUMN_TAKEN('x'))],
        })
      },
      {
        name: 'one column without an alias, written in two cases', environment: 'none',
        xml: account(attribute('name="name"') + attribute('name="Name"')), expected: valid
      },
      { name: 'two aliases of one column', xml: account(attribute('name="name" alias="a"') + attribute('name="name" alias="b"')), expected: valid },
      {
        name: 'one column without an alias in two links',
        xml: account(contactLink('alias="a"', attribute('name="fullname"')) + contactLink('alias="b"', attribute('name="fullname"'))),
        expected: valid
      },
      {
        name: 'an aggregate alias equal to the name of another attribute, or to its own column',
        xml: aggregateAccount(attribute('name="statecode" alias="g" groupby="true"')
          + attribute('name="accountid" alias="statecode" aggregate="count"') + attribute('name="name" alias="name" groupby="true"')),
        expected: valid
      },
      {
        name: 'one message for a node whose name and alias are the same',
        xml: account(attribute('name="name" alias="name"') + attribute('name="description" alias="Name"')),
        expected: invalid({
          'entity/attribute': [at('alias', COLUMN_TAKEN('name'))],
          'entity/attribute[1]': [at('alias', COLUMN_TAKEN('Name'))],
        })
      },
    ]
  },
  {
    topic: 'collisions of a cross apply link',
    cases: [
      {
        name: 'a column named like an attribute of the entity, in another case', environment: 'none',
        xml: account(attribute('name="name"') + contactLink(CROSS, attribute('name="Name"'))),
        expected: invalid({
          'entity/attribute': [at('name', COLUMN_TAKEN('name'))],
          'entity/link-entity/attribute': [at('name', COLUMN_TAKEN('Name'))],
        })
      },
      {
        name: 'a column named like the alias of an attribute of the entity',
        xml: account(attribute('name="description" alias="name"') + crossApply(attribute('name="name"'))),
        expected: invalid({
          'entity/attribute': [at('alias', COLUMN_TAKEN('name'))],
          'entity/link-entity/attribute': [at('name', COLUMN_TAKEN('name'))],
        })
      },
      { name: 'one column twice in one link is only a warning', xml: account(crossApply(attribute('name="name"') + attribute('name="name"'))), expected: valid },
      {
        name: 'the primary key of the main entity in another case',
        xml: account(crossApply(attribute('name="AccountId"'))),
        expected: invalid({ 'entity/link-entity/attribute': [at('name', NOT_A_COLUMN('AccountId')), at('name', KEY_TAKEN('AccountId'))] })
      },
      {
        name: 'a selected primary key is an ordinary collision',
        xml: account(attribute('name="accountid"') + crossApply(attribute('name="accountid"'))),
        expected: invalid({
          'entity/attribute': [at('name', COLUMN_TAKEN('accountid'))],
          'entity/link-entity/attribute': [at('name', COLUMN_TAKEN('accountid'))],
        })
      },
      { name: 'the primary key of another table', xml: account(contactLink(CROSS, attribute('name="contactid"'))), expected: valid },
      {
        name: 'the primary key in a query with distinct="1"',
        xml: fetchOf('distinct="1"', `<entity name="account">${crossApply(attribute('name="accountid"'))}</entity>`),
        expected: valid
      },
      {
        name: 'the primary key in a query with distinct="false"',
        xml: fetchOf('distinct="false"', `<entity name="account">${crossApply(attribute('name="accountid"'))}</entity>`),
        expected: invalid({ 'entity/link-entity/attribute': [at('name', KEY_TAKEN('accountid'))] })
      },
      {
        name: 'the primary key in an aggregate query',
        xml: aggregateAccount(grouped + crossApply(attribute('name="accountid" groupby="true"'))),
        expected: invalid({ 'entity/link-entity/attribute': [at('alias', ALIAS_MISSING, leaving)] })
      },
      {
        name: 'the primary key in a query that is distinct and aggregate',
        xml: fetchOf('aggregate="true" distinct="true"', `<entity name="account">${crossApply(attribute('name="accountid" groupby="true"'))}</entity>`),
        expected: invalid({ 'entity/link-entity/attribute': [at('alias', ALIAS_MISSING, leaving)] })
      },
      {
        name: 'the other collisions stay in a distinct query',
        xml: fetchOf('distinct="true"', `<entity name="account">${attribute('name="accountid"')}`
          + crossApply(attribute('name="accountid"') + attribute('name="name"'))
          + crossApply(attribute('name="name"'))
          + crossApply(attribute('name="description" alias="x"'))
          + '</entity>'),
        expected: invalid({
          'entity/attribute': [at('name', COLUMN_TAKEN('accountid'))],
          'entity/link-entity/attribute': [at('name', COLUMN_TAKEN('accountid'))],
          'entity/link-entity/attribute[1]': [at('name', COLUMN_TAKEN('name'))],
          'entity/link-entity[1]/attribute': [at('name', COLUMN_TAKEN('name'))],
          'entity/link-entity[2]/attribute': [at('alias', NO_ALIAS_IN_CROSS_APPLY)],
        })
      },
      {
        name: 'an aggregate query takes an alias on a count column only',
        xml: aggregateAccount(grouped + crossApply(
          attribute('name="name" alias="a" groupby="true"') + attribute('name="createdon" alias="b" aggregate="max"')
          + attribute('name="name" alias="c" aggregate="countcolumn"') + attribute('name="accountid" alias="d" aggregate="count"'))),
        expected: invalid({
          'entity/link-entity/attribute': [at('alias', NOT_IN_CROSS_APPLY('groupby'))],
          'entity/link-entity/attribute[1]': [at('alias', NOT_IN_CROSS_APPLY('aggregate \'max\''))],
          'entity/link-entity/attribute[2]': [at('alias', NOT_IN_CROSS_APPLY('aggregate \'countcolumn\''))],
        })
      },
      {
        name: 'an alias on a count column outside an aggregate query',
        xml: account(crossApply(attribute('name="name" alias="c" aggregate="count"'))),
        expected: invalid({
          'entity/link-entity/attribute': [at('alias', NO_ALIAS_IN_CROSS_APPLY), at('aggregate', NO_AGGREGATE_FOR_FUNCTION)]
        })
      },
      {
        name: 'the alias of an accepted count column is its column name',
        xml: aggregateAccount(attribute('name="name" alias="c" groupby="true"')
          + crossApply(attribute('name="name" alias="C" aggregate="count"'))),
        expected: invalid({
          'entity/attribute': [at('alias', COLUMN_TAKEN('c'))],
          'entity/link-entity/attribute': [at('alias', COLUMN_TAKEN('C'))],
        })
      },
      {
        name: 'the link type written in another case still refuses an alias on a column',
        xml: account(accountLink('link-type="MatchFirstRowUsingCrossApply"', attribute('name="name" alias="x"'))),
        expected: invalid({
          'entity/link-entity': [at('link-type', 'Invalid link type.')],
          'entity/link-entity/attribute': [at('alias', NO_ALIAS_IN_CROSS_APPLY)],
        })
      },
      {
        name: 'columns of other link types are named by their prefix',
        xml: account(attribute('name="name"') + accountLink('link-type="inner"', attribute('name="name"'))
          + accountLink('link-type="outer"', attribute('name="accountid"'))),
        expected: valid
      },
      { name: 'an alias on a column of another link type', xml: account(accountLink('link-type="inner"', attribute('name="name" alias="x"'))), expected: valid },
      {
        name: 'the primary key is not told while the entity list failed, and is after a Reload',
        xml: account(crossApply(attribute('name="accountid"'))), server: { entities: 'fail' },
        expected: invalid({
          'entity': [at('name', COULD_NOT_CHECK)],
          'entity/link-entity': [
            at('name', COULD_NOT_CHECK),
            at('from', 'Link entity could not be checked', consequence),
            at('to', 'Parent entity could not be checked', consequence),
          ],
          'entity/link-entity/attribute': [at('name', 'Parent entity could not be checked', consequence)],
        }),
        then: [
          { event: { server: {} }, expected: invalid({
            'entity': [at('name', COULD_NOT_CHECK)],
            'entity/link-entity': [
              at('name', COULD_NOT_CHECK),
              at('from', 'Link entity could not be checked', consequence),
              at('to', 'Parent entity could not be checked', consequence),
            ],
            'entity/link-entity/attribute': [at('name', 'Parent entity could not be checked', consequence)],
          }) },
          { event: { reload: true }, expected: invalid({ 'entity/link-entity/attribute': [at('name', KEY_TAKEN('accountid'))] }) },
        ]
      },
    ]
  },
  {
    topic: 'aggregate functions and column types',
    cases: [
      {
        name: 'Minimum of text, a lookup and a Boolean column',
        xml: aggregateAccount(['name', 'primarycontactid', 'donotemail']
          .map((column, index) => attribute(`name="${column}" alias="a${index}" aggregate="min"`)).join('')),
        expected: invalid(Object.fromEntries(['name', 'primarycontactid', 'donotemail'].map((column, index) => [
          numbered('entity/attribute', index),
          [at('aggregate', `Minimum works only on number and date columns, and '${column}' is not one.`)]
        ])))
      },
      {
        name: 'a count of a multi-select choice, and Group by of a choice',
        xml: aggregateAccount(attribute('name="tags" alias="t" aggregate="count"') + attribute('name="industrycode" alias="i" groupby="true"')),
        expected: valid
      },
      {
        name: 'no type error outside an aggregate query',
        xml: account(attribute('name="name" aggregate="sum"')),
        expected: {
          ...invalid({ 'entity/attribute': [at('aggregate', NO_AGGREGATE_FOR_FUNCTION)] }),
          requests: ['columns:account', 'entities']
        }
      },
      {
        name: 'no type error without an environment', environment: 'none',
        xml: aggregateAccount(attribute('name="name" alias="s" aggregate="sum"')), expected: { ...valid, requests: [] }
      },
      {
        name: 'the type is judged once failed columns load after a Reload',
        xml: aggregateAccount(attribute('name="name" alias="s" aggregate="sum"')), server: { columns: 'fail' },
        expected: invalid({ 'entity/attribute': [at('name', COULD_NOT_CHECK)] }),
        then: [
          { event: { server: {} }, expected: { ...invalid({ 'entity/attribute': [at('name', COULD_NOT_CHECK)] }), requests: [] } },
          {
            event: { reload: true },
            expected: invalid({ 'entity/attribute': [at('aggregate', 'Sum works only on number columns, and \'name\' is not one.')] })
          },
        ]
      },
    ]
  },
  {
    topic: 'comparisons with a column',
    cases: [
      {
        name: 'an operator without a value is left to the warning',
        xml: account(contactLink('alias="c"') + filter(compare('name', 'c.fullname', 'null') + compare('name', 'c.fullname', 'not-null'))),
        expected: valid
      },
      {
        name: 'a condition inside a link sees its own alias and the main entity',
        xml: account(contactLink('alias="c"',
          filter(compare('fullname', 'c.fullname') + compare('fullname', 'fullname') + compare('fullname', 'account.name')))),
        expected: valid
      },
      {
        name: 'a column of a link of another type',
        xml: account(contactLink('alias="c"') + filter(compare('name', 'c.creditlimit'))),
        expected: invalid({ [node]: [at('valueof', DIFFERENT_TYPES('c.creditlimit', 'Money', 'name', 'String'))] })
      },
      {
        name: 'an empty valueof under an operator that cannot compare gets one error',
        xml: where(compare('name', '', 'like')),
        expected: invalid({ [node]: [at('valueof', CANNOT_COMPARE)] })
      },
      {
        name: 'an unknown column of the condition is told only by the name check',
        xml: where(compare('zzz', 'nosuch')), expected: invalid({ [node]: [at('attribute', NOT_A_COLUMN('zzz'))] })
      },
      { name: 'no comparison without an environment', environment: 'none', xml: where(compare('name', 'nosuch')), expected: valid },
    ]
  },
  {
    topic: 'hierarchy operators',
    cases: [
      {
        name: 'the key of a table without a hierarchy that entityname names',
        xml: account(contactLink('alias="c"')
          + filter(condition(`entityname="c" attribute="contactid" operator="under" value="${GUID}"`))),
        expected: invalid({ [node]: [at('operator', ONLY_PRIMARY_KEY('under', 'contactid'))] })
      },
      {
        name: 'an unknown entityname gets no operator error',
        xml: where(condition('entityname="zz" attribute="name" operator="under" value="a"')),
        expected: invalid({ [node]: [at('entityname', NO_SUCH_LINK('zz'))] })
      },
      {
        name: 'a lookup is wrong without the hierarchy keys, which are not asked for',
        xml: where(condition(`attribute="parentaccountid" operator="under" value="${GUID}"`)), server: { hierarchyKeys: 'wait' },
        expected: {
          ...invalid({ [node]: [at('operator', ONLY_PRIMARY_KEY('under', 'parentaccountid'))] }),
          requests: ['columns:account', 'entities']
        }
      },
      { name: 'no hierarchy check without an environment', environment: 'none', xml: where(condition('attribute="name" operator="under" value="a"')), expected: valid },
    ]
  },
  {
    topic: 'the parts of a condition',
    cases: [
      {
        name: 'a column of spaces is missing', xml: where(condition('attribute="  " operator="null"')),
        expected: invalid({ [node]: [at('attribute', 'Attribute \'attribute\' is required.')] })
      },
      {
        name: 'operators without a value in any case',
        ...conditionsWith(
          ['attribute="name" operator="NOT-NULL"', '', []],
          ['attribute="createdon" operator="This-Month"', '', []])
      },
      {
        name: 'In and Not In in any case need a value',
        ...conditionsWith(
          ['attribute="name" operator="IN"', '', [at('values', NEEDS_VALUES('IN'))]],
          ['attribute="name" operator="not-in"', '', [at('values', NEEDS_VALUES('not-in'))]])
      },
      {
        name: 'the value attribute is not a <value> element', xml: where(condition('attribute="name" operator="in" value="x"')),
        expected: invalid({ [node]: [at('values', NEEDS_VALUES('in'))] })
      },
      {
        name: 'a <value> element under one value next to value, empty, or next to valueof',
        ...conditionsWith(
          ['attribute="name" operator="eq" value="abc"', values('def'), [at('value', TAKES_ONE('eq'))]],
          ['attribute="name" operator="eq"', values(''), [at('value', TAKES_ONE('eq'))]],
          ['attribute="name" operator="eq" valueof="description"', values('a'), [at('value', TAKES_ONE('eq'))]])
      },
      { name: 'a <value> element under an operator without a value', xml: where(condition('attribute="name" operator="null"', values('a'))), expected: valid },
      twoValueCase('between', 'numberofemployees', '1', '2'),
      twoValueCase('not-between', 'numberofemployees', '1', '2'),
      twoValueCase('in-fiscal-period-and-year', 'createdon', '1', '2026'),
      twoValueCase('in-or-after-fiscal-period-and-year', 'createdon', '1', '2026'),
      twoValueCase('in-or-before-fiscal-period-and-year', 'createdon', '1', '2026'),
      {
        name: 'two-value operators in any case',
        ...conditionsWith(
          ['attribute="numberofemployees" operator="Between"', values('1', '2'), []],
          ['attribute="numberofemployees" operator="NOT-BETWEEN"', values('1', '2', ''), [at('values', NEEDS_TWO('NOT-BETWEEN'))]])
      },
    ]
  },
  {
    topic: 'the format of a value',
    cases: [
      {
        name: 'values that the type of the column takes',
        ...conditionsWith(
          ['attribute="revenue" operator="eq" value="1.5"', '', []],
          ['attribute="donotemail" operator="eq" value="true"', '', []],
          ['attribute="createdon" operator="on" value="2026-01-05T10:00"', '', []],
          ['attribute="name" operator="eq" value="1,5"', '', []],
          ['attribute="numberofemployees" operator="eq" value=" 15 "', '', []])
      },
      {
        name: 'values that the type of the column refuses',
        ...conditionsWith(
          ['attribute="revenue" operator="eq" value="1,5"', '', [at('value', '\'1,5\' is not a number.')]],
          ['attribute="numberofemployees" operator="eq" value="1,5"', '', [at('value', '\'1,5\' is not a whole number.')]],
          ['attribute="donotemail" operator="eq" value="2"', '', [at('value', '\'2\' is not a Boolean, use 1, 0, true or false.')]],
          ['attribute="accountid" operator="eq" value="00000000-0000"', '', [at('value', '\'00000000-0000\' is not a valid GUID.')]])
      },
      {
        name: 'each wrong value of several',
        xml: where(condition('attribute="numberofemployees" operator="in"', values('1', 'abc', '2', '1.5'))),
        expected: invalid({ [node]: [at('values', '\'abc\' is not a whole number.'), at('values', '\'1.5\' is not a whole number.')] })
      },
      {
        name: 'the values of between', xml: where(condition('attribute="createdon" operator="between"', values('2026-01-05', 'abc'))),
        expected: invalid({ [node]: [at('values', '\'abc\' is not a valid date.')] })
      },
      {
        name: 'neither the value attribute under several values nor a <value> under one value',
        ...conditionsWith(
          ['attribute="numberofemployees" operator="in" value="abc"', values('1'), []],
          ['attribute="numberofemployees" operator="eq" value="1"', values('abc'), [at('value', TAKES_ONE('eq'))]])
      },
      {
        name: 'the column of the link that entityname names',
        xml: account(contactLink('alias="c"') + filter(condition('entityname="c" attribute="creditlimit" operator="eq" value="abc"'))),
        expected: invalid({ [node]: [at('value', '\'abc\' is not a number.')] })
      },
      {
        name: 'an empty value is only missing',
        ...conditionsWith(
          ['attribute="numberofemployees" operator="eq" value=""', '', [at('value', NEEDS_VALUE('eq'))]],
          ['attribute="numberofemployees" operator="eq" value="   "', '', [at('value', NEEDS_VALUE('eq'))]],
          ['attribute="numberofemployees" operator="in"', values('', ''), [at('values', NEEDS_VALUES('in'))]])
      },
      {
        name: 'a condition with an empty column', xml: where(condition('attribute="" operator="eq" value="abc"')),
        expected: invalid({ [node]: [at('attribute', 'Attribute \'attribute\' is required.')] })
      },
      {
        name: 'an unknown entityname gets no format error',
        xml: where(condition('entityname="zz" attribute="numberofemployees" operator="eq" value="abc"')),
        expected: invalid({ [node]: [at('entityname', NO_SUCH_LINK('zz'))] })
      },
      {
        name: 'an unknown entity gets no format error',
        xml: entityOf('accont', filter(condition('attribute="numberofemployees" operator="eq" value="abc"'))),
        expected: invalid({
          'entity': [at('name', 'Entity \'accont\' not found.')],
          [node]: [at('attribute', 'The entity of this column is not valid', consequence)],
        })
      },
      {
        name: 'a comparison with a column does not read the value',
        xml: where(condition('attribute="numberofemployees" operator="eq" value="abc" valueof="revenue"')),
        expected: invalid({ [node]: [at('valueof', DIFFERENT_TYPES('revenue', 'Money', 'numberofemployees', 'Integer'))] })
      },
      {
        name: 'no format error without an environment', environment: 'none',
        xml: where(condition('attribute="numberofemployees" operator="eq" value="abc"')), expected: valid
      },
      {
        name: 'no format error for an operator that the type does not offer',
        ...conditionsWith(
          ['attribute="numberofemployees" operator="neq" value="abc"', '', []],
          ['attribute="createdon" operator="not-on" value="abc"', '', [at('operator', 'Dataverse does not support the operator \'not-on\'')]],
          ['attribute="numberofemployees" operator="last-x-days" value="abc"', '', []],
          ['attribute="numberofemployees" operator="zz" value="abc"', '', [at('operator', '\'zz\' is not a valid condition operator')]])
      },
      { name: 'no format error for an operator without a value', xml: where(condition('attribute="numberofemployees" operator="null" value="abc"')), expected: valid },
    ]
  },
  {
    topic: 'top and paging',
    cases: [
      { name: 'a total record count written as 0', xml: fetchOf('top="10" returntotalrecordcount="0"', '<entity name="account" />'), expected: valid },
      { name: 'a blank page is not set', xml: fetchOf('top="10" page="   " returntotalrecordcount=""', '<entity name="account" />'), expected: valid },
      { name: 'a blank top is not set', xml: fetchOf('top="   " count="50"', '<entity name="account" />'), expected: valid },
    ]
  },
  {
    topic: 'the column type of an order',
    cases: [
      {
        name: 'not judged in an aggregate query', xml: aggregateAccount(order('attribute="tags"')),
        expected: invalid({ 'entity/order': [at('alias', SORTS_BY_ALIAS('tags'))] })
      },
      { name: 'not judged without an environment', environment: 'none', xml: account(order('attribute="tags"')), expected: valid },
      {
        name: 'judged once failed columns load after a Reload', xml: account(order('attribute="tags"')), server: { columns: 'fail' },
        expected: invalid({ 'entity/order': [at('attribute', COULD_NOT_CHECK)] }),
        then: [{
          event: { server: {} }, expected: invalid({ 'entity/order': [at('attribute', COULD_NOT_CHECK)] })
        }, {
          event: { reload: true },
          expected: invalid({ 'entity/order': [at('attribute', 'Dataverse cannot sort by the multi-select choice column \'tags\'.')] })
        }]
      },
    ]
  },
  {
    topic: 'what an order sorts by',
    cases: [
      {
        name: 'a blank column is missing', xml: account(order('attribute="   "')),
        expected: invalid({ 'entity/order': [at('attribute', 'Order needs an attribute.', leaving)] })
      },
      {
        name: 'an alias next to a column in an ordinary query', xml: account(order('attribute="name" alias="total"')),
        expected: invalid({ 'entity/order': [at('attribute', 'Sorting by the alias \'total\' works only in an aggregate query. Choose a column.')] })
      },
      {
        name: 'the aliases of a grouped and of an aggregated attribute',
        xml: aggregateAccount(grouped + attribute('name="accountid" alias="total" aggregate="count"')
          + order('alias="n"') + order('alias="total"')),
        expected: valid
      },
      {
        name: 'a blank alias is missing', xml: aggregateAccount(grouped + order('alias="  "')),
        expected: invalid({ 'entity/order': [at('alias', 'Choose an alias to sort by.', leaving)] })
      },
      {
        name: 'a column next to an alias in an aggregate query', xml: aggregateAccount(grouped + order('attribute="name" alias="n"')),
        expected: invalid({ 'entity/order': [at('alias', SORTS_BY_ALIAS('name'))] })
      },
      {
        name: 'the alias of an attribute without Group by or a function',
        xml: aggregateAccount(grouped + attribute('name="description" alias="phone"') + order('alias="phone"')),
        expected: invalid({
          'entity/attribute[1]': [at('aggregate', NO_ROLE, leaving)],
          'entity/order': [at('alias', NO_SUCH_ALIAS('phone'))],
        })
      },
      {
        name: 'two orders by one alias in two cases', xml: aggregateAccount(grouped + order('alias="n"') + order('alias="N"')),
        expected: invalid({ 'entity/order': [at('alias', SORTED_TWICE('n'))], 'entity/order[1]': [at('alias', SORTED_TWICE('N'))] })
      },
      {
        name: 'an order with entityname takes the aliases of that link',
        xml: aggregateAccount(grouped + order('entityname="c" alias="last"') + order('entityname="c" alias="n"')
          + contactLink('alias="c"', attribute('name="fullname" alias="last" groupby="true"'))),
        expected: invalid({ 'entity/order[1]': [at('alias', NO_SUCH_ALIAS('n'))] })
      },
      {
        name: 'an order inside a link takes the aliases of the link only',
        xml: aggregateAccount(grouped + contactLink('', attribute('name="fullname" alias="last" groupby="true"') + order('alias="n"'))),
        expected: invalid({ 'entity/link-entity/order': [at('alias', NO_SUCH_ALIAS('n'))] })
      },
      {
        name: 'an unknown entityname gets no alias error', xml: aggregateAccount(grouped + order('entityname="zz" alias="anything"')),
        expected: invalid({ 'entity/order': [at('entityname', NO_SUCH_LINK('zz'))] })
      },
      {
        name: 'one alias in two entities is not sorted twice',
        xml: aggregateAccount(attribute('name="name" alias="city" groupby="true"') + order('alias="city"')
          + contactLink('', attribute('name="fullname" alias="city" groupby="true"') + order('alias="city"'))),
        expected: invalid({
          'entity/attribute': [at('alias', COLUMN_TAKEN('city'))],
          'entity/link-entity/attribute': [at('alias', COLUMN_TAKEN('city'))],
        })
      },
    ]
  },
];

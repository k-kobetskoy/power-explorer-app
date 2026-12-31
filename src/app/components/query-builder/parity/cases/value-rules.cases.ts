/** Rules about the text of one attribute, whatever the tables of the environment are. */
import { RuleCases } from '../case-types';
import {
  account, aggregateAccount, at, attribute, condition, contactLink, fetchOf, filter, link, off, order, where
} from './case-xml';

const ALIAS_RULE = 'Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.';
const BOOLEAN_RULE = 'The value must be a boolean.';
const NO_AGGREGATE_FOR_FUNCTION = 'Turn on Aggregate on the Fetch node to use an aggregate function';
const NO_AGGREGATE_FOR_GROUP_BY = 'Turn on Aggregate on the Fetch node to use Group by';
const FILTER_TYPE_RULE = 'Invalid filter type. Use \'and\' or \'or\'.';

const UNION_NEEDS_OR = 'Union works only with the filter type Or.';
const ONE_UNION = 'Only one filter of the query can have the hint Union.';
const unknownHint = (hint: string) => `'${hint}' is not a hint Dataverse accepts. Choose Union or remove the hint.`;

const valid = { canExecute: true };
const invalid = (path: string, field: string, message: string) => ({ canExecute: false, errors: { [path]: [at(field, message)] } });

const attributeNode = 'entity/attribute';
const linkNode = 'entity/link-entity';
const conditionNode = 'entity/filter/condition';

export const VALUE_RULES: RuleCases[] = [
  {
    rule: 'alias',
    valid: [
      { name: 'letters, digits, underscores and dots', xml: account(attribute('name="name" alias="_a.b_1"')), expected: valid },
      { name: 'an alias of a link-entity', xml: account(contactLink('alias="pc"')), expected: valid },
    ],
    error: [
      {
        name: 'a hyphen', xml: account(attribute('name="name" alias="total-revenue"')),
        expected: invalid(attributeNode, 'alias', ALIAS_RULE)
      },
      { name: 'a leading digit on a link-entity', xml: account(contactLink('alias="1st"')), expected: invalid(linkNode, 'alias', ALIAS_RULE) },
    ],
    boundary: [
      { name: 'an empty alias is no alias', xml: account(attribute('name="name" alias=""')), expected: valid },
      { name: 'a dot first', xml: account(attribute('name="name" alias=".a"')), expected: invalid(attributeNode, 'alias', ALIAS_RULE) },
      { name: 'a letter outside ASCII', xml: account(attribute('name="name" alias="été"')), expected: invalid(attributeNode, 'alias', ALIAS_RULE) },
      // Dataverse accepts any alias of an entity (PER-222)
      { name: 'the alias of the entity is not checked', xml: '<fetch><entity name="account" alias="1 a-b" /></fetch>', expected: valid },
    ],
  },
  {
    rule: 'aggregateFunction',
    valid: [
      { name: 'a known function', xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="sum"')), expected: valid },
      {
        name: 'every function',
        xml: aggregateAccount(['count', 'countcolumn', 'sum', 'avg', 'min', 'max']
          .map(fn => attribute(`name="revenue" alias="${fn}_of_revenue" aggregate="${fn}"`)).join('')),
        expected: valid
      },
    ],
    error: [
      {
        name: 'an unknown function', xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="total"')),
        expected: invalid(attributeNode, 'aggregate', '\'total\' is not a valid aggregate function name')
      },
    ],
    boundary: [
      { name: 'spaces around a function', xml: aggregateAccount(attribute('name="revenue" alias="c" aggregate=" count "')), expected: valid },
      {
        name: 'upper case', xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="SUM"')),
        expected: invalid(attributeNode, 'aggregate', '\'SUM\' is not a valid aggregate function name')
      },
      { name: 'an empty function is no function', xml: account(attribute('name="name" aggregate=""')), expected: valid },
      { name: '"false" is no function', xml: account(attribute('name="name" aggregate="false"')), expected: valid },
      { name: '"0" is no function', xml: account(attribute('name="name" aggregate="0"')), expected: valid },
      {
        name: '"false" in an aggregate query leaves the attribute without a role',
        xml: aggregateAccount(attribute('name="name" alias="n" aggregate="false"')),
        expected: {
          canExecute: false,
          errors: {
            [attributeNode]: [at('aggregate', 'Choose Group by or a function. Every attribute of an aggregate query needs one.', { afterLeave: true })]
          }
        }
      },
    ],
  },
  {
    rule: 'conditionOperator',
    valid: [
      { name: 'a known operator', xml: where(condition('attribute="name" operator="like" value="a%"')), expected: valid },
      { name: 'an operator that the form does not offer', xml: where(condition('attribute="name" operator="neq" value="a"')), expected: valid },
    ],
    error: [
      {
        name: 'an unknown operator', xml: where(condition('attribute="name" operator="equals" value="a"')),
        expected: invalid(conditionNode, 'operator', '\'equals\' is not a valid condition operator')
      },
      {
        name: 'an operator that Dataverse rejects', xml: where(condition('attribute="createdon" operator="not-on" value="2026-01-01"')),
        expected: invalid(conditionNode, 'operator', 'Dataverse does not support the operator \'not-on\'')
      },
    ],
    boundary: [
      { name: 'case is not judged', xml: where(condition('attribute="name" operator="EQ" value="a"')), expected: valid },
      // A missing operator is told by conditionRequiredParts
      {
        name: 'a value without an operator', xml: where(condition('attribute="name" value="a"')),
        expected: invalid(conditionNode, 'operator', 'Attribute \'operator\' is required.')
      },
    ],
  },
  {
    rule: 'aggregateWithFetchAggregate',
    valid: [
      { name: 'a function in an aggregate query', xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="sum"')), expected: valid },
    ],
    error: [
      {
        name: 'a function in an ordinary query', xml: account(attribute('name="revenue" aggregate="sum"')),
        expected: invalid(attributeNode, 'aggregate', NO_AGGREGATE_FOR_FUNCTION)
      },
    ],
    boundary: [
      {
        name: 'aggregate="false" on the fetch', xml: fetchOf('aggregate="false"', `<entity name="account">${attribute('name="revenue" aggregate="sum"')}</entity>`),
        expected: invalid(attributeNode, 'aggregate', NO_AGGREGATE_FOR_FUNCTION)
      },
      {
        name: 'aggregate="1" on the fetch', xml: fetchOf('aggregate="1"', `<entity name="account">${attribute('name="revenue" alias="s" aggregate="sum"')}</entity>`),
        expected: valid
      },
    ],
  },
  {
    rule: 'groupBy',
    valid: [
      { name: 'Group by in an aggregate query', xml: aggregateAccount(attribute('name="name" alias="n" groupby="true"')), expected: valid },
      { name: 'groupby="false" in an ordinary query', xml: account(attribute('name="name" groupby="false"')), expected: valid },
    ],
    error: [
      {
        name: 'Group by in an ordinary query', xml: account(attribute('name="name" groupby="true"')),
        expected: invalid(attributeNode, 'groupby', NO_AGGREGATE_FOR_GROUP_BY)
      },
    ],
    boundary: [
      { name: 'groupby="1"', xml: account(attribute('name="name" groupby="1"')), expected: invalid(attributeNode, 'groupby', NO_AGGREGATE_FOR_GROUP_BY) },
    ],
  },
  {
    rule: 'dateGrouping',
    valid: [
      { name: 'a known date grouping', xml: aggregateAccount(attribute('name="createdon" alias="m" groupby="true" dategrouping="fiscal-year"')), expected: valid },
      {
        name: 'every date grouping',
        xml: aggregateAccount(['day', 'week', 'month', 'quarter', 'year', 'fiscal-period', 'fiscal-year']
          .map((grouping, index) => attribute(`name="createdon" alias="d${index}" groupby="true" dategrouping="${grouping}"`)).join('')),
        expected: valid
      },
    ],
    error: [
      {
        name: 'an unknown date grouping', xml: aggregateAccount(attribute('name="createdon" alias="m" groupby="true" dategrouping="decade"')),
        expected: invalid(attributeNode, 'dategrouping', '\'decade\' is not a valid date grouping name')
      },
    ],
    boundary: [
      { name: 'an empty date grouping is none', xml: account(attribute('name="createdon" dategrouping=""')), expected: valid },
    ],
  },
  {
    rule: 'boolean',
    valid: [
      {
        name: 'the four spellings of xs:boolean',
        xml: account(
          attribute('name="name" distinct="true" usertimezone="false"')
          + order('attribute="name" descending="1"')
          + contactLink('intersect="0" visible="false"')),
        expected: valid
      },
      { name: 'quick find flags of a filter', xml: account('<filter isquickfindfields="1" overridequickfindrecordlimitenabled="false" />'), expected: valid },
    ],
    error: [
      { name: 'descending="yes"', xml: account(order('attribute="name" descending="yes"')), expected: invalid('entity/order', 'descending', BOOLEAN_RULE) },
      { name: 'intersect on a link-entity', xml: account(contactLink('intersect="yes"')), expected: invalid(linkNode, 'intersect', BOOLEAN_RULE) },
      { name: 'a quick find flag of a filter', xml: account('<filter isquickfindfields="yes" />'), expected: invalid('entity/filter', 'isquickfindfields', BOOLEAN_RULE) },
      { name: 'usertimezone', xml: account(attribute('name="createdon" usertimezone="no"')), expected: invalid(attributeNode, 'usertimezone', BOOLEAN_RULE) },
      { name: 'groupby="yes"', xml: account(attribute('name="name" groupby="yes"')), expected: invalid(attributeNode, 'groupby', BOOLEAN_RULE) },
      { name: 'visible on a link-entity', xml: account(contactLink('visible="yes"')), expected: invalid(linkNode, 'visible', BOOLEAN_RULE) },
      {
        name: 'the flag that enables the quick find record limit', xml: account('<filter overridequickfindrecordlimitenabled="yes" />'),
        expected: invalid('entity/filter', 'overridequickfindrecordlimitenabled', BOOLEAN_RULE)
      },
      {
        name: 'the flag that disables the quick find record limit', xml: account('<filter overridequickfindrecordlimitdisabled="yes" />'),
        expected: invalid('entity/filter', 'overridequickfindrecordlimitdisabled', BOOLEAN_RULE)
      },
    ],
    boundary: [
      { name: 'upper case is not a boolean', xml: account(attribute('name="name" distinct="TRUE"')), expected: invalid(attributeNode, 'distinct', BOOLEAN_RULE) },
      { name: 'an empty flag is not set', xml: account(order('attribute="name" descending=""')), expected: valid },
    ],
  },
  {
    rule: 'positiveInteger5000',
    valid: [
      { name: 'the lower limit', xml: fetchOf('top="1"', '<entity name="account" />'), expected: valid },
      { name: 'the upper limit', xml: fetchOf('count="5000"', '<entity name="account" />'), expected: valid },
    ],
    error: [
      {
        name: 'above the limit', xml: fetchOf('top="5001"', '<entity name="account" />'),
        expected: invalid('fetch', 'top', 'Must be a whole number from 1 to 5000 (now "5001").')
      },
      {
        name: 'zero', xml: fetchOf('count="0"', '<entity name="account" />'),
        expected: invalid('fetch', 'count', 'Must be a whole number from 1 to 5000 (now "0").')
      },
    ],
    boundary: [
      { name: 'an empty top', xml: fetchOf('top=""', '<entity name="account" />'), expected: valid },
      { name: 'spaces around a number', xml: fetchOf('top=" 10 "', '<entity name="account" />'), expected: valid },
      {
        name: 'a fraction', xml: fetchOf('top="1.5"', '<entity name="account" />'),
        expected: invalid('fetch', 'top', 'Must be a whole number from 1 to 5000 (now "1.5").')
      },
    ],
  },
  {
    rule: 'positiveInteger',
    valid: [
      { name: 'the first page', xml: fetchOf('page="1"', '<entity name="account" />'), expected: valid },
    ],
    error: [
      {
        name: 'page zero', xml: fetchOf('page="0"', '<entity name="account" />'),
        expected: invalid('fetch', 'page', 'Must be a whole number of 1 or more (now "0").')
      },
    ],
    boundary: [
      { name: 'no upper limit', xml: fetchOf('page="100000"', '<entity name="account" />'), expected: valid },
    ],
  },
  {
    rule: 'linkType',
    valid: [
      { name: 'outer', xml: account(contactLink('link-type="outer"')), expected: valid },
      {
        name: 'every link type, directly under the entity',
        xml: account(['inner', 'outer', 'any', 'not any', 'all', 'not all', 'exists', 'in', 'matchfirstrowusingcrossapply']
          .map(type => contactLink(`link-type="${type}"`,
            // Dataverse rejects an "all" link without a condition of its own
            type === 'all' ? filter(condition('attribute="fullname" operator="not-null"')) : '')).join('')),
        expected: valid
      },
    ],
    error: [
      { name: 'an unknown type', xml: account(contactLink('link-type="left"')), expected: invalid(linkNode, 'link-type', 'Invalid link type.') },
    ],
    boundary: [
      { name: 'upper case', xml: account(contactLink('link-type="Inner"')), expected: invalid(linkNode, 'link-type', 'Invalid link type.') },
      { name: 'an empty type', xml: account(contactLink('link-type=""')), expected: valid },
      {
        name: 'an unknown type inside a filter is told once', xml: account(filter(link('name="contact" from="contactid" to="primarycontactid" link-type="left"'))),
        expected: invalid('entity/filter/link-entity', 'link-type', 'Invalid link type.')
      },
    ],
  },
  {
    rule: 'filterHint',
    valid: [
      { name: 'union with the type Or', xml: account('<filter type="or" hint="union" />'), expected: valid },
    ],
    error: [
      {
        name: 'union with the type And', xml: account('<filter type="and" hint="union" />'),
        expected: invalid('entity/filter', 'hint', UNION_NEEDS_OR)
      },
      {
        name: 'an unknown hint', xml: account('<filter type="or" hint="fastscan" />'),
        expected: invalid('entity/filter', 'hint', unknownHint('fastscan'))
      },
      {
        name: 'two unions, on both filters', xml: account('<filter type="or" hint="union" /><filter type="or" hint="union" />'),
        expected: {
          canExecute: false,
          errors: { 'entity/filter': [at('hint', ONE_UNION)], 'entity/filter[1]': [at('hint', ONE_UNION)] }
        }
      },
    ],
    boundary: [
      { name: 'union without a type', xml: account('<filter hint="union" />'), expected: invalid('entity/filter', 'hint', UNION_NEEDS_OR) },
      { name: 'upper case', xml: account('<filter type="or" hint="UNION" />'), expected: invalid('entity/filter', 'hint', unknownHint('UNION')) },
      { name: 'an empty hint is no hint', xml: account('<filter hint="" />'), expected: valid },
      {
        name: 'a turned-off union next to another one',
        xml: account('<filter type="or" hint="union" />' + off('<filter type="or" hint="union" />')), expected: valid
      },
    ],
  },
  {
    rule: 'filterType',
    valid: [
      { name: 'and, or', xml: account('<filter type="and"><filter type="or" /></filter>'), expected: valid },
    ],
    error: [
      { name: 'an unknown type', xml: account('<filter type="xor" />'), expected: invalid('entity/filter', 'type', FILTER_TYPE_RULE) },
    ],
    boundary: [
      { name: 'upper case', xml: account('<filter type="AND" />'), expected: invalid('entity/filter', 'type', FILTER_TYPE_RULE) },
      { name: 'an empty type', xml: account('<filter type="" />'), expected: valid },
    ],
  },
];

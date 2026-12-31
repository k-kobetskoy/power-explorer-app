/** Rules of conditions and orders: the parts of a condition, its values, and what a column allows. */
import { RuleCases } from '../case-types';
import { account, aggregateAccount, at, attribute, condition, contactLink, entityOf, filter, link, order, values, where } from './case-xml';

const NEEDS_VALUE = (operator: string) => `Operator '${operator}' needs a value.`;
const NEEDS_OPERATOR = 'Attribute \'operator\' is required.';
const ONLY_PRIMARY_KEY = (operator: string, column: string) =>
  `Operator '${operator}' works only on the primary key of a table with a hierarchy. '${column}' is not one.`;
const CANNOT_COMPARE = 'Only Equal, Not Equal, Greater Than, Greater Equal, Less Than and Less Equal can compare with a column. '
  + 'Change the operator, or clear the column to type a value.';
const CANNOT_REACH = (alias: string) =>
  `'${alias}' cannot be reached from inside this link-entity. Use the alias of a link-entity around it, or the name of the main entity.`;
const TURNED_OFF = (alias: string) => `The link-entity '${alias}' is turned off. Turn it on, or pick another column.`;
const ONLY_FILTERS = (alias: string) =>
  `The link-entity '${alias}' only filters the parent rows, so its columns cannot be compared. Pick another column.`;
const HAS_CROSS_APPLY_TYPE = (alias: string) =>
  `The link-entity '${alias}' has the type matchfirstrowusingcrossapply, so its columns cannot be compared from outside it. Pick another column.`;
const IN_CROSS_APPLY = (alias: string) =>
  `The link-entity '${alias}' is inside a matchfirstrowusingcrossapply link, so its columns cannot be compared from outside it. Pick another column.`;
const OWN_ALIAS = (alias: string) =>
  `The alias '${alias}' cannot be used inside its own link-entity here. Write the column without the alias.`;
const FROM_INSIDE = (alias: string) =>
  `The columns of the link-entity '${alias}' cannot be compared from inside it. Pick another column.`;
const SHARED = (alias: string) =>
  `More than one link-entity has the alias '${alias}'. Give one of them another alias to use it here.`;
const ALIAS_REPEATED = (alias: string) =>
  `More than one link-entity has the alias '${alias}', so Dataverse rejects this entityname. Give one of them another alias.`;
const ONLY_NUMBERS = (fn: string, column: string) => `${fn} works only on number columns, and '${column}' is not one.`;
const DATE_GROUPING_REQUIRED = 'Choose a date grouping. Group by on a date column needs one.';
const SORTED_TWICE = (alias: string) => `The alias '${alias}' is already used in another order of this entity.`;

const valid = { canExecute: true };
const invalid = (path: string, field: string, message: string) => ({ canExecute: false, errors: { [path]: [at(field, message)] } });

const node = 'entity/filter/condition';
const conditionError = (field: string, message: string) => invalid(node, field, message);
const is = (column: string, operator: string, value: string) => where(condition(`attribute="${column}" operator="${operator}" value="${value}"`));
const compare = (column: string, valueOf: string, operator = 'eq') => condition(`attribute="${column}" operator="${operator}" valueof="${valueOf}"`);

const grouped = attribute('name="name" alias="n" groupby="true"');
const GUID = '00000000-0000-0000-0000-000000000001';

/** A query of one or more conditions of the entity, all of them without errors. */
const conditions = (...attributes: string[]) => where(attributes.map(text => condition(text)).join(''));

/** One condition for each text of attributes, and the error that each of them gets. */
function eachRejected(field: string, rejected: [attributes: string, message: string][]) {
  return {
    xml: conditions(...rejected.map(([attributes]) => attributes)),
    expected: {
      canExecute: false,
      errors: Object.fromEntries(rejected.map(([, message], index) => [index ? `${node}[${index}]` : node, [at(field, message)]]))
    }
  };
}

/** One condition for each column, all with a value that none of them accepts. */
const notAccepted = (operator: string, value: string, problem: string, ...columns: string[]) =>
  eachRejected('value', columns.map(column => [`attribute="${column}" operator="${operator}" value="${value}"`, `'${value}' is ${problem}.`]));

const onContact = (body: string) => entityOf('contact', filter(body));
/** A link for inside contactLink(): the table of that one is contact, which has no primarycontactid. */
const innerLink = (attributes: string, body = '') => link(`name="contact" from="contactid" to="contactid" ${attributes}`, body);
const subquery = (type: string, alias: string, body: string) => contactLink(`alias="${alias}" link-type="${type}"`, body);
const compareOn = (entityName: string, valueOf: string) =>
  condition(`entityname="${entityName}" attribute="fullname" operator="eq" valueof="${valueOf}"`);

const CROSS_APPLY = 'matchfirstrowusingcrossapply';
const FILTER_TYPES = ['any', 'not any', 'all', 'not all'];

const comparing = (valueOf: string) => filter(compare('fullname', valueOf));

/** A link with the alias `c` for every way it can open a query of its own, and the path of a condition inside it. */
const OPENERS = [
  ...[...FILTER_TYPES, 'exists', 'in', CROSS_APPLY].map(type => ({
    what: `a link of type ${type}`,
    type,
    // Dataverse rejects a direct "all" link without a condition of its own
    around: (body: string) => account(contactLink(`alias="c" link-type="${type}"`,
      body + (type === 'all' ? filter(condition('attribute="fullname" operator="not-null"')) : ''))),
    path: 'entity/link-entity'
  })),
  ...FILTER_TYPES.map(type => ({
    what: `a link of type ${type} in a filter`,
    type,
    around: (body: string) => account(filter(link(`name="contact" from="contactid" to="primarycontactid" alias="c" link-type="${type}"`, body))),
    path: 'entity/filter/link-entity'
  }))
];

export const CONDITION_RULES: RuleCases[] = [
  {
    rule: 'conditionRequiredParts',
    valid: [
      { name: 'a column, an operator and a value', xml: is('name', 'eq', 'a'), expected: valid },
      { name: 'an operator without a value', xml: where(condition('attribute="name" operator="null"')), expected: valid },
      { name: 'several values', xml: where(condition('attribute="name" operator="in"', values('a', 'b'))), expected: valid },
      { name: 'two values', xml: where(condition('attribute="numberofemployees" operator="between"', values('1', '2'))), expected: valid },
      { name: 'a column to compare with', xml: where(compare('name', 'description')), expected: valid },
      {
        name: 'other operators without a value',
        xml: conditions('attribute="createdon" operator="today"', 'attribute="ownerid" operator="eq-userid"'), expected: valid
      },
      {
        name: 'other operators with several values',
        xml: where(condition('attribute="createdon" operator="in-fiscal-period-and-year"', values('1', '2026'))
          + condition('attribute="tags" operator="contain-values"', values('1'))),
        expected: valid
      },
    ],
    error: [
      {
        name: 'Contain Values without values', xml: where(condition('attribute="tags" operator="contain-values"')),
        expected: conditionError('values', 'Operator \'contain-values\' needs at least one value.')
      },
      {
        name: 'a fiscal period without its year', xml: where(condition('attribute="createdon" operator="in-fiscal-period-and-year"', values('1'))),
        expected: conditionError('values', 'Operator \'in-fiscal-period-and-year\' needs exactly two values.')
      },
      { name: 'no column', xml: where(condition('operator="eq" value="a"')), expected: conditionError('attribute', 'Attribute \'attribute\' is required.') },
      { name: 'no value', xml: where(condition('attribute="name" operator="eq"')), expected: conditionError('value', NEEDS_VALUE('eq')) },
      { name: 'In without values', xml: where(condition('attribute="name" operator="in"')), expected: conditionError('values', 'Operator \'in\' needs at least one value.') },
      {
        name: 'Between with one value', xml: where(condition('attribute="numberofemployees" operator="between"', values('1'))),
        expected: conditionError('values', 'Operator \'between\' needs exactly two values.')
      },
      {
        name: 'value elements under an operator with one value', xml: where(condition('attribute="name" operator="eq"', values('a'))),
        expected: conditionError('value', 'Operator \'eq\' takes one value in the \'value\' attribute, not <value> elements.')
      },
      {
        name: 'no column to compare with', xml: where(compare('name', '')),
        expected: conditionError('valueof', 'Operator \'eq\' needs a column to compare with.')
      },
    ],
    boundary: [
      {
        name: 'Between with three values', xml: where(condition('attribute="numberofemployees" operator="between"', values('1', '2', '3'))),
        expected: conditionError('values', 'Operator \'between\' needs exactly two values.')
      },
      {
        name: 'Between with an empty third value', xml: where(condition('attribute="numberofemployees" operator="between"', values('1', '2', ''))),
        expected: conditionError('values', 'Operator \'between\' needs exactly two values.')
      },
      { name: 'In with only an empty value', xml: where(condition('attribute="name" operator="in"', values(''))), expected: conditionError('values', 'Operator \'in\' needs at least one value.') },
      { name: 'a value of spaces is no value', xml: is('name', 'eq', '   '), expected: conditionError('value', NEEDS_VALUE('eq')) },
      { name: 'no operator and no value', xml: where(condition('attribute="name"')), expected: conditionError('operator', NEEDS_OPERATOR) },
      { name: 'no operator and a value', xml: where(condition('attribute="name" value="a"')), expected: conditionError('operator', NEEDS_OPERATOR) },
      { name: 'an empty operator and a value', xml: where(condition('attribute="name" operator="" value="a"')), expected: conditionError('operator', NEEDS_OPERATOR) },
      { name: 'no operator and a column to compare with', xml: where(condition('attribute="name" valueof="description"')), expected: conditionError('operator', NEEDS_OPERATOR) },
      { name: 'no operator and value elements', xml: where(condition('attribute="name"', values('a', 'b'))), expected: conditionError('operator', NEEDS_OPERATOR) },
      {
        name: 'an empty condition', xml: where('<condition />'),
        expected: { canExecute: false, errors: { [node]: [at('attribute', 'Attribute \'attribute\' is required.'), at('operator', NEEDS_OPERATOR)] } }
      },
    ],
  },
  {
    rule: 'conditionValueFormat',
    valid: [
      { name: 'a whole number', xml: is('numberofemployees', 'eq', '-5'), expected: valid },
      { name: 'a GUID', xml: is('accountid', 'eq', '{00000000-0000-0000-0000-000000000001}'), expected: valid },
      { name: 'a date', xml: is('createdon', 'on', '2026-01-31'), expected: valid },
      { name: 'a number and a Boolean', xml: where(condition('attribute="revenue" operator="gt" value=".5"') + condition('attribute="donotemail" operator="eq" value="TRUE"')), expected: valid },
      {
        name: 'a value of every other kind',
        xml: conditions(
          'attribute="exchangerate" operator="eq" value="-1.5"',
          'attribute="address1_latitude" operator="eq" value="1.5"',
          'attribute="industrycode" operator="eq" value="1"',
          'attribute="statecode" operator="eq" value="0"',
          'attribute="statuscode" operator="eq" value="1"',
          'attribute="tags" operator="eq" value="1"',
          `attribute="parentaccountid" operator="eq" value="${GUID}"`,
          `attribute="ownerid" operator="eq" value="${GUID}"`,
          'attribute="createdon" operator="eq" value="2026-01-31"',
          'attribute="createdon" operator="in-fiscal-period" value="1"',
          'attribute="createdon" operator="in-fiscal-year" value="2026"',
          'attribute="createdon" operator="last-x-fiscal-years" value="1"'),
        expected: valid
      },
    ],
    error: [
      { name: 'text in Money and Decimal columns', ...notAccepted('eq', 'abc', 'not a number', 'revenue', 'exchangerate') },
      { name: 'text in a Double column', ...notAccepted('eq', 'abc', 'not a number', 'address1_latitude') },
      { name: 'a word in a Boolean column', ...notAccepted('eq', 'yes', 'not a Boolean, use 1, 0, true or false', 'donotemail') },
      {
        name: 'text in every kind of choice column',
        ...notAccepted('eq', 'x', 'not the number of an option', 'industrycode', 'statecode', 'statuscode', 'tags')
      },
      { name: 'a broken id in a lookup and an owner column', ...notAccepted('eq', 'abc', 'not a valid GUID', 'parentaccountid', 'ownerid') },
      {
        name: 'a broken id in a customer column', xml: onContact(condition('attribute="parentcustomerid" operator="eq" value="abc"')),
        expected: conditionError('value', '\'abc\' is not a valid GUID.')
      },
      { name: 'text in a date column', ...notAccepted('eq', 'abc', 'not a valid date', 'createdon') },
      { name: 'text as a fiscal period', ...notAccepted('in-fiscal-period', 'x', 'not a whole number', 'createdon') },
      { name: 'text as a fiscal year', ...notAccepted('in-fiscal-year', 'abc', 'not a valid fiscal year', 'createdon') },
      { name: '101 fiscal years', ...notAccepted('last-x-fiscal-years', '101', 'not a whole number from 1 to 100', 'createdon') },
      { name: 'text in a whole number column', xml: is('numberofemployees', 'eq', 'abc'), expected: conditionError('value', '\'abc\' is not a whole number.') },
      { name: 'a broken GUID', xml: is('accountid', 'eq', '123'), expected: conditionError('value', '\'123\' is not a valid GUID.') },
      {
        name: 'one wrong value of several', xml: where(condition('attribute="numberofemployees" operator="in"', values('1', 'x'))),
        expected: conditionError('values', '\'x\' is not a whole number.')
      },
      {
        name: 'a count of days below 1', xml: is('createdon', 'last-x-days', '0'),
        expected: conditionError('value', '\'0\' is not a whole number of 1 or more.')
      },
    ],
    boundary: [
      { name: 'the largest whole number', xml: is('numberofemployees', 'eq', '2147483647'), expected: valid },
      { name: 'one above it', xml: is('numberofemployees', 'eq', '2147483648'), expected: conditionError('value', '\'2147483648\' is not a whole number.') },
      { name: 'a day that does not exist', xml: is('createdon', 'on', '2026-02-30'), expected: conditionError('value', '\'2026-02-30\' is not a valid date.') },
      { name: '100 fiscal years', xml: is('createdon', 'last-x-fiscal-years', '100'), expected: valid },
      { name: 'no fiscal periods', ...notAccepted('next-x-fiscal-periods', '0', 'not a whole number from 1 to 100', 'createdon') },
      {
        name: 'the first and the last fiscal year',
        xml: conditions('attribute="createdon" operator="in-fiscal-year" value="1753"', 'attribute="createdon" operator="in-fiscal-year" value="2100"'),
        expected: valid
      },
      {
        name: 'the fiscal years outside them',
        ...eachRejected('value', ['1752', '2101'].map(year => [
          `attribute="createdon" operator="in-fiscal-year" value="${year}"`, `'${year}' is not a valid fiscal year.`
        ]))
      },
      { name: 'an exponent in a Double column', xml: is('address1_latitude', 'eq', '1e3'), expected: valid },
      { name: 'an exponent in a Money column', ...notAccepted('eq', '1e3', 'not a number', 'revenue') },
      { name: 'an operator that the type does not offer', xml: is('numberofemployees', 'like', 'abc'), expected: valid },
      { name: 'an unknown column is told only by the name check', xml: is('nosuch', 'eq', 'abc'), expected: conditionError('attribute', '\'nosuch\' is not a valid attribute.') },
    ],
  },
  {
    rule: 'conditionHierarchyOperator',
    valid: [
      {
        name: 'the primary key of a table with a hierarchy', xml: is('accountid', 'under', '00000000-0000-0000-0000-000000000001'),
        expected: { canExecute: true, requests: ['columns:account', 'entities', 'hierarchyKeys:account'] }
      },
      {
        name: 'the other hierarchy operators on that key',
        xml: conditions(...['above', 'eq-or-above', 'eq-or-under', 'not-under'].map(
          operator => `attribute="accountid" operator="${operator}" value="${GUID}"`)),
        expected: valid
      },
    ],
    error: [
      {
        name: 'every hierarchy operator on a text column',
        ...eachRejected('operator', ['above', 'eq-or-above', 'under', 'eq-or-under', 'not-under'].map(
          operator => [`attribute="name" operator="${operator}" value="a"`, ONLY_PRIMARY_KEY(operator, 'name')]))
      },
      {
        name: 'an owner column',
        ...eachRejected('operator', [[`attribute="ownerid" operator="under" value="${GUID}"`, ONLY_PRIMARY_KEY('under', 'ownerid')]])
      },
      {
        name: 'a customer column', xml: onContact(condition(`attribute="parentcustomerid" operator="under" value="${GUID}"`)),
        expected: conditionError('operator', ONLY_PRIMARY_KEY('under', 'parentcustomerid'))
      },
      {
        name: 'the primary key of a table without a hierarchy',
        xml: entityOf('contact', filter(condition('attribute="contactid" operator="under" value="00000000-0000-0000-0000-000000000001"'))),
        expected: conditionError('operator', ONLY_PRIMARY_KEY('under', 'contactid'))
      },
      { name: 'a lookup', xml: is('parentaccountid', 'above', '00000000-0000-0000-0000-000000000001'), expected: conditionError('operator', ONLY_PRIMARY_KEY('above', 'parentaccountid')) },
    ],
    boundary: [
      { name: 'a text column', xml: is('name', 'under', 'a'), expected: conditionError('operator', ONLY_PRIMARY_KEY('under', 'name')) },
      { name: 'an unknown column is told only by the name check', xml: is('nosuch', 'under', 'a'), expected: conditionError('attribute', '\'nosuch\' is not a valid attribute.') },
    ],
  },
  {
    rule: 'conditionColumnComparison',
    valid: [
      { name: 'two number columns of one kind', xml: where(compare('numberofemployees', 'industrycode', 'gt')), expected: valid },
      { name: 'a column of a link by its alias', xml: account(contactLink('alias="c"') + filter(compare('name', 'c.fullname'))), expected: valid },
      { name: 'a column of the main entity by its name', xml: where(compare('name', 'account.description')), expected: valid },
      {
        name: 'every operator that compares',
        xml: where(['eq', 'ne', 'gt', 'ge', 'lt', 'le'].map(operator => compare('numberofemployees', 'industrycode', operator)).join('')),
        expected: valid
      },
      {
        name: 'columns of one group of types',
        xml: where(compare('revenue', 'exchangerate') + compare('industrycode', 'statecode') + compare('statuscode', 'numberofemployees')
          + compare('accountid', 'parentaccountid') + compare('ownerid', 'primarycontactid')),
        expected: valid
      },
      { name: 'a customer column and an owner column', xml: onContact(compare('parentcustomerid', 'ownerid')), expected: valid },
      ...['inner', 'outer'].map(type => ({
        name: `the alias of its own ${type} link, from inside it`,
        xml: account(contactLink(`alias="c" link-type="${type}"`, comparing('c.emailaddress1'))),
        expected: valid
      })),
      ...OPENERS.map(({ what, around }) => ({
        name: `no alias, from inside ${what}`,
        xml: around(comparing('emailaddress1')),
        expected: valid
      })),
      ...['outer', 'exists', 'in', CROSS_APPLY].map(type => ({
        name: `the alias of an inner link and the main entity, from a link of type ${type} inside it`,
        xml: account(contactLink('alias="a"', innerLink(`alias="b" link-type="${type}"`,
          filter(compare('fullname', 'a.fullname') + compare('fullname', 'account.name'))))),
        expected: valid
      })),
      ...['exists', 'in', CROSS_APPLY, 'any'].map(type => ({
        name: `the alias of an inner link that sits in a link of type ${type}, from a link inside it`,
        xml: account(contactLink(`alias="v" link-type="${type}"`, innerLink('alias="u"', innerLink('alias="w"', comparing('u.fullname'))))),
        expected: valid
      })),
      {
        name: 'the name of the main entity that is also the alias of the link around, which opens a query',
        xml: account(contactLink('alias="account" link-type="exists"', comparing('account.name'))),
        expected: valid
      },
    ],
    error: [
      {
        name: 'a whole number column and a Money column', xml: where(compare('numberofemployees', 'revenue')),
        expected: conditionError('valueof', '\'revenue\' is a Money column, \'numberofemployees\' is an Integer column. Compare columns of the same type.')
      },
      {
        name: 'the article before the type of either column', xml: where(compare('ownerid', 'numberofemployees')),
        expected: conditionError('valueof', '\'numberofemployees\' is an Integer column, \'ownerid\' is an Owner column. Compare columns of the same type.')
      },
      {
        name: '"a" before Uniqueidentifier', xml: where(compare('name', 'accountid')),
        expected: conditionError('valueof', '\'accountid\' is a Uniqueidentifier column, \'name\' is a String column. Compare columns of the same type.')
      },
      { name: 'an operator that cannot compare', xml: where(compare('name', 'description', 'like')), expected: conditionError('valueof', CANNOT_COMPARE) },
      { name: 'an unknown column', xml: where(compare('name', 'nosuch')), expected: conditionError('valueof', '\'nosuch\' is not a column of account.') },
      {
        name: 'columns of two kinds', xml: where(compare('name', 'revenue')),
        expected: conditionError('valueof', '\'revenue\' is a Money column, \'name\' is a String column. Compare columns of the same type.')
      },
      { name: 'an unknown alias', xml: where(compare('name', 'zz.fullname')), expected: conditionError('valueof', 'No link-entity with alias \'zz\'.') },
      {
        name: 'the table name of a link without an alias', xml: account(contactLink() + filter(compare('name', 'contact.fullname'))),
        expected: conditionError('valueof', 'No link-entity with alias \'contact\'. Give the link-entity an alias to compare with its columns.')
      },
      {
        name: 'a link beside the link of the condition',
        xml: account(contactLink('alias="a"', filter(compare('fullname', 'b.fullname'))) + contactLink('alias="b"')),
        expected: invalid('entity/link-entity/filter/condition', 'valueof', CANNOT_REACH('b'))
      },
      ...OPENERS.map(({ what, around, path }) => ({
        name: `its own alias, from inside ${what}`,
        xml: around(comparing('c.emailaddress1')),
        expected: invalid(`${path}/filter/condition`, 'valueof', OWN_ALIAS('c'))
      })),
      ...OPENERS.map(({ what, type, around, path }) => ({
        name: `the alias of ${what}, from a link inside it`,
        xml: around(innerLink('alias="u"', comparing('c.fullname'))),
        expected: invalid(`${path}/link-entity/filter/condition`, 'valueof', type === CROSS_APPLY ? FROM_INSIDE('c') : ONLY_FILTERS('c'))
      })),
    ],
    boundary: [
      { name: 'an unknown column of a link', xml: account(contactLink('alias="c"') + filter(compare('name', 'c.nosuch'))),
        expected: conditionError('valueof', '\'nosuch\' is not a column of contact (c).') },
      {
        name: 'a link that is turned off, named from outside the links',
        xml: account(`<!-- off: ${contactLink('alias="c"')} -->` + filter(compare('name', 'c.fullname'))),
        expected: conditionError('valueof', TURNED_OFF('c'))
      },
      {
        name: 'a link that is turned off, named from inside another link',
        xml: account(contactLink('alias="a"', filter(compare('fullname', 'b.fullname'))) + `<!-- off: ${contactLink('alias="b"')} -->`),
        expected: invalid('entity/link-entity/filter/condition', 'valueof', TURNED_OFF('b'))
      },
      {
        name: 'a link that only filters, named from outside the links',
        xml: account(filter(link('name="contact" from="contactid" to="primarycontactid" alias="c" link-type="any"') + compare('name', 'c.fullname'))),
        expected: conditionError('valueof', ONLY_FILTERS('c'))
      },
      {
        name: 'a link that only filters, named from inside another link',
        xml: account(contactLink('alias="a"', filter(compare('fullname', 'b.fullname'))) + contactLink('alias="b" link-type="any"')),
        expected: invalid('entity/link-entity/filter/condition', 'valueof', ONLY_FILTERS('b'))
      },
      ...['exists', 'in'].flatMap(type => [
        {
          name: `a link of type ${type}, named from outside the links`,
          xml: account(contactLink(`alias="c" link-type="${type}"`) + filter(compare('name', 'c.fullname'))),
          expected: conditionError('valueof', ONLY_FILTERS('c'))
        },
        {
          name: `a link inside a link of type ${type}, named from outside the links`,
          xml: account(contactLink(`alias="a" link-type="${type}"`, innerLink('alias="b"')) + filter(compare('name', 'b.fullname'))),
          expected: conditionError('valueof', ONLY_FILTERS('b'))
        },
        {
          name: `a link of type ${type} under another link, named from outside the links`,
          xml: account(contactLink('alias="a"', innerLink(`alias="b" link-type="${type}"`)) + filter(compare('name', 'b.fullname'))),
          expected: conditionError('valueof', ONLY_FILTERS('b'))
        },
        {
          name: `a link of type ${type}, named from inside another link`,
          xml: account(contactLink('alias="a"', filter(compare('fullname', 'b.fullname'))) + contactLink(`alias="b" link-type="${type}"`)),
          expected: invalid('entity/link-entity/filter/condition', 'valueof', ONLY_FILTERS('b'))
        }
      ]),
      {
        name: 'a cross apply link, named from outside the links',
        xml: account(contactLink('alias="c" link-type="matchfirstrowusingcrossapply"', attribute('name="fullname"'))
          + filter(compare('name', 'c.fullname'))),
        expected: conditionError('valueof', HAS_CROSS_APPLY_TYPE('c'))
      },
      {
        name: 'a link inside a cross apply link, named from outside the links',
        xml: account(contactLink('alias="a" link-type="matchfirstrowusingcrossapply"', innerLink('alias="b"'))
          + filter(compare('name', 'b.fullname'))),
        expected: conditionError('valueof', IN_CROSS_APPLY('b'))
      },
      {
        name: 'a link two levels inside a cross apply link, named from outside the links',
        xml: account(contactLink('alias="a" link-type="matchfirstrowusingcrossapply"',
          link('name="contact" from="contactid" to="contactid" alias="b"', innerLink('alias="d"')))
          + filter(compare('name', 'd.fullname'))),
        expected: conditionError('valueof', IN_CROSS_APPLY('d'))
      },
      {
        name: 'a cross apply link under another link, named from outside the links',
        xml: account(contactLink('alias="a"', innerLink('alias="b" link-type="matchfirstrowusingcrossapply"'))
          + filter(compare('name', 'b.fullname'))),
        expected: conditionError('valueof', HAS_CROSS_APPLY_TYPE('b'))
      },
      {
        name: 'a cross apply link, named from inside another link',
        xml: account(contactLink('alias="a"', filter(compare('fullname', 'b.fullname')))
          + contactLink('alias="b" link-type="matchfirstrowusingcrossapply"')),
        expected: invalid('entity/link-entity/filter/condition', 'valueof', CANNOT_REACH('b'))
      },
      {
        name: 'a link inside a cross apply link, named from inside another link',
        xml: account(contactLink('alias="a"', filter(compare('fullname', 'd.fullname')))
          + contactLink('alias="b" link-type="matchfirstrowusingcrossapply"', innerLink('alias="d"'))),
        expected: invalid('entity/link-entity/filter/condition', 'valueof', CANNOT_REACH('d'))
      },
      {
        name: 'a link that opens a query two levels out, named from inside',
        xml: account(contactLink('alias="v" link-type="exists"', innerLink('alias="u"', innerLink('alias="w"', comparing('v.fullname'))))),
        expected: invalid('entity/link-entity/link-entity/link-entity/filter/condition', 'valueof', ONLY_FILTERS('v'))
      },
      {
        name: 'a link that opens the query around, named from a link that opens its own',
        xml: account(contactLink('alias="v" link-type="matchfirstrowusingcrossapply"',
          innerLink('alias="u" link-type="exists"', comparing('v.fullname')))),
        expected: invalid('entity/link-entity/link-entity/filter/condition', 'valueof', FROM_INSIDE('v'))
      },
      {
        name: 'its own alias, which a link of another subquery has later',
        xml: account(contactLink('alias="c" link-type="exists"', comparing('c.emailaddress1'))
          + contactLink('alias="d" link-type="exists"', innerLink('alias="c"'))),
        expected: invalid('entity/link-entity/filter/condition', 'valueof', OWN_ALIAS('c'))
      },
      {
        name: 'its own alias, which a link of another subquery has first',
        xml: account(contactLink('alias="d" link-type="exists"', innerLink('alias="c"'))
          + contactLink('alias="c" link-type="exists"', comparing('c.emailaddress1'))),
        expected: invalid('entity/link-entity[1]/filter/condition', 'valueof', SHARED('c'))
      },
      {
        name: 'the table name of its own link without an alias, which opens a query',
        xml: account(contactLink('link-type="exists"', comparing('contact.fullname'))),
        expected: invalid('entity/link-entity/filter/condition', 'valueof', 'No link-entity with alias \'contact\'.')
      },
      ...['matchfirstrowusingcrossapply', 'exists', 'in'].flatMap(type => {
        const siblings = subquery(type, 'c', innerLink('alias="u"') + innerLink('alias="v"'));
        const under = subquery(type, 'c', innerLink('alias="u"', innerLink('alias="w"')));
        const twoLevels = subquery(type, 'c', innerLink('alias="v"') + innerLink('alias="e" link-type="exists"', innerLink('alias="u"')));
        const other = subquery('exists', 'd', innerLink('alias="v"'));
        const openerProblem = type === 'matchfirstrowusingcrossapply' ? HAS_CROSS_APPLY_TYPE('c') : ONLY_FILTERS('c');
        return [
          ...[
            ['u', 'v.fullname', 'a link beside it', siblings],
            ['u', 'u.fullname', 'itself', siblings],
            ['u', 'w.fullname', 'a link under it', under],
            ['w', 'u.fullname', 'the link above it', under],
            ['c', 'u.fullname', 'a link of the query it opens', siblings],
            ['u', 'v.fullname', 'a link of the subquery around its own', twoLevels],
            ['e', 'v.fullname', 'a link of the subquery around the one it opens', twoLevels],
            ['e', 'u.fullname', 'a link of the subquery it opens', twoLevels],
            ['u', 'v.fullname', 'an alias that another subquery uses later', siblings + other],
          ].map(([entityName, valueOf, what, links]) => ({
            name: `a ${type} subquery: entityname ${entityName} compares with ${what}`,
            xml: account(links + filter(compareOn(entityName, valueOf))),
            expected: valid
          })),
          ...[
            ['u', 'c.fullname', 'the link that opens the subquery', siblings, openerProblem],
            ['c', 'c.fullname', 'the opener itself', siblings, openerProblem],
            ['u', 'e.fullname', 'the link that opens an inner subquery', twoLevels, ONLY_FILTERS('e')],
            ['v', 'u.fullname', 'a link of an inner subquery', twoLevels, ONLY_FILTERS('u')],
            ['u', 'v.fullname', 'a link of another subquery', subquery(type, 'c', innerLink('alias="u"')) + other, ONLY_FILTERS('v')],
            ['u', 'v.fullname', 'an alias that another subquery uses first', other + siblings, SHARED('v')],
          ].map(([entityName, valueOf, what, links, problem]) => ({
            name: `a ${type} subquery: entityname ${entityName} cannot compare with ${what}`,
            xml: account(links + filter(compareOn(entityName, valueOf))),
            expected: conditionError('valueof', problem)
          })),
          // Such an alias also makes Dataverse reject the entityname itself (PER-418)
          ...[
            ['an alias of the main query and of the subquery', contactLink('alias="v"') + siblings],
            ['an alias of the subquery and of the main query', siblings + contactLink('alias="v"')]
          ].map(([what, links]) => ({
            name: `a ${type} subquery: entityname u cannot compare with ${what}`,
            xml: account(links + filter(compareOn('u', 'v.fullname'))),
            expected: {
              canExecute: false,
              errors: { [node]: [at('entityname', ALIAS_REPEATED('v')), at('valueof', SHARED('v'))] }
            }
          })),
          {
            name: `a ${type} subquery: entityname of a link of the main query does not open it`,
            xml: account(contactLink('alias="m"') + subquery(type, 'c', innerLink('alias="u"')) + filter(compareOn('m', 'u.fullname'))),
            expected: conditionError('valueof', type === 'matchfirstrowusingcrossapply' ? IN_CROSS_APPLY('u') : ONLY_FILTERS('u'))
          },
        ];
      }),
      {
        name: 'a valueof next to an operator without values is not read',
        xml: where(compare('name', 'revenue', 'null') + compare('name', 'nosuch', 'not-null') + compare('name', 'zz.fullname', 'null')),
        expected: valid
      },
    ],
  },
  {
    rule: 'orderRequiredAttribute',
    valid: [
      { name: 'a column in an ordinary query', xml: account(order('attribute="name"')), expected: valid },
      { name: 'an alias in an aggregate query', xml: aggregateAccount(grouped + order('alias="n"')), expected: valid },
      {
        name: 'an alias of a link, from an order of that link',
        xml: aggregateAccount(grouped + contactLink('', attribute('name="fullname" alias="f" groupby="true"') + order('alias="f"'))),
        expected: valid
      },
    ],
    error: [
      {
        name: 'an alias of a link, from an order of the entity',
        xml: aggregateAccount(grouped + order('alias="f"') + contactLink('', attribute('name="fullname" alias="f" groupby="true"'))),
        expected: invalid('entity/order', 'alias', 'No attribute with Group by or a function has the alias \'f\'.')
      },
      {
        name: 'no column', xml: account('<order />'),
        expected: { canExecute: false, errors: { 'entity/order': [at('attribute', 'Order needs an attribute.', { afterLeave: true })] } }
      },
      {
        name: 'an alias in an ordinary query', xml: account(order('alias="n"')),
        expected: invalid('entity/order', 'attribute', 'Sorting by the alias \'n\' works only in an aggregate query. Choose a column.')
      },
      {
        name: 'a column in an aggregate query', xml: aggregateAccount(grouped + order('attribute="name"')),
        expected: invalid('entity/order', 'alias', 'An aggregate query sorts by an alias. Choose one to replace the column \'name\'.')
      },
      {
        name: 'an unknown alias', xml: aggregateAccount(grouped + order('alias="zz"')),
        expected: invalid('entity/order', 'alias', 'No attribute with Group by or a function has the alias \'zz\'.')
      },
      {
        name: 'two orders by one alias', xml: aggregateAccount(grouped + order('alias="n"') + order('alias="n" descending="true"')),
        expected: {
          canExecute: false,
          errors: { 'entity/order': [at('alias', SORTED_TWICE('n'))], 'entity/order[1]': [at('alias', SORTED_TWICE('n'))] }
        }
      },
    ],
    boundary: [
      { name: 'the case of an alias does not count', xml: aggregateAccount(grouped + order('alias="N"')), expected: valid },
      {
        name: 'no alias in an aggregate query', xml: aggregateAccount(grouped + '<order />'),
        expected: { canExecute: false, errors: { 'entity/order': [at('alias', 'Choose an alias to sort by.', { afterLeave: true })] } }
      },
    ],
  },
  {
    rule: 'orderColumnType',
    valid: [
      { name: 'a sortable column', xml: account(order('attribute="industrycode"')), expected: valid },
    ],
    error: [
      {
        name: 'a multi-select choice column', xml: account(order('attribute="tags"')),
        expected: invalid('entity/order', 'attribute', 'Dataverse cannot sort by the multi-select choice column \'tags\'.')
      },
    ],
    boundary: [
      { name: 'an unknown column is told only by the name check', xml: account(order('attribute="nosuch"')), expected: invalid('entity/order', 'attribute', '\'nosuch\' is not a valid attribute.') },
    ],
  },
  {
    rule: 'conditionColumnType',
    valid: [
      { name: 'a condition on a multi-select choice column', xml: where(condition('attribute="tags" operator="not-null"')), expected: valid },
    ],
    error: [
      {
        name: 'the name column of a multi-select choice column', xml: where(condition('attribute="tagsname" operator="not-null"')),
        expected: invalid('entity/filter/condition', 'attribute', 'Dataverse cannot filter by \'tagsname\'. Use \'tags\' instead.')
      },
    ],
    boundary: [],
  },
  {
    rule: 'attributeAggregateColumnType',
    valid: [
      {
        name: 'functions that suit their columns',
        xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="sum"') + attribute('name="createdon" alias="f" aggregate="min"')
          + attribute('name="name" alias="c" aggregate="count"')),
        expected: valid
      },
      { name: 'Group by on a date with a date grouping', xml: aggregateAccount(attribute('name="createdon" alias="m" groupby="true" dategrouping="month"')), expected: valid },
      {
        name: 'functions on every kind of number column',
        xml: aggregateAccount(
          [['numberofemployees', 'sum'], ['exchangerate', 'avg'], ['address1_latitude', 'sum'], ['versionnumber', 'max'],
            ['revenue', 'min'], ['createdon', 'max'], ['industrycode', 'countcolumn']]
            .map(([name, fn], index) => attribute(`name="${name}" alias="a${index}" aggregate="${fn}"`)).join('')),
        expected: valid
      },
    ],
    error: [
      {
        name: 'Sum of a choice, a lookup and a Boolean column',
        xml: aggregateAccount(['industrycode', 'parentaccountid', 'donotemail']
          .map((name, index) => attribute(`name="${name}" alias="a${index}" aggregate="sum"`)).join('')),
        expected: {
          canExecute: false,
          errors: {
            'entity/attribute': [at('aggregate', ONLY_NUMBERS('Sum', 'industrycode'))],
            'entity/attribute[1]': [at('aggregate', ONLY_NUMBERS('Sum', 'parentaccountid'))],
            'entity/attribute[2]': [at('aggregate', ONLY_NUMBERS('Sum', 'donotemail'))],
          }
        }
      },
      {
        name: 'Minimum of a choice column', xml: aggregateAccount(attribute('name="industrycode" alias="m" aggregate="min"')),
        expected: invalid('entity/attribute', 'aggregate', 'Minimum works only on number and date columns, and \'industrycode\' is not one.')
      },
      {
        name: 'Sum of text', xml: aggregateAccount(attribute('name="name" alias="s" aggregate="sum"')),
        expected: invalid('entity/attribute', 'aggregate', ONLY_NUMBERS('Sum', 'name'))
      },
      {
        name: 'Group by on a date without a date grouping', xml: aggregateAccount(attribute('name="createdon" alias="m" groupby="true"')),
        expected: { canExecute: false, errors: { 'entity/attribute': [at('dategrouping', DATE_GROUPING_REQUIRED, { afterLeave: true })] } }
      },
      {
        name: 'Group by on a multi-select choice column', xml: aggregateAccount(attribute('name="tags" alias="t" groupby="true"')),
        expected: invalid('entity/attribute', 'groupby', 'Dataverse cannot group by the multi-select choice column \'tags\'.')
      },
    ],
    boundary: [
      { name: 'Average of a date', xml: aggregateAccount(attribute('name="createdon" alias="a" aggregate="avg"')), expected: invalid('entity/attribute', 'aggregate', ONLY_NUMBERS('Average', 'createdon')) },
      {
        name: 'Maximum of text', xml: aggregateAccount(attribute('name="name" alias="m" aggregate="max"')),
        expected: invalid('entity/attribute', 'aggregate', 'Maximum works only on number and date columns, and \'name\' is not one.')
      },
      {
        name: 'an unknown column is told only by the name check', xml: aggregateAccount(attribute('name="nosuch" alias="s" aggregate="sum"')),
        expected: invalid('entity/attribute', 'name', '\'nosuch\' is not a valid attribute.')
      },
    ],
  },
];

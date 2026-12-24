/** Rules about the shape of the query: what must be there and which nodes go together. */
import { QUERY, RuleCases } from '../case-types';
import {
  account, aggregateAccount, at, attribute, condition, contactLink, entityOf, fetchOf, filter, link, off, order
} from './case-xml';

const ENTITY_REQUIRED = 'Entity name is required.';
const NAME_REQUIRED = 'Attribute \'name\' is required.';
const ALIAS_MISSING = 'Alias attribute is required when using aggregation.';
const ALIAS_EMPTY = 'Alias is required when using aggregation.';
const NO_ROLE = 'Choose Group by or a function. Every attribute of an aggregate query needs one.';
const TWO_ROLES = 'Use either Group by or a function, not both.';
const TOP_WITH_PAGING = 'Top can\'t be used together with Page size, Page or Total record count. Clear Top or those fields.';
const NEEDS_TYPE_IN_FILTER = 'A link inside a filter needs a type: any, not any, all or not all.';
const COLUMN_TAKEN = (name: string) => `The column name '${name}' is used by another attribute; column names must be unique in the query`;

const valid = { canExecute: true };
const invalid = (path: string, field: string, message: string) => ({ canExecute: false, errors: { [path]: [at(field, message)] } });
const noEntity = { canExecute: false, errors: { [QUERY]: [{ message: 'Entity node is required' }] } };
const notAllowed = (path: string, node: string, table = 'contact') => ({
  canExecute: false,
  errors: { [path]: [{ message: `${node} is not allowed here: the link to '${table}' only filters the parent rows.`, remedy: 'Delete this node.' }] }
});

const anyLink = (body = '') => link('name="contact" from="contactid" to="primarycontactid" link-type="any"', body);
const OTHER_FILTER_TYPES = ['not any', 'all', 'not all'];
const NOT_UNDER_LINK = (type: string) =>
  `Link type '${type}' does not work under another link-entity. Pick another type, or add the link under a Filter.`;
const numbered = (path: string, index: number) => index ? `${path}[${index}]` : path;

export const STRUCTURE_RULES: RuleCases[] = [
  {
    rule: 'requiredNodes',
    valid: [
      { name: 'a fetch with an entity', xml: account(), expected: { ...valid, requests: ['entities'] } },
    ],
    error: [
      { name: 'a fetch without an entity', xml: '<fetch />', expected: noEntity },
    ],
    boundary: [
      // An entity cannot be turned off, so the comment stays a comment
      { name: 'the entity only in a comment', xml: `<fetch>${off('<entity name="account" />')}</fetch>`, expected: noEntity },
    ],
  },
  {
    rule: 'entityRequiredName',
    valid: [
      { name: 'named entity and link-entity', xml: account(contactLink()), expected: valid },
    ],
    error: [
      { name: 'an entity without a name', xml: '<fetch><entity /></fetch>', expected: invalid('entity', 'name', ENTITY_REQUIRED) },
      { name: 'a link-entity without a name', xml: account('<link-entity />'), expected: invalid('entity/link-entity', 'name', ENTITY_REQUIRED) },
    ],
    boundary: [
      {
        name: 'an empty name is told by the name check, in other words', xml: '<fetch><entity name="" /></fetch>',
        expected: invalid('entity', 'name', 'Entity name is required')
      },
    ],
  },
  {
    rule: 'attributeRequiredName',
    valid: [
      { name: 'an attribute with a name', xml: account(attribute('name="name"')), expected: valid },
    ],
    error: [
      { name: 'an attribute without a name', xml: account('<attribute />'), expected: invalid('entity/attribute', 'name', NAME_REQUIRED) },
    ],
    boundary: [
      { name: 'only an alias', xml: account(attribute('alias="a"')), expected: invalid('entity/attribute', 'name', NAME_REQUIRED) },
      { name: 'an empty name is told by the name check', xml: account(attribute('name=""')), expected: invalid('entity/attribute', 'name', 'Please enter an attribute name') },
    ],
  },
  {
    rule: 'attributeAggregateRequiredAlias',
    valid: [
      { name: 'an alias in an aggregate query', xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="sum"')), expected: valid },
      { name: 'no alias in an ordinary query', xml: account(attribute('name="revenue"')), expected: valid },
    ],
    error: [
      {
        name: 'no alias in an aggregate query', xml: aggregateAccount(attribute('name="revenue" aggregate="sum"')),
        expected: { canExecute: false, errors: { 'entity/attribute': [at('alias', ALIAS_MISSING, { afterLeave: true })] } }
      },
    ],
    boundary: [
      {
        name: 'an empty alias', xml: aggregateAccount(attribute('name="revenue" aggregate="sum" alias=""')),
        expected: { canExecute: false, errors: { 'entity/attribute': [at('alias', ALIAS_EMPTY, { afterLeave: true })] } }
      },
    ],
  },
  {
    rule: 'attributeAggregateRole',
    valid: [
      {
        name: 'Group by or a function on each attribute',
        xml: aggregateAccount(attribute('name="name" alias="n" groupby="true"') + attribute('name="revenue" alias="s" aggregate="sum"')),
        expected: valid
      },
      { name: 'neither in an ordinary query', xml: account(attribute('name="name"')), expected: valid },
    ],
    error: [
      {
        name: 'neither Group by nor a function', xml: aggregateAccount(attribute('name="revenue" alias="s"')),
        expected: { canExecute: false, errors: { 'entity/attribute': [at('aggregate', NO_ROLE, { afterLeave: true })] } }
      },
      {
        name: 'both', xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="sum" groupby="true"')),
        expected: invalid('entity/attribute', 'aggregate', TWO_ROLES)
      },
    ],
    boundary: [
      { name: 'a function with groupby="false"', xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="sum" groupby="false"')), expected: valid },
      { name: 'a function with groupby="0"', xml: aggregateAccount(attribute('name="revenue" alias="s" aggregate="sum" groupby="0"')), expected: valid },
      { name: 'Group by with aggregate="false"', xml: aggregateAccount(attribute('name="name" alias="n" groupby="true" aggregate="false"')), expected: valid },
      {
        name: 'groupby="false" alone is no role', xml: aggregateAccount(attribute('name="name" alias="n" groupby="false"')),
        expected: { canExecute: false, errors: { 'entity/attribute': [at('aggregate', NO_ROLE, { afterLeave: true })] } }
      },
    ],
  },
  {
    rule: 'fetchTopPaging',
    valid: [
      { name: 'top alone', xml: fetchOf('top="5"', '<entity name="account" />'), expected: valid },
      { name: 'paging without top', xml: fetchOf('count="10" page="2" returntotalrecordcount="true"', '<entity name="account" />'), expected: valid },
    ],
    error: [
      { name: 'top with count', xml: fetchOf('top="5" count="10"', '<entity name="account" />'), expected: invalid('fetch', 'top', TOP_WITH_PAGING) },
      { name: 'top with page', xml: fetchOf('top="5" page="1"', '<entity name="account" />'), expected: invalid('fetch', 'top', TOP_WITH_PAGING) },
      {
        name: 'top with a total record count', xml: fetchOf('top="5" returntotalrecordcount="true"', '<entity name="account" />'),
        expected: invalid('fetch', 'top', TOP_WITH_PAGING)
      },
    ],
    boundary: [
      {
        name: 'a total record count written as 1', xml: fetchOf('top="5" returntotalrecordcount="1"', '<entity name="account" />'),
        expected: invalid('fetch', 'top', TOP_WITH_PAGING)
      },
      { name: 'the total record count off', xml: fetchOf('top="5" returntotalrecordcount="false"', '<entity name="account" />'), expected: valid },
      { name: 'empty paging fields', xml: fetchOf('top="5" count="" page=""', '<entity name="account" />'), expected: valid },
    ],
  },
  {
    rule: 'linkPlacement',
    valid: [
      { name: 'any inside a filter', xml: account(filter(anyLink())), expected: valid },
      { name: 'inner under an entity', xml: account(contactLink('link-type="inner"')), expected: valid },
      { name: 'any directly under an entity', xml: account(anyLink()), expected: valid },
      {
        name: 'the other filtering types inside a filter',
        xml: account(filter(OTHER_FILTER_TYPES.map(type => contactLink(`link-type="${type}"`)).join(''))),
        expected: valid
      },
    ],
    error: [
      {
        name: 'the other filtering types under a link-entity',
        xml: account(contactLink('', OTHER_FILTER_TYPES
          .map(type => link(`name="account" from="accountid" to="parentcustomerid" link-type="${type}"`)).join(''))),
        expected: {
          canExecute: false,
          errors: Object.fromEntries(OTHER_FILTER_TYPES.map((type, index) =>
            [numbered('entity/link-entity/link-entity', index), [at('link-type', NOT_UNDER_LINK(type))]]))
        }
      },
      {
        name: 'no type inside a filter', xml: account(filter(contactLink())),
        expected: invalid('entity/filter/link-entity', 'link-type', NEEDS_TYPE_IN_FILTER)
      },
      {
        name: 'inner inside a filter', xml: account(filter(contactLink('link-type="inner"'))),
        expected: invalid('entity/filter/link-entity', 'link-type', 'Link type \'inner\' does not work inside a filter. Use any, not any, all or not all.')
      },
      {
        name: 'any under a link-entity', xml: account(contactLink('', link('name="account" from="accountid" to="parentcustomerid" link-type="any"'))),
        expected: invalid('entity/link-entity/link-entity', 'link-type',
          'Link type \'any\' does not work under another link-entity. Pick another type, or add the link under a Filter.')
      },
    ],
    boundary: [
      {
        name: 'an empty type inside a filter', xml: account(filter(contactLink('link-type=""'))),
        expected: invalid('entity/filter/link-entity', 'link-type', NEEDS_TYPE_IN_FILTER)
      },
    ],
  },
  {
    rule: 'filteringLinkColumns',
    valid: [
      { name: 'columns of an inner link', xml: account(contactLink('', attribute('name="fullname"') + order('attribute="fullname"'))), expected: valid },
      { name: 'a condition in a filtering link', xml: account(filter(anyLink(filter(condition('attribute="fullname" operator="not-null"'))))), expected: valid },
    ],
    error: [
      {
        name: 'an attribute in a link inside a filter', xml: account(filter(anyLink(attribute('name="fullname"')))),
        expected: notAllowed('entity/filter/link-entity/attribute', 'Attribute')
      },
      {
        name: 'All Attributes in a link of a filtering type', xml: account(anyLink('<all-attributes />')),
        expected: notAllowed('entity/link-entity/all-attributes', 'All Attributes')
      },
      {
        name: 'an order in a filtering link', xml: account(anyLink(order('attribute="fullname"'))),
        expected: notAllowed('entity/link-entity/order', 'Order')
      },
      {
        name: 'an attribute in a link of each other filtering type',
        xml: account(OTHER_FILTER_TYPES.map(type => contactLink(`link-type="${type}"`, attribute('name="fullname"'))).join('')),
        expected: {
          canExecute: false,
          errors: Object.fromEntries(OTHER_FILTER_TYPES.flatMap((_, index) =>
            Object.entries(notAllowed(`${numbered('entity/link-entity', index)}/attribute`, 'Attribute').errors)))
        }
      },
    ],
    boundary: [
      {
        name: 'a link nested in a filtering link filters too',
        xml: account(anyLink(link('name="account" from="accountid" to="parentcustomerid"', attribute('name="name"')))),
        expected: notAllowed('entity/link-entity/link-entity/attribute', 'Attribute', 'account')
      },
      // Dataverse rejects these columns as well; the app only warns (see query-warnings.ts)
      { name: 'columns of an "in" link are only a warning', xml: account(contactLink('link-type="in"', attribute('name="fullname"'))), expected: valid },
    ],
  },
  {
    rule: 'aliasCollision',
    valid: [
      { name: 'different link aliases', xml: account(contactLink('alias="a"') + contactLink('alias="b"')), expected: valid },
      { name: 'the same column twice without an alias is only a warning', xml: account(attribute('name="name"') + attribute('name="name"')), expected: valid },
      {
        name: 'one column name in the entity and in a link',
        xml: account(attribute('name="createdon"') + contactLink('', attribute('name="createdon"'))), expected: valid
      },
      {
        name: 'the primary key from a cross apply link of a distinct query',
        xml: fetchOf('distinct="true"', `<entity name="account">${link(
          'name="account" from="accountid" to="parentaccountid" link-type="matchfirstrowusingcrossapply"', attribute('name="accountid"'))}</entity>`),
        expected: valid
      },
      {
        name: 'an alias of a count on a column of a cross apply link',
        xml: aggregateAccount(contactLink('link-type="matchfirstrowusingcrossapply"', attribute('name="fullname" alias="n" aggregate="count"'))),
        expected: valid
      },
    ],
    error: [
      {
        name: 'one alias in the entity and in a link',
        xml: account(attribute('name="name" alias="x"') + contactLink('', attribute('name="fullname" alias="x"'))),
        expected: {
          canExecute: false,
          errors: { 'entity/attribute': [at('alias', COLUMN_TAKEN('x'))], 'entity/link-entity/attribute': [at('alias', COLUMN_TAKEN('x'))] }
        }
      },
      {
        name: 'one column name from two cross apply links',
        xml: account(contactLink('link-type="matchfirstrowusingcrossapply"', attribute('name="fullname"'))
          + contactLink('link-type="matchfirstrowusingcrossapply"', attribute('name="fullname"'))),
        expected: {
          canExecute: false,
          errors: {
            'entity/link-entity/attribute': [at('name', COLUMN_TAKEN('fullname'))],
            'entity/link-entity[1]/attribute': [at('name', COLUMN_TAKEN('fullname'))],
          }
        }
      },
      {
        name: 'two link-entities with one alias', xml: account(contactLink('alias="c"') + contactLink('alias="C"')),
        expected: {
          canExecute: false,
          errors: {
            'entity/link-entity': [at('alias', 'The alias \'c\' is already used by another entity or link-entity')],
            'entity/link-entity[1]': [at('alias', 'The alias \'C\' is already used by another entity or link-entity')],
          }
        }
      },
      {
        name: 'two attributes with one alias', xml: account(attribute('name="name" alias="x"') + attribute('name="revenue" alias="x"')),
        expected: {
          canExecute: false,
          errors: { 'entity/attribute': [at('alias', COLUMN_TAKEN('x'))], 'entity/attribute[1]': [at('alias', COLUMN_TAKEN('x'))] }
        }
      },
    ],
    boundary: [
      {
        name: 'an alias that is the name of another column', xml: account(attribute('name="name"') + attribute('name="description" alias="Name"')),
        expected: {
          canExecute: false,
          errors: { 'entity/attribute': [at('name', COLUMN_TAKEN('name'))], 'entity/attribute[1]': [at('alias', COLUMN_TAKEN('Name'))] }
        }
      },
      { name: 'the alias of the entity may be the alias of a link', xml: `<fetch><entity name="account" alias="c">${contactLink('alias="c"')}</entity></fetch>`, expected: valid },
      {
        name: 'an alias on a column of a cross apply link',
        xml: account(contactLink('link-type="matchfirstrowusingcrossapply"', attribute('name="fullname" alias="f"'))),
        expected: invalid('entity/link-entity/attribute', 'alias',
          'A link-entity of type \'matchfirstrowusingcrossapply\' does not accept an alias on its columns: Dataverse rejects the query')
      },
      {
        name: 'the primary key of the main entity from a cross apply link',
        xml: account(link('name="account" from="accountid" to="parentaccountid" link-type="matchfirstrowusingcrossapply"', attribute('name="accountid"'))),
        expected: invalid('entity/link-entity/attribute', 'name',
          'The column name \'accountid\' is the primary key of the main entity, which Dataverse returns on its own; column names must be unique in the query')
      },
      {
        name: 'without the entity list the primary key is not known', environment: 'none',
        xml: account(link('name="account" from="accountid" to="parentaccountid" link-type="matchfirstrowusingcrossapply"', attribute('name="accountid"'))),
        expected: valid
      },
      { name: 'a link alias equal to a column alias', xml: account(attribute('name="name" alias="c"') + contactLink('alias="c"')), expected: valid },
      { name: 'an entity without a name', xml: entityOf('', attribute('name="name" alias="x"') + attribute('name="revenue" alias="x"')),
        expected: {
          canExecute: false,
          errors: {
            'entity': [at('name', 'Entity name is required')],
            'entity/attribute': [at('alias', COLUMN_TAKEN('x')), at('name', 'Parent entity is not valid', { consequence: true })],
            'entity/attribute[1]': [at('alias', COLUMN_TAKEN('x')), at('name', 'Parent entity is not valid', { consequence: true })],
          }
        }
      },
    ],
  },
];

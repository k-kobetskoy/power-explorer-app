/** Rules about names of tables: what the query refers to exists in the environment. */
import { RuleCases } from '../case-types';
import { account, at, attribute, condition, contactLink, entityOf, filter, link, off, order, where } from './case-xml';

const NOT_FOUND = (name: string) => `Entity '${name}' not found.`;
const NO_SUCH_ATTRIBUTE = (name: string) => `'${name}' is not a valid attribute.`;
const NOT_A_COLUMN = (column: string, table: string) => `'${column}' is not a column of ${table}.`;
const NO_SUCH_LINK = (name: string) => `No link-entity with alias or name '${name}'.`;

const PARENT_NOT_VALID = 'Parent entity is not valid';
const LINK_NOT_VALID = 'Link entity name is not valid';
const COLUMN_ENTITY_NOT_VALID = 'The entity of this column is not valid';
const PARENT_NOT_SET = 'Please setup a parent entity';

const valid = { canExecute: true };
const invalid = (path: string, field: string, message: string) => ({ canExecute: false, errors: { [path]: [at(field, message)] } });
const consequence = { consequence: true } as const;

const conditionNode = 'entity/filter/condition';
const equals = (column: string, rest = '') => condition(`attribute="${column}" operator="eq" value="x" ${rest}`);

export const NAME_RULES: RuleCases[] = [
  {
    rule: 'entityName',
    valid: [
      { name: 'tables of the environment', xml: account(contactLink()), expected: valid },
    ],
    error: [
      { name: 'an unknown entity', xml: entityOf('nosuchtable'), expected: invalid('entity', 'name', NOT_FOUND('nosuchtable')) },
      { name: 'an unknown link-entity', xml: account(link('name="nosuchtable"')), expected: invalid('entity/link-entity', 'name', NOT_FOUND('nosuchtable')) },
    ],
    boundary: [
      { name: 'the case of the name counts', xml: entityOf('Account'), expected: invalid('entity', 'name', NOT_FOUND('Account')) },
      {
        name: 'the columns under an unknown entity only follow it',
        xml: entityOf('nosuchtable', attribute('name="name"') + order('attribute="name"') + filter(equals('name'))),
        expected: {
          canExecute: false,
          errors: {
            'entity': [at('name', NOT_FOUND('nosuchtable'))],
            'entity/order': [at('attribute', COLUMN_ENTITY_NOT_VALID, consequence)],
            'entity/attribute': [at('name', PARENT_NOT_VALID, consequence)],
            [conditionNode]: [at('attribute', COLUMN_ENTITY_NOT_VALID, consequence)],
          },
          requests: ['entities']
        }
      },
    ],
  },
  {
    rule: 'attributeName',
    valid: [
      { name: 'columns of the entity and of the link', xml: account(attribute('name="name"') + contactLink('', attribute('name="fullname"'))), expected: valid },
      { name: 'the primary key, which is not valid for forms', xml: account(attribute('name="accountid"')), expected: valid },
      { name: 'a multi-select choice column', xml: account(attribute('name="tags"')), expected: valid },
      { name: 'columns that the lists do not offer', xml: account(attribute('name="tagsname"') + attribute('name="entityimage"')), expected: valid },
    ],
    error: [
      { name: 'an unknown column', xml: account(attribute('name="nosuch"')), expected: invalid('entity/attribute', 'name', NO_SUCH_ATTRIBUTE('nosuch')) },
      {
        name: 'a column of another table than the link', xml: account(contactLink('', attribute('name="name"'))),
        expected: invalid('entity/link-entity/attribute', 'name', NO_SUCH_ATTRIBUTE('name'))
      },
    ],
    boundary: [
      { name: 'the case of the name counts', xml: account(attribute('name="Name"')), expected: invalid('entity/attribute', 'name', NO_SUCH_ATTRIBUTE('Name')) },
      {
        name: 'an entity without a name attribute', xml: `<fetch><entity>${attribute('name="name"')}</entity></fetch>`,
        expected: {
          canExecute: false,
          errors: { 'entity': [at('name', 'Entity name is required.')], 'entity/attribute': [at('name', PARENT_NOT_SET, consequence)] }
        }
      },
    ],
  },
  {
    rule: 'nodeColumnName',
    valid: [
      { name: 'the columns of a condition and an order', xml: account(order('attribute="name"') + filter(equals('name'))), expected: valid },
      {
        name: 'the column of the link that entityname names',
        xml: account(contactLink('alias="c"') + filter(equals('fullname', 'entityname="c"'))), expected: valid
      },
      {
        name: 'the column of a condition inside a link',
        xml: account(contactLink('', filter(equals('fullname')))), expected: valid
      },
    ],
    error: [
      { name: 'an unknown column of a condition', xml: where(equals('nosuch')), expected: invalid(conditionNode, 'attribute', NO_SUCH_ATTRIBUTE('nosuch')) },
      { name: 'an unknown column of an order', xml: account(order('attribute="nosuch"')), expected: invalid('entity/order', 'attribute', NO_SUCH_ATTRIBUTE('nosuch')) },
      {
        name: 'a column of the main entity under the entityname of a link',
        xml: account(contactLink('alias="c"') + filter(equals('name', 'entityname="c"'))),
        expected: invalid(conditionNode, 'attribute', NO_SUCH_ATTRIBUTE('name'))
      },
    ],
    boundary: [
      {
        name: 'the column of an unknown entityname is not judged', xml: where(equals('nosuch', 'entityname="zz"')),
        expected: invalid(conditionNode, 'entityname', NO_SUCH_LINK('zz'))
      },
      { name: 'an empty column of an order is told by the order rule', xml: account(order('attribute=""')),
        expected: { canExecute: false, errors: { 'entity/order': [at('attribute', 'Order needs an attribute.', { afterLeave: true })] } } },
      {
        name: 'the columns of a condition and an order under an entity without a name attribute',
        xml: `<fetch><entity>${order('attribute="name"')}${filter(equals('name'))}</entity></fetch>`,
        expected: {
          canExecute: false,
          errors: {
            'entity': [at('name', 'Entity name is required.')],
            'entity/order': [at('attribute', PARENT_NOT_SET, consequence)],
            [conditionNode]: [at('attribute', PARENT_NOT_SET, consequence)],
          }
        }
      },
    ],
  },
  {
    rule: 'nodeEntityName',
    valid: [
      { name: 'the alias of a link', xml: account(contactLink('alias="c"') + filter(equals('fullname', 'entityname="c"'))), expected: valid },
      { name: 'the name of a link without an alias', xml: account(contactLink() + filter(equals('fullname', 'entityname="contact"'))), expected: valid },
      { name: 'the name of the main entity', xml: where(equals('name', 'entityname="account"')), expected: valid },
      { name: 'an empty entityname', xml: where(equals('name', 'entityname=""')), expected: valid },
      {
        name: 'an order by the name of the main entity and of a link',
        xml: account(link('name="account" from="accountid" to="parentaccountid"') + order('entityname="account" attribute="name"')),
        expected: valid
      },
      {
        name: 'an order by the name of the main entity and of two links',
        xml: account(link('name="account" from="accountid" to="parentaccountid"') + link('name="account" from="accountid" to="parentaccountid" alias="m"')
          + order('entityname="account" attribute="name"')),
        expected: valid
      },
      {
        name: 'an alias wins over the name of an earlier link without one',
        xml: account(contactLink() + link('name="account" from="accountid" to="parentaccountid" alias="contact"')
          + order('entityname="contact" attribute="name"') + filter(equals('name', 'entityname="contact"'))),
        expected: valid
      },
      {
        name: 'the name of a link that has an alias',
        xml: account(contactLink('alias="c"') + filter(equals('fullname', 'entityname="contact"'))), expected: valid
      },
    ],
    error: [
      { name: 'a name that no link has', xml: where(equals('name', 'entityname="zz"')), expected: invalid(conditionNode, 'entityname', NO_SUCH_LINK('zz')) },
      {
        name: 'a condition inside a link', xml: account(contactLink('alias="c"', filter(equals('fullname', 'entityname="c"')))),
        expected: invalid('entity/link-entity/filter/condition', 'entityname', 'A condition inside a link-entity cannot use entityname. Clear Entity.')
      },
      {
        name: 'an order inside a link', xml: account(contactLink('alias="c"', order('entityname="c" attribute="fullname"'))),
        expected: invalid('entity/link-entity/order', 'entityname', 'An order inside a link-entity cannot use entityname. Clear Entity.')
      },
      {
        name: 'two links of one name', xml: account(contactLink() + contactLink() + filter(equals('fullname', 'entityname="contact"'))),
        expected: invalid(conditionNode, 'entityname', 'More than one link-entity is named \'contact\'. Use the alias of one of them.')
      },
      {
        name: 'the main entity and a link of one name',
        xml: account(link('name="account" from="accountid" to="parentaccountid"') + filter(equals('name', 'entityname="account"'))),
        expected: invalid(conditionNode, 'entityname',
          '\'account\' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or use the alias of the link-entity.')
      },
    ],
    boundary: [
      {
        name: 'a link that only filters cannot be named',
        xml: account(contactLink('alias="c" link-type="any"') + filter(equals('fullname', 'entityname="c"'))),
        expected: invalid(conditionNode, 'entityname', NO_SUCH_LINK('c'))
      },
      {
        name: 'an order cannot name an "in" link, a condition can',
        xml: account(contactLink('alias="c" link-type="in"') + order('entityname="c" attribute="fullname"') + filter(equals('fullname', 'entityname="c"'))),
        expected: invalid('entity/order', 'entityname', NO_SUCH_LINK('c'))
      },
      {
        name: 'an order cannot name an "exists" or a cross apply link',
        xml: account(contactLink('alias="e" link-type="exists"') + contactLink('alias="m" link-type="matchfirstrowusingcrossapply"')
          + order('entityname="e" attribute="fullname"') + order('entityname="m" attribute="fullname"')),
        expected: {
          canExecute: false,
          errors: { 'entity/order': [at('entityname', NO_SUCH_LINK('e'))], 'entity/order[1]': [at('entityname', NO_SUCH_LINK('m'))] }
        }
      },
      {
        name: 'a direct "any" link takes the name of another link, for a condition and an order',
        xml: account(contactLink() + contactLink('link-type="any"') + order('entityname="contact" attribute="fullname"')
          + filter(equals('fullname', 'entityname="contact"'))),
        expected: {
          canExecute: false,
          errors: {
            'entity/order': [at('entityname', 'More than one link-entity is named \'contact\'. Use the alias of one of them.')],
            [conditionNode]: [at('entityname', 'More than one link-entity is named \'contact\'. Use the alias of one of them.')]
          }
        }
      },
      {
        name: 'a link in a filter takes no name',
        xml: account(contactLink() + filter(equals('fullname', 'entityname="contact"') + contactLink('link-type="any"'))),
        expected: valid
      },
      {
        name: 'a direct "any" link to the main table makes its name ambiguous for a condition, not for an order',
        xml: account(link('name="account" from="accountid" to="parentaccountid" link-type="not all"')
          + order('entityname="account" attribute="name"') + filter(equals('name', 'entityname="account"'))),
        expected: invalid(conditionNode, 'entityname',
          '\'account\' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or use the alias of the link-entity.')
      },
      {
        name: 'the alias of a direct "any" link wins for an order by the name of the main entity, not for a condition',
        xml: account(contactLink('alias="account" link-type="any"') + order('entityname="account" attribute="name"')
          + filter(equals('name', 'entityname="account"'))),
        expected: invalid('entity/order', 'entityname', NO_SUCH_LINK('account'))
      },
      {
        name: 'the case of an alias counts', xml: account(contactLink('alias="c"') + filter(equals('fullname', 'entityname="C"'))),
        expected: invalid(conditionNode, 'entityname', NO_SUCH_LINK('C'))
      },
      {
        name: 'a link that is turned off', xml: account(off(contactLink('alias="c"')) + filter(equals('fullname', 'entityname="c"'))),
        expected: invalid(conditionNode, 'entityname', 'The link-entity \'c\' is turned off. Turn it on, or clear Entity.')
      },
    ],
  },
  {
    rule: 'linkFromAttribute',
    valid: [
      { name: 'a column of the linked table', xml: account(link('name="contact" from="parentcustomerid" to="accountid"')), expected: valid },
      { name: 'the primary key of the linked table', xml: account(contactLink()), expected: valid },
    ],
    error: [
      {
        name: 'an unknown column', xml: account(link('name="contact" from="nosuch" to="primarycontactid"')),
        expected: invalid('entity/link-entity', 'from', NOT_A_COLUMN('nosuch', 'contact'))
      },
    ],
    boundary: [
      { name: 'an empty from is optional', xml: account(link('name="contact" from="" to="primarycontactid"')), expected: valid },
      {
        name: 'a column of a type that cannot be joined', xml: account(link('name="account" from="entityimage" to="accountid"')),
        expected: invalid('entity/link-entity', 'from', '\'entityimage\' is a column of account, but this app does not support joins on its type.')
      },
      {
        name: 'from under an unknown link name only follows it', xml: account(link('name="nosuchtable" from="id"')),
        expected: {
          canExecute: false,
          errors: { 'entity/link-entity': [at('name', NOT_FOUND('nosuchtable')), at('from', LINK_NOT_VALID, consequence)] }
        }
      },
      {
        name: 'from without a link name', xml: account('<link-entity from="contactid" />'),
        expected: {
          canExecute: false,
          errors: { 'entity/link-entity': [at('name', 'Entity name is required.'), at('from', 'Link entity name is required', consequence)] }
        }
      },
    ],
  },
  {
    rule: 'linkToAttribute',
    valid: [
      { name: 'a column of the entity above', xml: account(contactLink()), expected: valid },
      {
        name: 'a column of the link above',
        xml: account(contactLink('', link('name="account" from="accountid" to="parentcustomerid"'))), expected: valid
      },
      {
        name: 'columns of other types that a join supports',
        xml: account(['name', 'tags', 'ownerid', 'revenue', 'createdon']
          .map(column => link(`name="account" from="${column}" to="${column}"`)).join('')),
        expected: valid
      },
    ],
    error: [
      {
        name: 'a column of the linked table instead of the entity above', xml: account(link('name="contact" from="contactid" to="contactid"')),
        expected: invalid('entity/link-entity', 'to', NOT_A_COLUMN('contactid', 'account'))
      },
    ],
    boundary: [
      { name: 'an empty to is optional', xml: account(link('name="contact" from="contactid" to=""')), expected: valid },
      {
        name: 'a column of a type that cannot be joined', xml: account(link('name="contact" from="contactid" to="entityimage"')),
        expected: invalid('entity/link-entity', 'to', '\'entityimage\' is a column of account, but this app does not support joins on its type.')
      },
      {
        name: 'to under an unknown entity only follows it', xml: entityOf('nosuchtable', contactLink()),
        expected: {
          canExecute: false,
          errors: { 'entity': [at('name', NOT_FOUND('nosuchtable'))], 'entity/link-entity': [at('to', PARENT_NOT_VALID, consequence)] }
        }
      },
      {
        name: 'to under an entity without a name attribute', xml: `<fetch><entity>${contactLink()}</entity></fetch>`,
        expected: {
          canExecute: false,
          errors: { 'entity': [at('name', 'Entity name is required.')], 'entity/link-entity': [at('to', PARENT_NOT_SET, consequence)] }
        }
      },
    ],
  },
];

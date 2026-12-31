/** Cases moved from the specs of the per-node name validators. */
import { Expectation, ExpectedError, ParityCase } from '../case-types';
import { account, at, attribute, condition, contactLink, entityOf, filter, link, order, where } from './case-xml';

export interface CaseGroup {
  topic: string;
  cases: ParityCase[];
}

const ALIAS_RULE = 'Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.';
const COULD_NOT_CHECK = 'Could not check: *';
const NOT_A_VALID_ATTRIBUTE = (name: string) => `'${name}' is not a valid attribute.`;
const NOT_A_COLUMN = (column: string, table: string) => `'${column}' is not a column of ${table}.`;
const NO_SUCH_LINK = (name: string) => `No link-entity with alias or name '${name}'.`;
const INSIDE_LINK = 'A condition inside a link-entity cannot use entityname. Clear Entity.';
const REQUIRED_COLUMN = 'Attribute \'attribute\' is required.';

const valid: Expectation = { canExecute: true };
const consequence = { consequence: true } as const;

const conditionNode = 'entity/filter/condition';
const numbered = (path: string, index: number) => index ? `${path}[${index}]` : path;

const equals = (entityname: string, column: string) =>
  condition(`entityname="${entityname}" attribute="${column}" operator="eq" value="1"`);
const plain = (column: string) => condition(`attribute="${column}" operator="eq" value="1"`);

const notNull = (entityname: string) => condition(`entityname="${entityname}" attribute="createdon" operator="not-null"`);

const invalid = (errors: Record<string, ExpectedError[]>): Expectation => ({ canExecute: false, errors });

/** One condition for each entry, and the error of its `entityname` when it has one. */
function eachCondition(links: string, entries: [entityname: string, column: string, error?: string][]) {
  const errors = entries.flatMap(([, , error], index) => error ? [[numbered(conditionNode, index), [at('entityname', error)]] as [string, ExpectedError[]]] : []);
  return {
    xml: account(links + filter(entries.map(([entityname, column]) => equals(entityname, column)).join(''))),
    expected: errors.length ? invalid(Object.fromEntries(errors)) : valid
  };
}

// Dataverse rejects an "all" link without a condition of its own
const aliased = (alias: string, linkType: string) => contactLink(`alias="${alias}" link-type="${linkType}"`,
  linkType === 'all' ? filter(condition('attribute="fullname" operator="not-null"')) : '');

/** A link from account to its parent account: the subquery that holds the nested links. */
const parentLink = (linkType: string, body: string) =>
  link(`name="account" from="accountid" to="parentaccountid" alias="p" link-type="${linkType}"`, body);

/** A link of another table than the main one, to hold a nested link that is in a query of its own. */
const parentContactLink = (linkType: string, body: string) => contactLink(`alias="h" link-type="${linkType}"`, body);

const sortBy =(entityname: string, column = 'fullname') => order(`entityname="${entityname}" attribute="${column}"`);

const AMBIGUOUS_CONTACT = 'More than one link-entity is named \'contact\'. Use the alias of one of them.';

const NAMEABLE_TYPES = ['inner', 'outer', 'exists', 'in', 'matchfirstrowusingcrossapply'];
const FILTERING_TYPES = ['not any', 'all', 'not all'];
const SUBQUERY_TYPES = ['exists', 'in', 'matchfirstrowusingcrossapply'];

const nameColumn = account(attribute('name="name"'));
const nameChecking: Expectation = { canExecute: false, checking: ['entity', 'entity/attribute'] };

const entityFailed: Expectation = invalid({
  'entity': [at('name', COULD_NOT_CHECK)],
  'entity/attribute': [at('name', 'Parent entity could not be checked', consequence)],
});

const columnsFailed: Expectation = invalid({
  'entity/attribute': [at('name', COULD_NOT_CHECK)],
  'entity/attribute[1]': [at('name', COULD_NOT_CHECK)],
});

const joinFailed: Expectation = invalid({
  'entity/link-entity': [at('from', COULD_NOT_CHECK), at('to', COULD_NOT_CHECK)],
  'entity/link-entity[1]': [at('from', COULD_NOT_CHECK), at('to', COULD_NOT_CHECK)],
});

export const MOVED_NAME_CHECKS: CaseGroup[] = [
  {
    topic: 'the characters of an alias',
    cases: [
      {
        name: 'whitespace and signs that Dataverse rejects',
        xml: account(attribute('name="name" alias="a b"') + attribute('name="description" alias="#x"')
          + attribute('name="revenue" alias="a$"')),
        expected: invalid({
          'entity/attribute': [at('alias', ALIAS_RULE)],
          'entity/attribute[1]': [at('alias', ALIAS_RULE)],
          'entity/attribute[2]': [at('alias', ALIAS_RULE)],
        })
      },
      {
        name: 'dots, digits and upper case that Dataverse accepts',
        xml: account(attribute('name="name" alias="x1"') + attribute('name="description" alias="A_1"')
          + attribute('name="revenue" alias="a."') + attribute('name="createdon" alias="x.y.z"')
          + attribute('name="statecode" alias="a..b"')),
        expected: valid
      },
    ]
  },
  {
    topic: 'the columns of a join',
    cases: [
      {
        name: 'the case of a From and a To column counts',
        xml: account(link('name="contact" from="CONTACTID" to="PRIMARYCONTACTID"')),
        expected: invalid({
          'entity/link-entity': [
            at('from', NOT_A_COLUMN('CONTACTID', 'contact')),
            at('to', NOT_A_COLUMN('PRIMARYCONTACTID', 'account')),
          ]
        })
      },
    ]
  },
  {
    topic: 'the column of a condition or an order',
    cases: [
      {
        name: 'a condition without entityname cannot use a column of a link',
        xml: account(contactLink() + filter(plain('fullname'))),
        expected: invalid({ [conditionNode]: [at('attribute', NOT_A_VALID_ATTRIBUTE('fullname'))] })
      },
      {
        name: 'an empty column is only asked for, an unknown entityname is told next to it',
        xml: where(plain('') + equals('zz', '')),
        expected: invalid({
          [conditionNode]: [at('attribute', REQUIRED_COLUMN)],
          [`${conditionNode}[1]`]: [at('attribute', REQUIRED_COLUMN), at('entityname', NO_SUCH_LINK('zz'))],
        })
      },
      {
        name: 'without an environment the column of a condition and an order passes',
        xml: account(order('attribute="nosuch"') + filter(plain('nosuch'))), environment: 'none',
        expected: { ...valid, requests: [] }
      },
      {
        name: 'the name of a link that has an alias: the column is judged against the link',
        xml: account(contactLink('alias="c"') + filter(equals('contact', 'revenue'))),
        expected: invalid({ [conditionNode]: [at('attribute', NOT_A_VALID_ATTRIBUTE('revenue'))] })
      },
      {
        name: 'the name of the main entity next to a link: the column is judged against the main entity',
        xml: account(contactLink('alias="c"') + filter(equals('account', 'revenue') + equals('account', 'fullname'))),
        expected: invalid({ [`${conditionNode}[1]`]: [at('attribute', NOT_A_VALID_ATTRIBUTE('fullname'))] })
      },
      {
        name: 'a condition written before its link-entity',
        xml: account(filter(equals('c', 'fullname')) + contactLink('alias="c"')),
        expected: valid
      },
      {
        name: 'an order with entityname is judged against that link',
        xml: account(contactLink('alias="c"') + order('entityname="c" attribute="fullname"') + order('entityname="c" attribute="revenue"')),
        expected: invalid({ 'entity/order[1]': [at('attribute', NOT_A_VALID_ATTRIBUTE('revenue'))] })
      },
    ]
  },
  {
    topic: 'what entityname names',
    cases: [
      {
        name: 'an alias comes before the name of another link-entity',
        xml: account(contactLink('alias="x"') + link('name="lead" from="leadid" to="accountid" alias="contact"')
          + filter(condition('entityname="contact" attribute="leadid" operator="not-null"') + equals('contact', 'emailaddress1'))),
        expected: invalid({ [`${conditionNode}[1]`]: [at('attribute', NOT_A_VALID_ATTRIBUTE('emailaddress1'))] })
      },
      {
        name: 'a link-entity nested in another one',
        xml: account(link('name="account" from="accountid" to="parentaccountid" alias="p"', contactLink('alias="l"'))
          + filter(equals('l', 'fullname'))),
        expected: valid
      },
      {
        name: 'a link of every type that returns columns, in a condition',
        ...eachCondition(
          NAMEABLE_TYPES.map((type, index) => aliased(`l${index}`, type)).join(''),
          NAMEABLE_TYPES.map((_, index) => [`l${index}`, 'fullname']))
      },
      ...SUBQUERY_TYPES.map((type): ParityCase => ({
        name: `an order cannot name a link inside a link of type ${type}, at any depth; a condition can`,
        xml: account(parentLink(type, contactLink('alias="n"', link('name="account" from="accountid" to="parentcustomerid" alias="deep"')))
          + sortBy('n') + sortBy('deep', 'name') + filter(equals('n', 'fullname') + equals('deep', 'name'))),
        expected: invalid({
          'entity/order': [at('entityname', NO_SUCH_LINK('n'))],
          'entity/order[1]': [at('entityname', NO_SUCH_LINK('deep'))],
        })
      })),
      {
        name: 'an order cannot name a nested link by its table either',
        xml: account(parentLink('exists', contactLink()) + sortBy('contact')),
        expected: invalid({ 'entity/order': [at('entityname', NO_SUCH_LINK('contact'))] })
      },
      ...SUBQUERY_TYPES.map((type): ParityCase => ({
        name: `a name is still ambiguous for an order when the other link is inside a link of type ${type}`,
        xml: account(contactLink() + parentLink(type, contactLink('alias="n"')) + sortBy('contact')),
        expected: invalid({ 'entity/order': [at('entityname', AMBIGUOUS_CONTACT)] })
      })),
      {
        name: 'a name is ambiguous for an order when the other link is a direct exists one',
        xml: account(contactLink('alias="c"') + contactLink('alias="e" link-type="exists"') + sortBy('contact')),
        expected: invalid({ 'entity/order': [at('entityname', AMBIGUOUS_CONTACT)] })
      },
      {
        name: 'a link inside a filter does not make the name of an order ambiguous, also in a subquery',
        xml: account(contactLink() + parentLink('exists', filter(aliased('a', 'any'))) + filter(aliased('b', 'any')) + sortBy('contact')),
        expected: valid
      },
      {
        name: 'the name of the main entity is not ambiguous for an order when only a subquery has a link to it',
        xml: account(parentLink('exists', link('name="account" from="accountid" to="parentaccountid"')) + sortBy('account', 'name')),
        expected: valid
      },
      {
        name: 'an alias of a nested link wins over the name of the main entity and of another link, so an order cannot use it',
        xml: account(contactLink() + parentLink('exists', contactLink('alias="account"') + contactLink('alias="contact"'))
          + sortBy('account', 'name') + sortBy('contact')),
        expected: invalid({
          'entity/order': [at('entityname', NO_SUCH_LINK('account'))],
          'entity/order[1]': [at('entityname', NO_SUCH_LINK('contact'))],
        })
      },
      {
        name: 'a link of an unknown type is still found: only its type is an error',
        xml: account(aliased('c', 'natural') + filter(equals('c', 'fullname'))),
        expected: invalid({ 'entity/link-entity': [at('link-type', 'Invalid link type.')] })
      },
      {
        name: 'a link of each other filtering type cannot be named, by alias or by name',
        ...eachCondition(
          FILTERING_TYPES.map((type, index) => aliased(`f${index}`, type)).join(''),
          [...FILTERING_TYPES.map((_, index) => `f${index}`), 'contact']
            .map(name => [name, 'fullname', NO_SUCH_LINK(name)]))
      },
      {
        name: 'a link inside a filter cannot be named',
        xml: account(filter(aliased('c', 'any') + aliased('d', 'all')) + filter(equals('c', 'fullname') + equals('d', 'fullname'))),
        expected: invalid({
          'entity/filter[1]/condition': [at('entityname', NO_SUCH_LINK('c'))],
          'entity/filter[1]/condition[1]': [at('entityname', NO_SUCH_LINK('d'))],
        })
      },
      {
        name: 'another case of the main entity name or of a link name is not found',
        ...eachCondition(contactLink('alias="c"'),
          ['Account', 'Contact'].map(name => [name, 'name', NO_SUCH_LINK(name)]))
      },
      {
        name: 'inside a link-entity no entityname works, also in a nested filter',
        xml: account(contactLink('alias="c"',
          filter(notNull('account') + notNull('zz') + filter(notNull('c'))))),
        expected: invalid({
          'entity/link-entity/filter/condition': [at('entityname', INSIDE_LINK)],
          'entity/link-entity/filter/condition[1]': [at('entityname', INSIDE_LINK)],
          'entity/link-entity/filter/filter/condition': [at('entityname', INSIDE_LINK)],
        })
      },
      {
        name: 'inside a link-entity an empty entityname is fine on a condition and an order',
        xml: account(contactLink('alias="c"', filter(equals('', 'fullname')) + order('entityname="" attribute="fullname"'))),
        expected: valid
      },
      {
        name: 'a name that one link with an alias and one without have is ambiguous',
        ...eachCondition(contactLink('alias="c"') + contactLink(),
          [['contact', 'fullname', 'More than one link-entity is named \'contact\'. Use the alias of one of them.']])
      },
      {
        name: 'the alias of one of two links to the same table',
        ...eachCondition(contactLink('alias="c1"') + contactLink('alias="c2"'), [['c2', 'fullname']])
      },
      {
        name: 'a link with an alias that is named as the main entity: the name is ambiguous, the alias is not',
        ...eachCondition(link('name="account" from="accountid" to="parentaccountid" alias="a"'), [
          ['account', 'name',
            '\'account\' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or use the alias of the link-entity.'],
          ['a', 'name'],
        ])
      },
      // PER-428: a condition by the name of the main entity reads the main entity, whatever link has that alias
      ...[...NAMEABLE_TYPES, 'any', ...FILTERING_TYPES].map((type): ParityCase => ({
        name: `the name of the main entity that is the alias of a link of type ${type} reads the main entity in a condition`,
        xml: account(aliased('account', type) + filter(equals('account', 'name') + equals('account', 'fullname'))),
        expected: invalid({ [`${conditionNode}[1]`]: [at('attribute', NOT_A_VALID_ATTRIBUTE('fullname'))] })
      })),
      {
        name: 'the same for the alias of a nested link',
        xml: account(contactLink('alias="c"', link('name="lead" from="leadid" to="contactid" alias="account"'))
          + filter(equals('account', 'name') + equals('account', 'leadid'))),
        expected: invalid({ [`${conditionNode}[1]`]: [at('attribute', NOT_A_VALID_ATTRIBUTE('leadid'))] })
      },
      {
        name: 'the same for an alias that links of two queries have',
        ...eachCondition(
          aliased('account', 'inner') + parentContactLink('exists', link('name="contact" from="contactid" to="contactid" alias="account"')),
          [['account', 'name']])
      },
      {
        name: 'the alias of an inner link that is the name of the main entity: an order reads the link',
        xml: account(contactLink('alias="account"') + sortBy('account') + sortBy('account', 'name')),
        expected: invalid({ 'entity/order[1]': [at('attribute', NOT_A_VALID_ATTRIBUTE('name'))] })
      },
      {
        name: 'an alias used twice beside the link with the name of the main entity does not fail its condition',
        ...eachCondition(
          contactLink('alias="v"') + contactLink('alias="account" link-type="exists"',
            link('name="lead" from="leadid" to="contactid" alias="v"')),
          [['account', 'name']])
      },
      {
        name: 'a link to the main table with its name as alias: the name is ambiguous for a condition, not for an order',
        xml: account(link('name="account" from="accountid" to="parentaccountid" alias="account"')
          + filter(equals('account', 'name')) + sortBy('account', 'name')),
        expected: invalid({
          [conditionNode]: [at('entityname',
            '\'account\' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or give the link-entity another alias and use it.')]
        })
      },
      {
        name: 'a link to the main table beside a link that has its name as alias: the name is ambiguous',
        ...eachCondition(
          contactLink('alias="account"') + link('name="account" from="accountid" to="parentaccountid"'),
          [['account', 'name',
            '\'account\' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or use the alias of the link-entity.']])
      },
      {
        name: 'a valueof cannot name a link inside the exists link that has the name of the main entity as alias',
        xml: account(contactLink('alias="account" link-type="exists"', link('name="contact" from="contactid" to="contactid" alias="u"'))
          + filter(condition('entityname="account" attribute="name" operator="eq" valueof="u.fullname"'))),
        expected: invalid({
          [conditionNode]: [at('valueof',
            'The link-entity \'u\' only filters the parent rows, so its columns cannot be compared. Pick another column.')]
        })
      },
    ]
  },
  {
    topic: 'a retry of a failed name check',
    cases: [
      {
        name: 'of the columns: told again when it fails again, then the real result',
        xml: account(attribute('name="name"') + attribute('name="nosuch"')), server: { columns: 'fail' },
        expected: columnsFailed,
        then: [
          { event: { reload: true }, expected: { ...columnsFailed, requests: ['columns:account', 'entities'] } },
          { event: { server: {} }, expected: { ...columnsFailed, requests: [] } },
          {
            event: { reload: true },
            expected: invalid({ 'entity/attribute[1]': [at('name', NOT_A_VALID_ATTRIBUTE('nosuch'))] })
          },
        ]
      },
      {
        name: 'of the columns of a join: told again when it fails again, then the real result for From and To',
        xml: account(contactLink() + link('name="contact" from="nosuch" to="nosuch"')), server: { joinColumns: 'fail' },
        expected: joinFailed,
        then: [
          {
            event: { reload: true },
            expected: { ...joinFailed, requests: ['entities', 'joinColumns:account', 'joinColumns:contact'] }
          },
          { event: { server: {} }, expected: { ...joinFailed, requests: [] } },
          {
            event: { reload: true },
            expected: invalid({
              'entity/link-entity[1]': [at('from', NOT_A_COLUMN('nosuch', 'contact')), at('to', NOT_A_COLUMN('nosuch', 'account'))]
            })
          },
        ]
      },
      {
        name: 'of the entity list: told again when it fails again, then the real result',
        xml: entityOf('nosuch'), server: { entities: 'fail' },
        expected: invalid({ 'entity': [at('name', COULD_NOT_CHECK)] }),
        then: [
          { event: { reload: true }, expected: { ...invalid({ 'entity': [at('name', COULD_NOT_CHECK)] }), requests: ['entities'] } },
          { event: { server: {} }, expected: { ...invalid({ 'entity': [at('name', COULD_NOT_CHECK)] }), requests: [] } },
          { event: { reload: true }, expected: invalid({ 'entity': [at('name', 'Entity \'nosuch\' not found.')] }) },
        ]
      },
      {
        name: 'a sign-in sends nothing again while the checks are fine', xml: account(contactLink() + attribute('name="name"')),
        expected: valid,
        then: [{ event: { signInCompleted: true }, expected: { ...valid, requests: [] } }]
      },
    ]
  },
  {
    topic: 'the entity list across environments and Reload',
    cases: [
      {
        name: 'after a failed list, the new environment is asked',
        xml: account(attribute('name="legacycode"')), server: { entities: 'fail' },
        expected: { ...entityFailed, requests: ['entities'] },
        then: [
          { event: { server: {} }, expected: { ...entityFailed, requests: [] } },
          // Only the other environment has this column
          { event: { environment: 'other' }, expected: { ...valid, requests: ['columns:account', 'entities'] } },
        ]
      },
      {
        name: 'a failure in a new environment: one request for each Reload, and no loop', xml: nameColumn,
        expected: valid,
        then: [
          { event: { server: { entities: 'fail' } }, expected: { ...valid, requests: [] } },
          { event: { environment: 'other' }, expected: { ...entityFailed, requests: ['entities'] } },
          { event: { server: {} }, expected: { ...entityFailed, requests: [] } },
          { event: { reload: true }, expected: { ...valid, requests: ['columns:account', 'entities'] } },
          { event: { server: { entities: 'wait' } }, expected: { ...valid, requests: [] } },
          { event: { reload: true }, expected: { ...nameChecking, requests: ['entities'] } },
          { event: { server: {} }, expected: { ...valid, requests: ['columns:account'] } },
        ]
      },
      {
        name: 'no environment and back: the list is asked for again', xml: nameColumn,
        expected: valid,
        then: [
          { event: { environment: 'none' }, expected: { ...valid, requests: [] } },
          { event: { server: { entities: 'wait' } }, expected: { ...valid, requests: [] } },
          { event: { environment: 'main' }, expected: { ...nameChecking, requests: ['entities'] } },
          { event: { server: {} }, expected: { ...valid, requests: ['columns:account'] } },
        ]
      },
    ]
  },
];

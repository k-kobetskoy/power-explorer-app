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
const AUTOMATIC_NAME_TAKEN = (alias: string, table = 'contact') => `The alias '${alias}' is also the name Dataverse gives to the `
  + `link-entity to ${table}, which has no alias. Change the alias, or give that link-entity an alias`;
const automaticNameClash = (alias: string, ...paths: string[]) => ({
  canExecute: false,
  errors: Object.fromEntries(paths.map(path => [path, [at('alias', AUTOMATIC_NAME_TAKEN(alias))]]))
});

const accountLink = (more = '', body = '') => link(`name="account" from="accountid" to="parentcustomerid" ${more}`, body);
const childLink = (more = '', body = '') => link(`name="account" from="accountid" to="parentaccountid" ${more}`, body);

const valid = { canExecute: true };
const invalid = (path: string, field: string, message: string) => ({ canExecute: false, errors: { [path]: [at(field, message)] } });
const noEntity = { canExecute: false, errors: { [QUERY]: [{ message: 'Entity node is required' }] } };
const notAllowed = (path: string, node: string, table = 'contact') => ({
  canExecute: false,
  errors: { [path]: [{ message: `${node} is not allowed here: the link to '${table}' only filters the parent rows.`, remedy: 'Delete this node.' }] }
});

const insideSubquery = (type: string, ...nodes: [path: string, node: string][]) => ({
  canExecute: false,
  errors: Object.fromEntries(nodes.map(([path, node]) => [path, [{
    message: `${node} is not allowed here: the link to 'contact' is inside a link of type '${type}'.`, remedy: 'Delete this node.'
  }]]))
});

const orderlessType = (path: string, type: string) => ({
  canExecute: false,
  errors: { [path]: [{ message: `Order is not allowed here: the link to 'contact' is of type '${type}'.`, remedy: 'Delete this node.' }] }
});

const crossWithNestedLink = (...nodes: [path: string, node: string][]) => ({
  canExecute: false,
  errors: Object.fromEntries(nodes.map(([path, node]) => [path, [{
    message: `${node} is not allowed here: a link of type 'matchfirstrowusingcrossapply' cannot have both columns and a nested link-entity.`,
    remedy: 'Delete this node or the nested link-entity.'
  }]]))
});
const crossLink = (body: string) => contactLink('link-type="matchfirstrowusingcrossapply"', body);

const grouped = (column: string, value = 'true') => attribute(`name="${column}" alias="g" groupby="${value}"`);
const notInCrossApply = (...nodes: [path: string, use: string][]) => ({
  canExecute: false,
  errors: Object.fromEntries(nodes.map(([path, use]) => [path, [at('alias',
    `A link-entity of type 'matchfirstrowusingcrossapply' cannot use ${use} on its columns: Dataverse rejects the query. `
    + 'Change the link type to \'inner\' or \'outer\', or delete this column')]]))
});

const anyLink = (body = '') =>link('name="contact" from="contactid" to="primarycontactid" link-type="any"', body);
const OTHER_FILTER_TYPES = ['not any', 'all', 'not all'];
const NOT_UNDER_LINK = (type: string) =>
  `Link type '${type}' does not work under another link-entity. Pick another type, or add the link under a Filter.`;
const numbered = (path: string, index: number) => index ? `${path}[${index}]` : path;

// One alias on two link-entities: rejected inside one query only (sandbox, PER-399)
const ALIAS_TAKEN = (alias: string) => `The alias '${alias}' is already used by another entity or link-entity`;
const ALIAS_SHARED = (alias: string) => `More than one link-entity has the alias '${alias}'. Give one of them another alias to use it here.`;
const mainC = contactLink('alias="c"');
// Dataverse rejects an "all" link without a condition of its own
const conditionFor = (type: string) => type === 'all' ? filter(condition('attribute="fullname" operator="not-null"')) : '';
const accountConditionFor = (type: string) => type === 'all' ? filter(condition('attribute="name" operator="not-null"')) : '';
const otherC = (type = '', body = '') => childLink(`alias="c"${type && ` link-type="${type}"`}`, body + accountConditionFor(type));
const subquery = (type: string, body: string, alias = 'x') =>
  childLink(`link-type="${type}" alias="${alias}"`, body + accountConditionFor(type));
const compare = (column: string, other: string) => filter(condition(`attribute="${column}" operator="eq" valueof="${other}"`));
const named = (column: string, alias = 'c') => condition(`entityname="${alias}" attribute="${column}" operator="not-null"`);

const accepted = (name: string, body: string) => ({ name, xml: account(body), expected: valid });
const rejected = (name: string, body: string, ...paths: string[]) => ({
  name, xml: account(body),
  expected: { canExecute: false, errors: Object.fromEntries(paths.map(path => [path, [at('alias', ALIAS_TAKEN('c'))]])) }
});
const unread = (name: string, body: string, path: string, field: 'entityname' | 'valueof', alias = 'c') =>
  ({ name, xml: account(body), expected: invalid(path, field, ALIAS_SHARED(alias)) });

const ALIAS_REPEATED = (alias: string) =>
  `More than one link-entity has the alias '${alias}', so Dataverse rejects this entityname. Give one of them another alias.`;
const namedInSubquery = (body = '') => subquery('exists', contactLink('alias="u"') + body);
const conditionByU = filter(condition('entityname="u" attribute="fullname" operator="not-null"'));

const FIRST_AND_SECOND = ['entity/link-entity', 'entity/link-entity[1]'];
const BOTH_NESTED = ['entity/link-entity/link-entity', 'entity/link-entity/link-entity[1]'];

const SHARED_ALIAS_ACCEPTED = [
  accepted('entityname of a link in a subquery, the alias is repeated in another subquery',
    mainC + namedInSubquery() + subquery('exists', otherC(), 'y') + conditionByU),
  accepted('entityname of a link in a subquery, the repeated alias is on a direct "any" link of the main query',
    otherC('any') + namedInSubquery(otherC()) + conditionByU),
  accepted('entityname of a link in a subquery, the repeated alias is on a link in a filter inside it',
    mainC + namedInSubquery(filter(otherC('any'))) + conditionByU),
  ...['any', 'not any', 'all', 'not all'].flatMap(type => [
    accepted(`one alias in the main query and on a link of type "${type}" in a filter`, mainC + filter(otherC(type))),
    accepted(`one alias in the main query and on a link nested in "${type}" in a filter`, mainC + filter(subquery(type, otherC())))
  ]),
  ...['exists', 'in', 'matchfirstrowusingcrossapply'].map(type =>
    accepted(`one alias in the main query and on a link nested in "${type}"`, mainC + subquery(type, otherC()))),
  accepted('one alias in the main query and two subqueries deep', mainC + subquery('exists', subquery('exists', otherC(), 'y'))),
  accepted('one alias in two subqueries', subquery('exists', otherC()) + subquery('in', otherC(), 'y')),
  accepted('one alias on two links of one filter', filter(otherC('any') + contactLink('alias="c" link-type="any"'))),
  accepted('one alias in a filter and in a subquery', filter(otherC('any')) + subquery('exists', otherC(), 'y')),
  accepted('one alias on a direct "exists" link and in another subquery', otherC('exists') + subquery('exists', otherC(), 'y')),
  accepted('one alias on a direct "exists" link and on a link in a filter', otherC('exists') + filter(otherC('any'))),
  accepted('one alias in a subquery and in a subquery inside it', subquery('exists', otherC() + subquery('exists', otherC(), 'y'))),
  accepted('entityname means the link of the main query, the other one is in a filter', mainC + filter(named('fullname') + otherC('any'))),
  accepted('an order by the link of the main query that stands first', order('entityname="c" attribute="fullname"') + mainC + subquery('exists', otherC())),
  accepted('entityname tells aliases apart by case', mainC + subquery('exists', childLink('alias="C"')) + filter(named('fullname'))),
  accepted('entityname means the joined link, a direct "any" link with the alias stands after it',
    subquery('exists', otherC()) + otherC('any') + filter(named('name'))),
  accepted('valueof outside the links means the link of the main query that stands first',
    mainC + subquery('exists', otherC()) + compare('name', 'c.fullname')),
  accepted('valueof inside a link means the link, which stands first',
    subquery('exists', otherC('', compare('name', 'c.name'))) + mainC),
  accepted('valueof inside a link means the link around it',
    subquery('exists', otherC('', childLink('alias="y"', compare('name', 'c.name')))) + mainC),
  accepted('valueof in the main link means it, another link with the alias is nested in it',
    contactLink('alias="c"', accountLink('link-type="exists" alias="x"', otherC()) + compare('fullname', 'c.emailaddress1')))
];

const SHARED_ALIAS_REJECTED = [
  ...['exists', 'in', 'matchfirstrowusingcrossapply', 'any', 'not any', 'all', 'not all'].map(type =>
    rejected(`one alias in the main query and on a direct "${type}" link`, mainC + otherC(type), ...FIRST_AND_SECOND)),
  ...['inner', 'outer'].map(type => rejected(`one alias in the main query and on a link nested in "${type}"`,
    mainC + subquery(type, otherC()), 'entity/link-entity', 'entity/link-entity[1]/link-entity')),
  {
    // The builder does not offer "natural", Dataverse reads it as a join
    name: 'one alias in the main query and on a link nested in "natural"', xml: account(mainC + subquery('natural', otherC())),
    expected: {
      canExecute: false,
      errors: {
        'entity/link-entity': [at('alias', ALIAS_TAKEN('c'))],
        'entity/link-entity[1]': [at('link-type', 'Invalid link type.')],
        'entity/link-entity[1]/link-entity': [at('alias', ALIAS_TAKEN('c'))]
      }
    }
  },
  rejected('one alias on two direct "exists" links', otherC('exists') + contactLink('alias="c" link-type="exists"'), ...FIRST_AND_SECOND),
  ...['exists', 'matchfirstrowusingcrossapply'].map(type =>
    rejected(`one alias twice in "${type}"`, subquery(type, otherC() + otherC()), ...BOTH_NESTED)),
  rejected('one alias twice in "any" in a filter', filter(subquery('any', otherC() + otherC())),
    'entity/filter/link-entity/link-entity', 'entity/filter/link-entity/link-entity[1]'),
  rejected('one alias on a link nested in another with it, in one subquery', subquery('exists', otherC('', otherC())),
    'entity/link-entity/link-entity', 'entity/link-entity/link-entity/link-entity'),
  rejected('one alias on a direct "exists" link and on a link nested in it', otherC('exists', otherC()),
    'entity/link-entity', 'entity/link-entity/link-entity'),
  rejected('one alias on a link in a filter and on a link nested in it', filter(otherC('any', otherC())),
    'entity/filter/link-entity', 'entity/filter/link-entity/link-entity'),
  rejected('one alias on a link of a subquery and on an "exists" link next to it', subquery('exists', otherC() + otherC('exists')),
    ...BOTH_NESTED),
  {
    name: 'one alias in two cases inside one subquery', xml: account(subquery('exists', otherC() + childLink('alias="C"'))),
    expected: {
      canExecute: false,
      errors: { [BOTH_NESTED[0]]: [at('alias', ALIAS_TAKEN('c'))], [BOTH_NESTED[1]]: [at('alias', ALIAS_TAKEN('C'))] }
    }
  },
  unread('entityname of a condition with a second link of that alias in a subquery',
    mainC + subquery('exists', otherC()) + filter(named('fullname')), 'entity/filter/condition', 'entityname'),
  unread('entityname of a condition with the alias in two subqueries',
    subquery('exists', otherC()) + subquery('exists', otherC(), 'y') + filter(named('name')), 'entity/filter/condition', 'entityname'),
  unread('entityname of a condition with a direct "any" link of that alias first',
    otherC('any') + subquery('exists', otherC()) + filter(named('name')), 'entity/filter/condition', 'entityname'),
  unread('entityname in the case of a nested link, the main query has the alias in another case',
    mainC + subquery('exists', childLink('alias="C"')) + filter(named('name', 'C')), 'entity/filter/condition', 'entityname', 'C'),
  unread('an order by a link of the main query that stands after its namesake',
    order('entityname="c" attribute="createdon"') + subquery('exists', otherC()) + mainC, 'entity/order', 'entityname'),
  unread('valueof outside the links, the link of the main query stands after its namesake',
    subquery('exists', otherC()) + mainC + compare('name', 'c.name'), 'entity/filter/condition', 'valueof'),
  unread('valueof inside a nested link whose alias stands earlier in the main query',
    mainC + subquery('exists', otherC('', compare('name', 'c.name'))), 'entity/link-entity[1]/link-entity/filter/condition', 'valueof'),
  unread('valueof in a subquery with a link of that alias, naming the one around',
    contactLink('alias="c"', accountLink('link-type="exists" alias="x"', otherC() + compare('name', 'c.fullname'))),
    'entity/link-entity/link-entity/filter/condition', 'valueof'),
  unread('valueof in a link in a filter that names its own alias, the main query has it too',
    mainC + filter(otherC('any', compare('name', 'c.name'))), 'entity/filter/link-entity/filter/condition', 'valueof'),
  ...[
    ['the main query has the alias of a link in the subquery of the named one', mainC + namedInSubquery(otherC()) + conditionByU, 'c'],
    ['the alias differs in case only', mainC + namedInSubquery(childLink('alias="C"')) + conditionByU, 'c'],
    ['two subqueries around the named link have one alias',
      subquery('exists', otherC() + subquery('exists', otherC() + contactLink('alias="u"'), 'y')) + conditionByU, 'c']
  ].map(([name, body, alias]) => ({
    name: `entityname of a link in a subquery: ${name}`, xml: account(body),
    expected: invalid('entity/filter/condition', 'entityname', ALIAS_REPEATED(alias))
  }))
];

const linkPath = 'entity/link-entity';
const condition4Link = filter(condition('attribute="fullname" operator="not-null"'));
// The nested link goes to account, the link around it to contact
const accountCondition = filter(condition('attribute="name" operator="not-null"'));
const nestedLink = (type = '', body = '') => accountLink(`alias="n"${type && ` link-type="${type}"`}`, body);
const openerLink = (type: string, body = '') => contactLink(`link-type="${type}"`, body);
const secondLink = (more = '', body = '') => accountLink(`alias="m" ${more}`, body);
// A link to a table other than account, the main entity
const contactSubLink = (type: string) => link(`name="contact" from="parentcustomerid" to="parentcustomerid" alias="o" link-type="${type}"`);
const linkToContact = link('name="contact" from="parentcustomerid" to="accountid" link-type="any"');
const CROSS = 'matchfirstrowusingcrossapply';
const nodeError = (path: string, message: string, remedy: string) => ({ canExecute: false, errors: { [path]: [{ message, remedy }] } });
const needsCondition = (path: string, type: string, crossApply = false, nestedTable = '') => nodeError(path,
  `A link-entity of type '${type}'${crossApply ? ` with a nested '${CROSS}' link` : ''}`
    + ' needs a filter with a condition of its own: Dataverse rejects the query without one.',
  nestedTable
    ? `Add a filter with a condition to this link-entity, or to its nested link to '${nestedTable}'.`
    : 'Add a filter with a condition to this link-entity.');
const CHANGE_ONE_TYPE = 'Change the type of one of the two links.';
const noCrossInAll = (path: string) =>
  nodeError(path, `A link-entity of type 'all' cannot have a nested '${CROSS}' link: Dataverse rejects the query.`, CHANGE_ONE_TYPE);
const otherTableFirst = (path: string, type: string, nestedType: string, table = 'contact', ownerTable = 'account') => nodeError(path,
  `A link-entity of type '${type}' cannot start with a nested '${nestedType}' link to '${table}', `
    + `a table other than '${ownerTable}': Dataverse rejects the query.`, CHANGE_ONE_TYPE);
const linkInNestedFilter = (path: string) => nodeError(path,
  'A link-entity of type \'all\' cannot have a link in a filter of its nested link to \'account\': Dataverse rejects the query.',
  'Remove the link from that filter, or change the type of this link-entity.');
const inFilterPath = 'entity/filter/link-entity';
// An "all", "any" or "not all" link from contact to account, below a link of the given type
const below = (aboveType: string, body: string) => account(contactLink(`link-type="${aboveType}"`, filter(body)));
const belowPath = 'entity/link-entity/filter/link-entity';
const crossChild = (body = '', alias = 'm') => childLink(`alias="${alias}" link-type="${CROSS}"`, body);
const allAccount = (body = '') => accountLink('link-type="all"', body);

const LINK_OWN_CONDITION: RuleCases = {
  rule: 'linkOwnCondition',
  valid: [
    { name: 'an "all" link with a condition', xml: account(openerLink('all', condition4Link)), expected: valid },
    { name: 'the other filtering types without a condition', xml: account(['any', 'not any', 'not all'].map(type => openerLink(type)).join('')), expected: valid },
    {
      name: 'an "all" link with a link in its filter',
      xml: account(openerLink('all', filter(link('name="account" from="accountid" to="parentcustomerid" link-type="any"')) + nestedLink())),
      expected: valid
    },
    {
      name: 'an "all" link in a filter whose first nested link has the condition',
      xml: account(filter(openerLink('all', nestedLink('', accountCondition) + secondLink()))), expected: valid
    },
    {
      name: 'a condition on the first nested link, not below it',
      xml: account(filter(openerLink('all', nestedLink('', accountCondition + childLink('alias="m"'))))), expected: valid
    },
    {
      name: 'a link in the filter of the first nested link of an "all" link in a filter',
      xml: account(filter(openerLink('all', nestedLink('', filter(linkToContact)) + secondLink('', accountCondition)))), expected: valid
    },
    {
      name: 'a link in the filter of a nested link of a "not all" link',
      xml: account(openerLink('not all', nestedLink('', filter(linkToContact)))), expected: valid
    },
    {
      name: 'a nested "exists" link to another table that is not the first one',
      xml: account(filter(openerLink('all', nestedLink() + contactSubLink('exists')))), expected: valid
    },
    { name: 'an "all" link in a filter that starts with an "exists" link to the same table', xml: account(filter(openerLink('all', nestedLink('exists')))), expected: valid },
    {
      name: 'the types without a negation in a filter, or "all" under the entity, start with a link to another table',
      xml: account(filter(openerLink('any', contactSubLink('exists'))) + openerLink('all', contactSubLink('exists'))), expected: valid
    },
    {
      name: 'a "not all" link in a filter with a condition and a nested cross apply link to the main table',
      xml: account(filter(openerLink('not all', condition4Link + nestedLink(CROSS)))), expected: valid
    },
    {
      name: 'a nested cross apply link with another link after it',
      xml: account(openerLink('any', nestedLink(CROSS) + secondLink())), expected: valid
    },
    {
      name: 'a condition on the first nested link of a "not all" link in a filter, a cross apply link at the end',
      xml: account(filter(openerLink('not all', nestedLink('', accountCondition + childLink(`alias="m" link-type="${CROSS}"`))))), expected: valid
    },
    ...['exists', 'in', CROSS].map(aboveType => ({
      name: `below a "${aboveType}" link, an "all" link with a condition and a nested cross apply link`,
      xml: below(aboveType, allAccount(accountCondition + crossChild())), expected: valid
    })),
    {
      name: 'a cross apply link further below, with a filtering link between',
      xml: below('exists', accountLink('link-type="any"', filter(childLink('alias="m" link-type="all"', accountCondition + childLink(`alias="n" link-type="${CROSS}"`))))),
      expected: valid
    },
    {
      name: 'below a subquery link, the condition of an "all" link is in its first nested cross apply link',
      xml: below('exists', allAccount(crossChild(accountCondition))), expected: valid
    },
    {
      name: 'below a subquery link, a "not all" link starts with a cross apply link to another table',
      xml: below('exists', accountLink('link-type="not all"', accountCondition + crossChild())), expected: valid
    },
    {
      name: 'below a subquery link, a cross apply link at the end of the join needs no condition',
      xml: below('exists', accountLink('link-type="any"', crossChild())), expected: valid
    },
  ],
  error: [
    { name: 'a direct "all" link without a condition', xml: account(openerLink('all')), expected: needsCondition(linkPath, 'all') },
    { name: 'an "all" link in a filter without a condition', xml: account(filter(openerLink('all'))), expected: needsCondition('entity/filter/link-entity', 'all') },
    { name: 'an "all" link with an empty filter', xml: account(openerLink('all', '<filter><filter /></filter>')), expected: needsCondition(linkPath, 'all') },
    {
      name: 'a direct "all" link with a condition only in a nested "inner" link',
      xml: account(openerLink('all', nestedLink('', accountCondition))), expected: needsCondition(linkPath, 'all')
    },
    {
      name: 'an "all" link whose only condition is turned off',
      xml: account(openerLink('all', filter(off(condition('attribute="fullname" operator="not-null"'))))), expected: needsCondition(linkPath, 'all')
    },
    ...['any', 'not any', 'not all'].map(type => ({
      name: `a "${type}" link with a nested cross apply link and no condition`,
      xml: account(openerLink(type, nestedLink('matchfirstrowusingcrossapply', accountCondition))),
      expected: needsCondition(linkPath, type, true)
    })),
    {
      name: 'a direct "all" link with a nested cross apply link, also with a condition',
      xml: account(openerLink('all', condition4Link + nestedLink(CROSS))), expected: noCrossInAll(linkPath)
    },
    {
      name: 'an "all" link in a filter with a condition and a nested cross apply link',
      xml: account(filter(openerLink('all', condition4Link + nestedLink(CROSS)))), expected: noCrossInAll(inFilterPath)
    },
    {
      name: 'an "all" link in a filter whose condition is in the second nested link',
      xml: account(filter(openerLink('all', nestedLink() + secondLink('', accountCondition)))),
      expected: needsCondition(inFilterPath, 'all', false, 'account')
    },
    {
      name: 'an "all" link in a filter whose condition is below the first nested link',
      xml: account(filter(openerLink('all', nestedLink('', childLink('alias="m"', accountCondition))))),
      expected: needsCondition(inFilterPath, 'all', false, 'account')
    },
    {
      name: 'a link in the filter of a nested link of a direct "all" link',
      xml: account(openerLink('all', condition4Link + nestedLink('', filter(linkToContact)))), expected: linkInNestedFilter(linkPath)
    },
    {
      name: 'a link in the filter of the second nested link of an "all" link in a filter',
      xml: account(filter(openerLink('all', nestedLink('', accountCondition) + secondLink('', filter(linkToContact))))),
      expected: linkInNestedFilter(inFilterPath)
    },
    ...['all', 'not all'].map(type => ({
      name: `a "${type}" link in a filter that starts with an "exists" link to another table`,
      xml: account(filter(openerLink(type, contactSubLink('exists')))), expected: otherTableFirst(inFilterPath, type, 'exists')
    })),
    {
      name: 'a "not all" link in a filter with a condition that starts with a cross apply link to another table',
      xml: account(filter(openerLink('not all', condition4Link + contactSubLink(CROSS)))),
      expected: otherTableFirst(inFilterPath, 'not all', CROSS)
    },
    {
      name: 'the table is compared with that of the link around the filter',
      xml: account(contactLink('', filter(accountLink('link-type="all"', childLink('alias="e" link-type="exists"'))))),
      expected: otherTableFirst('entity/link-entity/filter/link-entity', 'all', 'exists', 'account', 'contact')
    },
    {
      name: 'a nested cross apply link at the end of an "any" link, a condition only before it',
      xml: account(openerLink('any', secondLink('', accountCondition) + nestedLink(CROSS))),
      expected: needsCondition(linkPath, 'any', true)
    },
    {
      name: 'below a subquery link, an "all" link with a cross apply link and no condition',
      xml: below('exists', allAccount(crossChild())), expected: needsCondition(belowPath, 'all', false, 'account')
    },
    {
      name: 'below a subquery link, a link in a filter of the second nested cross apply link',
      xml: below('exists', allAccount(childLink('alias="n"', accountCondition) + crossChild(filter(linkToContact)))),
      expected: linkInNestedFilter(belowPath)
    },
    {
      name: 'below a subquery link, an "exists" link to another table is still not the first one',
      xml: below('exists', allAccount(childLink('alias="m" link-type="exists"'))),
      expected: otherTableFirst(belowPath, 'all', 'exists', 'account', 'contact')
    },
    {
      name: 'an "any" link above does not lift the cross apply limits',
      xml: account(contactLink('', filter(allAccount(accountCondition + crossChild())))),
      expected: noCrossInAll('entity/link-entity/filter/link-entity')
    },
    {
      name: 'a condition on a nested link does not help a direct "not all" link with a cross apply link below it',
      xml: account(openerLink('not all', nestedLink('', accountCondition + childLink(`alias="m" link-type="${CROSS}"`)))),
      expected: needsCondition(linkPath, 'not all', true)
    },
  ],
  boundary: [
    ...['exists', 'in'].map(type => ({
      name: `a nested "${type}" link is a condition of the "all" link`,
      xml: account(openerLink('all', nestedLink('outer', childLink(`alias="m" link-type="${type}"`)))), expected: valid
    })),
    {
      name: 'a turned-off link is not the first nested one',
      xml: account(filter(openerLink('all', off(nestedLink()) + secondLink('', accountCondition)))), expected: valid
    },
    {
      name: 'a condition in a nested link is enough for "all" inside a filter',
      xml: account(filter(openerLink('all', nestedLink('', accountCondition)))), expected: valid
    },
    {
      name: 'a nested cross apply link with a condition on the "any" link',
      xml: account(openerLink('any', condition4Link + nestedLink('matchfirstrowusingcrossapply', accountCondition))), expected: valid
    },
  ]
};

export const STRUCTURE_RULES: RuleCases[] = [
  LINK_OWN_CONDITION,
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
        xml: account(filter(OTHER_FILTER_TYPES.map(type => contactLink(`link-type="${type}"`, conditionFor(type))).join(''))),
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
        xml: account(OTHER_FILTER_TYPES.map(type => contactLink(`link-type="${type}"`, attribute('name="fullname"') + conditionFor(type))).join('')),
        expected: {
          canExecute: false,
          errors: Object.fromEntries(OTHER_FILTER_TYPES.flatMap((_, index) =>
            Object.entries(notAllowed(`${numbered('entity/link-entity', index)}/attribute`, 'Attribute').errors)))
        }
      },
      ...['exists', 'in', 'matchfirstrowusingcrossapply'].map(type => ({
        name: `an attribute and an order in a link nested in "${type}"`,
        xml: account(subquery(type, contactLink('', attribute('name="fullname"') + order('attribute="fullname"')))),
        expected: insideSubquery(type,
          ['entity/link-entity/link-entity/attribute', 'Attribute'], ['entity/link-entity/link-entity/order', 'Order'])
      })),
      ...['exists', 'in', 'matchfirstrowusingcrossapply'].map(type => ({
        name: `an order in a direct "${type}" link`,
        xml: account(contactLink(`link-type="${type}"`, order('attribute="fullname"'))),
        expected: orderlessType('entity/link-entity/order', type)
      })),
      {
        name: 'an order in an "exists" link under an "inner" link',
        xml: account(childLink('', contactLink('link-type="exists"', order('attribute="fullname"')))),
        expected: orderlessType('entity/link-entity/link-entity/order', 'exists')
      },
      {
        name: 'an attribute in a cross apply link that has a nested link',
        xml: account(crossLink(attribute('name="fullname"') + accountLink())),
        expected: crossWithNestedLink(['entity/link-entity/attribute', 'Attribute'])
      },
      {
        name: 'All Attributes in a cross apply link that has a nested link',
        xml: account(crossLink('<all-attributes />' + accountLink('link-type="outer"'))),
        expected: crossWithNestedLink(['entity/link-entity/all-attributes', 'All Attributes'])
      },
      {
        name: 'a function in a cross apply link that has a nested link',
        xml: aggregateAccount(crossLink(attribute('name="fullname" alias="n" aggregate="count"') + accountLink())),
        expected: crossWithNestedLink(['entity/link-entity/attribute', 'Attribute'])
      },
      {
        name: 'All Attributes in a link nested in "exists"', xml: account(subquery('exists', contactLink('', '<all-attributes />'))),
        expected: insideSubquery('exists', ['entity/link-entity/link-entity/all-attributes', 'All Attributes'])
      },
      {
        name: 'a function on a column of a link nested in cross apply',
        xml: aggregateAccount(subquery('matchfirstrowusingcrossapply', contactLink('', attribute('name="fullname" alias="n" aggregate="count"')))),
        expected: insideSubquery('matchfirstrowusingcrossapply', ['entity/link-entity/link-entity/attribute', 'Attribute'])
      },
    ],
    boundary: [
      {
        name: 'the second level inside a subquery',
        xml: account(subquery('exists', childLink('', contactLink('', attribute('name="fullname"'))))),
        expected: insideSubquery('exists', ['entity/link-entity/link-entity/link-entity/attribute', 'Attribute'])
      },
      {
        name: 'an "exists" link inside cross apply is named by the link around it',
        xml: account(subquery('matchfirstrowusingcrossapply', contactLink('link-type="exists"', attribute('name="fullname"')))),
        expected: insideSubquery('matchfirstrowusingcrossapply', ['entity/link-entity/link-entity/attribute', 'Attribute'])
      },
      {
        name: 'the nearest subquery names the link',
        xml: account(subquery('exists', subquery('in', contactLink('', attribute('name="fullname"')), 'y'))),
        expected: insideSubquery('in', ['entity/link-entity/link-entity/link-entity/attribute', 'Attribute'])
      },
      {
        name: 'columns of direct "exists" and cross apply links are no error',
        xml: account(contactLink('link-type="exists"', attribute('name="fullname"'))
          + contactLink('link-type="matchfirstrowusingcrossapply"', attribute('name="fullname"'))),
        expected: valid
      },
      {
        name: 'a link nested in an "inner" link is in the main query',
        xml: account(childLink('link-type="inner"', contactLink('', attribute('name="fullname"') + order('attribute="fullname"')))),
        expected: valid
      },
      {
        name: 'a cross apply link under an "inner" link keeps its columns',
        xml: account(childLink('', contactLink('link-type="matchfirstrowusingcrossapply"', attribute('name="fullname"')))),
        expected: valid
      },
      {
        name: 'columns of a cross apply link next to a turned-off nested link',
        xml: account(crossLink(attribute('name="fullname"') + off(accountLink()))), expected: valid
      },
      {
        name: 'columns of a cross apply link with a link in its filter',
        xml: account(crossLink(attribute('name="fullname"')
          + filter(link('name="account" from="accountid" to="parentcustomerid" link-type="any"', filter(condition('attribute="name" operator="not-null"')))))),
        expected: valid
      },
      {
        name: 'an aggregate query runs All Attributes in a cross apply link that has a nested link',
        xml: aggregateAccount(crossLink('<all-attributes />' + accountLink())), expected: valid
      },
      {
        name: 'columns of an "inner" link that has a nested link',
        xml: account(contactLink('', attribute('name="fullname"') + accountLink())), expected: valid
      },
      {
        name: 'an aggregate query runs All Attributes in a link nested in "exists"',
        xml: aggregateAccount(subquery('exists', contactLink('', '<all-attributes />'))), expected: valid
      },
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
      ...SHARED_ALIAS_ACCEPTED,
    ],
    error: [
      ...SHARED_ALIAS_REJECTED,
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
        name: 'an alias that is the automatic name of a link without one', xml: account(contactLink() + contactLink('alias="Contact1"')),
        expected: automaticNameClash('Contact1', 'entity/link-entity', 'entity/link-entity[1]')
      },
      {
        name: 'the automatic name of a link counts the links before it, also the nested ones',
        xml: account(childLink('alias="a"', contactLink('alias="b"')) + contactLink() + contactLink('alias="contact3"')),
        expected: automaticNameClash('contact3', 'entity/link-entity[1]', 'entity/link-entity[2]')
      },
      {
        name: 'the automatic name of a link of type "in" in the main query',
        xml: account(contactLink('link-type="in"') + contactLink('alias="contact1"')),
        expected: automaticNameClash('contact1', 'entity/link-entity', 'entity/link-entity[1]')
      },
      {
        name: 'the alias of a link nested in a subquery against its own automatic name',
        xml: account(childLink('link-type="exists" alias="a"', contactLink() + contactLink('alias="contact2"'))),
        expected: automaticNameClash('contact2', 'entity/link-entity/link-entity', 'entity/link-entity/link-entity[1]')
      },
      {
        name: 'Group by and a function on columns of a cross apply link in an aggregate query',
        xml: aggregateAccount(crossLink(grouped('fullname') + attribute('name="creditlimit" alias="s" aggregate="sum"'))),
        expected: notInCrossApply(['entity/link-entity/attribute', 'groupby'], ['entity/link-entity/attribute[1]', 'aggregate \'sum\''])
      },
      ...['inner', 'outer'].map(type => ({
        name: `groupby="1" in a cross apply link under an "${type}" link`,
        xml: aggregateAccount(childLink(`link-type="${type}"`, crossLink(grouped('fullname', '1')))),
        expected: notInCrossApply(['entity/link-entity/link-entity/attribute', 'groupby'])
      })),
      ...['false', '0'].map(value => ({
        name: `a function next to groupby="${value}" on a column of a cross apply link`,
        xml: aggregateAccount(crossLink(attribute(`name="creditlimit" alias="s" groupby="${value}" aggregate="sum"`))),
        expected: notInCrossApply(['entity/link-entity/attribute', 'aggregate \'sum\''])
      })),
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
      ...['false', '0'].map(value => ({
        name: `groupby="${value}" is not grouping in a cross apply link`,
        xml: aggregateAccount(crossLink(attribute(`name="fullname" alias="n" groupby="${value}" aggregate="count"`))), expected: valid
      })),
      {
        name: 'a turned-off groupby column of a cross apply link',
        xml: aggregateAccount(crossLink(off(grouped('fullname')))), expected: valid
      },
      // Dataverse rejects these as well; the app only warns (see query-warnings.ts)
      ...['exists', 'in'].map(type => ({
        name: `groupby in a direct "${type}" link is only a warning`,
        xml: aggregateAccount(contactLink(`link-type="${type}"`, grouped('fullname'))), expected: valid
      })),
      {
        name: 'groupby on a column of an "inner" link', xml: aggregateAccount(contactLink('link-type="inner"', grouped('fullname'))),
        expected: valid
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
      {
        name: 'a turned-off link is not sent, so it is not counted',
        xml: account(off(contactLink()) + contactLink() + contactLink('alias="contact2"')), expected: valid
      },
      {
        name: 'the automatic name of a link in a filter is not taken in the main query',
        xml: account(contactLink('alias="contact2"') + filter(contactLink('link-type="any"'))), expected: valid
      },
      {
        name: 'a link in a subquery does not take a name of the main query',
        xml: account(childLink('link-type="exists" alias="a"', contactLink()) + contactLink('alias="contact2"')), expected: valid
      },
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

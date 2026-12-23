/**
 * `validate` against the validation the app runs today: the same query goes both ways and must give the same errors
 * in the same order, the same Execute list and the same state of Execute. Without an active environment, and with
 * one once every request is answered.
 */
import { TestBed } from '@angular/core/testing';
import { isConsequenceError } from '../services/attribute-services/validators/consequence-errors';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { EnvironmentName, ParityCase } from '../parity/case-types';
import {
  account, aggregateAccount, attribute, condition, contactLink, entityOf, filter, link, off, order, values, where
} from '../parity/cases/case-xml';
import { SCENARIOS } from '../parity/cases/checking-scenarios.cases';
import { CONDITION_RULES } from '../parity/cases/condition-rules.cases';
import { NAME_RULES } from '../parity/cases/metadata-rules.cases';
import { ROUND_TRIP_CASES } from '../parity/cases/round-trip.cases';
import { STRUCTURE_RULES } from '../parity/cases/structure-rules.cases';
import { VALUE_RULES } from '../parity/cases/value-rules.cases';
import { NODE_TYPES, NodeTag, canBeTurnedOff } from '../models/node-types';
import { NewDriver, Outcome, oldOutcomeOf, outcomeOf, treeOf } from '../services/tree-validation-testing';
import { OldValidationDriver } from '../services/old-validation-testing';
import { NO_METADATA } from './metadata';
import { IdSource, ModelAttribute, ModelNode, createNode } from './model-node';
import { render } from './render';
import { indexOf } from './tree-index';
import { setDisabled } from './tree-operations';
import { Validation, validate } from './validate';

type Query = [name: string, xml: string];

const casesOf = (group: string, cases: readonly ParityCase[]): Query[] => cases.map(({ name, xml }) => [`${group}: ${name}`, xml]);

const RULE_QUERIES: Query[] = [...STRUCTURE_RULES, ...VALUE_RULES, ...NAME_RULES, ...CONDITION_RULES]
  .flatMap(({ rule, valid, error, boundary }) => casesOf(rule, [...valid, ...error, ...boundary]));

const SCENARIO_QUERIES: Query[] = SCENARIOS.flatMap(({ topic, cases }) => casesOf(topic, cases));

const ROUND_TRIP_QUERIES: Query[] = ROUND_TRIP_CASES.flatMap(({ name, xml, expected }): Query[] =>
  expected ? [[name, xml], [`${name} (as rendered)`, expected]] : [[name, xml]]);

const aliased = (alias: string, extra = '', body = '') => contactLink(`alias="${alias}" ${extra}`, body);
const byEntity = (entityName: string) => condition(`entityname="${entityName}" attribute="fullname" operator="null"`);
const sorted = (attributes: string) => attribute(`name="name" groupby="true" ${attributes}`);

/** The cases above do not reach every branch of the rules. */
const MORE_QUERIES: Query[] = ([
  ['entityname in a link', account(aliased('c', '', filter(byEntity('c')) + order('entityname="c" attribute="fullname"')))],
  ['entityname of two links with one name', account(aliased('a') + aliased('b') + filter(byEntity('contact')))],
  ['entityname of two links without an alias', account(contactLink() + contactLink() + filter(byEntity('contact')))],
  ['entityname of the main entity and a link', account(link('name="account" from="a" to="b" alias="x"') + filter(byEntity('account')))],
  ['entityname of the main entity', account(filter(byEntity('account')) + order('entityname="account" attribute="name"'))],
  ['entityname of a filtering link', account(aliased('c', 'link-type="any"') + filter(byEntity('c')))],
  ['entityname of links an order cannot use', account(aliased('c', 'link-type="exists"') + aliased('d', 'link-type="in"')
    + aliased('e', 'link-type="matchfirstrowusingcrossapply"')
    + order('entityname="c" attribute="fullname"') + order('entityname="d" attribute="fullname"')
    + order('entityname="e" attribute="fullname"') + filter(byEntity('c') + byEntity('d') + byEntity('e')))],
  ['entityname of a turned-off link', account(off(aliased('c')) + off(contactLink()) + filter(byEntity('c') + byEntity('contact') + byEntity('z'))
    + order('entityname="c" attribute="fullname"'))],
  ['entityname of a name that an aliased turned-off link has', account(off(aliased('c')) + filter(byEntity('contact')))],
  ['entityname with another case and spaces', account(aliased('c') + filter(byEntity('C') + byEntity(' ')))],
  ['names of spaces', '<fetch><entity name=" "><attribute name=" " /><filter><condition attribute=" " operator="eq" value=" " />'
    + '<condition attribute="x" operator="eq" value="1" /></filter></entity></fetch>'],
  ['columns, From and To under an entity without a name', '<fetch><entity><attribute name="name" /><attribute name="" />'
    + '<order attribute="name" /><filter><condition attribute="name" operator="null" /></filter>'
    + '<link-entity name="contact" from="a" to="b"><link-entity from="a" to="b"><attribute name="x" /></link-entity></link-entity>'
    + '<link-entity from="" to=""><link-entity name="task" from="" to="" /></link-entity></entity></fetch>'],
  ['columns under an entity with an empty name', '<fetch><entity name=""><attribute name="name" />'
    + '<link-entity name="" from="a" to="b"><order attribute="x" /></link-entity></entity></fetch>'],
  ['aggregate orders', aggregateAccount(sorted('alias="g"') + off(sorted('alias="o"')) + attribute('name="x" alias="f" aggregate="sum"')
    + attribute('name="y" alias="none"')
    + order('alias="g"') + order('alias="G"') + order('alias="f"') + order('alias="o"') + order('alias="none"') + order('alias="z"')
    + off(order('alias="g"')) + off(order('alias="f"')) + order('entityname="nothing" alias="g"') + order('entityname=" " alias="f"'))],
  ['aggregate orders by entityname', aggregateAccount(aliased('c', '', sorted('alias="g"')) + order('entityname="c" alias="g"')
    + order('entityname="c" alias="g"') + order('entityname="c" alias="z"') + order('alias="g"'))],
  ['a turned-off branch with its own repeats', aggregateAccount(off(aliased('c', '', sorted('alias="g"') + order('alias="g"') + order('alias="g"'))))],
  ['aliases that collide', account(aliased('c') + aliased('C') + attribute('name="name"') + attribute('name="other" alias="NAME"')
    + attribute('name="twice"') + attribute('name="twice"'))],
  ['columns of a cross apply link', account(attribute('name="fullname"') + aliased('m', 'link-type="matchfirstrowusingcrossapply"',
    attribute('name="fullname"') + attribute('name="x" alias="y"')))],
  ['a counted column of a cross apply link', aggregateAccount(aliased('m', 'link-type="MatchFirstRowUsingCrossApply"',
    attribute('name="x" alias="y" aggregate="count"') + attribute('name="z" alias="w" aggregate="sum"')))],
  ['columns in a filtering link without a name', account('<link-entity link-type="any"><attribute name="x" /><all-attributes />'
    + '<order attribute="x" /></link-entity>')],
  ['link types at every place', account(contactLink('link-type="sideways"') + contactLink('link-type=" any "', contactLink('link-type="all"'))
    + filter(contactLink() + contactLink('link-type="outer"') + contactLink('link-type="not any"')))],
  ['operators in capitals and with spaces', where(condition('attribute="x" operator="IN"')
    + condition('attribute="x" operator="Between"', values('1')) + condition('attribute="x" operator=" eq " value="1"')
    + condition('attribute="x" operator="EQ" valueof=""') + condition('attribute="x" operator="LIKE" valueof="y"')
    + condition('attribute="x" operator="Null" valueof="y"') + condition('valueof="y"') + condition('operator="like"', values('1')))]
] as Query[]);

const POOLED_NAMES = ['account', 'contact', 'task', 'c', 'name', '', ' '];

const RANDOM_NAMES: RandomNames = {
  seed: 242,
  entities: POOLED_NAMES,
  texts: ['', ' ', 'a', 'A', 'c', 'account', 'contact', 'name', '1', '0', '5001', '-1', 'true', 'false', 'x y', '1.5', 'a.b', 'account.name'],
  pools: {
    name: POOLED_NAMES,
    entityname: ['', ' ', 'a', 'A', 'c', 'account', 'contact', 'task', 'gone'],
    attribute: POOLED_NAMES,
    alias: ['', ' ', 'a', 'A', 'c', 'name', 'contact', '1a', 'a.b', 'x-y'],
    operator: ['', 'eq', 'EQ', 'ne', 'in', 'not-in', 'between', 'not-between', 'like', 'null', 'not-null', 'contain-values', 'neq', 'nonsense', ' eq '],
    aggregate: ['', 'true', 'false', '1', 'count', 'countcolumn', 'sum', 'total', ' '],
    'link-type': ['', ' ', 'inner', 'outer', 'any', 'not any', 'all', 'not all', 'exists', 'in', 'matchfirstrowusingcrossapply', 'sideways', ' any '],
    type: ['', 'and', 'or', 'AND', 'xor'],
    dategrouping: ['', 'day', 'month', 'decade'],
    top: ['', '1', '5000', '5001', '0', 'x']
  },
  often: []
};

/** Columns of the made-up tables of parity/dataverse-schemas.ts, one of each type, and a few that are not there. */
const COLUMNS = [
  'accountid', 'name', 'description', 'numberofemployees', 'versionnumber', 'revenue', 'exchangerate', 'address1_latitude',
  'donotemail', 'industrycode', 'statecode', 'statuscode', 'tags', 'entityimage', 'createdon', 'primarycontactid',
  'parentaccountid', 'ownerid', 'contactid', 'fullname', 'parentcustomerid', 'legacycode', 'nosuch', 'Name', ' name ', ''
];
const TABLES = ['account', 'account', 'account', 'contact', 'contact', 'emptytable', 'nosuch', 'Account', ''];
const VALUE_TEXTS = [
  '', ' ', 'abc', '0', '1', '-1', '101', '1.5', '1e3', '99999999999', 'true', 'yes', '2024-01-31', '2024-02-30', '1700-01-01',
  '00000000-0000-0000-0000-000000000001', '{00000000000000000000000000000001}', ' 5 '
];
const COLUMN_REFERENCES = [
  ...COLUMNS, 'a.fullname', 'a.name', 'c.createdon', 'c.nosuch', 'c.accountid', 'account.name', 'account.numberofemployees',
  'contact.fullname', 'gone.name', 'a.', '.name', 'emptytable.name'
];

const SCHEMA_NAMES: RandomNames = {
  seed: 243,
  entities: TABLES,
  texts: VALUE_TEXTS,
  pools: {
    ...RANDOM_NAMES.pools,
    // `name` of a link-entity and of a column is one pool
    name: [...TABLES, ...COLUMNS, ...TABLES, ...TABLES],
    attribute: COLUMNS,
    from: COLUMNS,
    to: COLUMNS,
    valueof: COLUMN_REFERENCES,
    alias: ['', 'a', 'c', 'contact', 'account', 'accountid', 'fullname', '1a'],
    entityname: ['', '', 'a', 'c', 'account', 'contact', 'gone'],
    operator: [
      'eq', 'eq', 'eq', 'ne', 'gt', 'EQ', ' eq ', 'in', 'not-in', 'between', 'like', 'null', 'under', 'eq-or-above', 'UNDER',
      'on', 'last-x-days', 'in-fiscal-year', 'in-fiscal-period-and-year', 'last-x-fiscal-years', 'contain-values', 'eq-userid', 'nonsense', ''
    ],
    aggregate: ['', 'sum', 'avg', 'min', 'max', 'count', 'countcolumn'],
    groupby: ['', 'true', '1', 'false'],
    top: ['', '1'],
    distinct: ['', 'true', 'false'],
    descending: ['true', 'false']
  },
  often: ['name', 'attribute', 'operator', 'value', 'from', 'to', 'alias']
};

const PRODUCED = new Set<NodeTag>(['fetch', 'entity', 'value']);

interface RandomNames {
  seed: number;
  /** The names of the entity of the query. */
  entities: readonly string[];
  /** The values of an attribute by its name. The others take one of `texts`. */
  pools: Record<string, readonly string[]>;
  texts: readonly string[];
  /** The attributes a node gets more often than the others. */
  often: readonly string[];
}

/** The same queries on every run: a small generator with a fixed seed. */
function randomQueries(count: number, names: RandomNames): Query[] {
  let seed = names.seed;
  const random = (below: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const oneOf = <T>(items: readonly T[]): T => items[random(items.length)];

  const { entities, pools, texts, often } = names;
  const newId: IdSource = (() => {
    let last = 0;
    return () => `r${++last}`;
  })();

  const attributesOf = (tag: NodeTag): ModelAttribute[] => NODE_TYPES[tag].attributes
    .filter(({ name, validators, text }) => text || validators || ['aggregate', 'returntotalrecordcount', 'distinct', 'value', 'valueof', 'alias', 'attribute'].includes(name))
    .filter(({ name, text }) => text || random(100) < (often.includes(name) ? 85 : 45))
    .map(({ name }) => ({ name, value: oneOf(pools[name] ?? texts) }));

  const nodeOf = (tag: NodeTag, depth: number): ModelNode => {
    const allowed = NODE_TYPES[tag].children.filter(child => !PRODUCED.has(child) || child === 'value');
    const children = depth < 4 && allowed.length ? Array.from({ length: random(depth < 2 ? 5 : 3) }, () => nodeOf(oneOf(allowed), depth + 1)) : [];
    return createNode(newId(), tag, {
      attributes: attributesOf(tag),
      children,
      disabled: canBeTurnedOff(tag) && random(100) < 10
    });
  };

  return Array.from({ length: count }, (_, number): Query => {
    const entity = createNode(newId(), 'entity', { ...nodeOf('entity', 1), attributes: random(10) ? [{ name: 'name', value: oneOf(entities) }] : [] });
    const attributes = attributesOf('fetch').filter(({ name }) => name !== 'aggregate');
    if (random(2)) attributes.push({ name: 'aggregate', value: 'true' });
    return [`random query ${number}`, render(createNode(newId(), 'fetch', { attributes, children: [entity] })).text];
  });
}

/** The cases above do not reach every branch of the rules that read metadata. */
const METADATA_QUERIES: Query[] = ([
  ['columns a join does not support or find', account(link('name="account" from="entityimage" to="nosuch"')
    + link('name="contact" from="nosuch" to="entityimage"') + link('name="emptytable" from="name" to="name"'))],
  ['a table without columns', entityOf('emptytable', attribute('name="name"') + order('attribute="name"')
    + filter(condition('attribute="name" operator="eq" value="x"')) + link('name="account" from="name" to="name"'))],
  ['aggregates on columns of the wrong type', aggregateAccount(attribute('name="name" alias="a" aggregate="sum"')
    + attribute('name="name" alias="b" aggregate="avg"') + attribute('name="name" alias="c" aggregate="min"')
    + attribute('name="name" alias="d" aggregate="max"') + attribute('name="tags" alias="e" groupby="true"')
    + attribute('name="createdon" alias="f" groupby="true"') + attribute('name="createdon" alias="g" groupby="true" dategrouping="day"')
    + attribute('name="createdon" alias="h" aggregate="min"') + attribute('name=" revenue " alias="i" aggregate="sum"'))],
  ['orders by columns', account(order('attribute="tags"') + order('attribute="name"') + order('attribute=" tags "')
    + link('name="account" from="name" to="name" alias="c"') + order('entityname="c" attribute="tags"'))],
  ['values of each kind', where([
    ['numberofemployees', 'eq'], ['revenue', 'eq'], ['address1_latitude', 'eq'], ['accountid', 'eq'], ['donotemail', 'eq'],
    ['industrycode', 'eq'], ['createdon', 'on'], ['createdon', 'eq'], ['createdon', 'last-x-days'], ['createdon', 'last-x-fiscal-years'],
    ['createdon', 'in-fiscal-year']
  ].map(([column, operator]) => condition(`attribute="${column}" operator="${operator}" value="abc"`)).join('')
    + condition('attribute="numberofemployees" operator="in"', values('1', 'a', '', 'b'))
    + condition('attribute="numberofemployees" operator="IN" value="c"', values('a'))
    + condition('attribute="createdon" operator="between"', values('2024-01-31', 'later'))
    + condition('attribute="numberofemployees" operator="eq" value="abc" valueof=""')
    + condition('attribute="numberofemployees" operator="eq" value="abc" valueof="revenue"'))],
  ['hierarchy operators', where(['accountid', 'name', 'primarycontactid', 'nosuch']
    .map(column => condition(`attribute="${column}" operator="under" value="00000000-0000-0000-0000-000000000001"`)).join(''))],
  ['a hierarchy operator on a table without keys', entityOf('contact',
    filter(condition('attribute="contactid" operator="above" value="00000000-0000-0000-0000-000000000001"')))],
  ['columns compared', account(aliased('c') + link('name="account" from="name" to="name"')
    + link('name="nosuch" from="a" to="b" alias="bad"') + filter(
      ['name', 'c.fullname', 'account.name', 'revenue', 'c.createdon', 'nosuch', 'c.nosuch', 'account.nosuch', 'contact.fullname',
        'x.name', 'bad.name', 'c.', 'revenue '].map(reference => condition(`attribute="name" operator="eq" valueof="${reference}"`)).join('')
      + condition('attribute="nosuch" operator="eq" valueof="name"') + condition('entityname="c" attribute="fullname" operator="eq" valueof="name"')
      + condition('entityname="bad" attribute="fullname" operator="eq" valueof="name"')))],
  ['columns compared inside links', account(aliased('c', '', contactLink('alias="d"', filter(
    ['c.fullname', 'd.fullname', 'e.fullname', 'account.name', 'contact.fullname']
      .map(reference => condition(`attribute="fullname" operator="eq" valueof="${reference}"`)).join(''))))
    + contactLink('alias="e"') + off(contactLink('alias="t"', filter(condition('attribute="fullname" operator="eq" valueof="t.fullname"'))))
    + filter(condition('attribute="name" operator="eq" valueof="t.fullname"') + condition('attribute="name" operator="eq" valueof="d.fullname"')))],
  ['the primary key in a cross apply link', account(aliased('m', 'link-type="matchfirstrowusingcrossapply"',
    attribute('name="accountid"') + attribute('name="fullname"')))],
  ['the primary key of an entity name with spaces', entityOf(' account ', aliased('m', 'link-type="matchfirstrowusingcrossapply"',
    attribute('name="accountid"')))],
  ['the primary key in a distinct query', '<fetch distinct="true"><entity name="account">'
    + aliased('m', 'link-type="matchfirstrowusingcrossapply"', attribute('name="accountid"')) + '</entity></fetch>']
] as Query[]);

/** The query as it is, then once with each of its nodes turned off. */
function withNodesTurnedOff([name, xml]: Query): Query[] {
  const tree = treeOf(name, xml);
  const variants = indexOf(tree).nodes
    .filter(node => canBeTurnedOff(node.tag) && !node.disabled)
    .map((node, number): Query => [`${name}, <${node.tag}> ${number} turned off`, render(setDisabled(tree, node.id, true)).text]);

  return [[name, xml], ...variants];
}

/** The outcome without an environment, where no list is ever asked for. */
function pureOutcome(name: string, xml: string): Outcome {
  const tree = treeOf(name, xml);
  const validation = validate(tree, NO_METADATA);

  expect(validation.needs, name).toEqual([]);
  expectKnownKinds(name, validation);
  return outcomeOf(tree, validation);
}

function expectKnownKinds(name: string, { problems }: Validation): void {
  for (const problem of problems) {
    expect(!!problem.consequence, `${name}: ${problem.message}`).toBe(isConsequenceError(problem.message));
    expect(problem.kind, name).toBe('error');
  }
}

/** Stops at the first few differences: more say nothing new. */
function compare(queries: Query[], old: Outcome[], current: (name: string, xml: string) => Outcome): void {
  let different = 0;

  for (const [number, [name, xml]] of queries.entries()) {
    const outcome = current(name, xml);
    if (JSON.stringify(outcome) !== JSON.stringify(old[number])) {
      expect.soft(outcome, `${name}\n${xml}`).toEqual(old[number]);
      if (++different === 5) break;
    }
  }
}

/** One builder loads all of them. With an environment, each side has its own TestBed and so its own requests. */
function expectSameOutcome(queries: Query[], environment: EnvironmentName = 'none'): void {
  const driver = OldValidationDriver.start({ environment });
  const old = queries.map(([name, xml]) => {
    expect(driver.load(xml).errors, name).toEqual([]);
    return oldOutcomeOf(driver);
  });

  if (environment === 'none') {
    compare(queries, old, pureOutcome);
    return;
  }

  TestBed.resetTestingModule();
  const current = NewDriver.start({ environment });
  compare(queries, old, (name, xml) => {
    current.load(xml);
    expect(current.result().needs, name).toEqual([]);
    expectKnownKinds(name, current.result());
    return current.outcome();
  });
}

const TIMEOUT = 300_000;

const SETS: [string, Query[]][] = [
  ['the rule cases', RULE_QUERIES],
  ['the scenario cases', SCENARIO_QUERIES],
  ['the round trip cases', ROUND_TRIP_QUERIES],
  ['queries for the other branches', MORE_QUERIES],
  ['queries for the branches that read metadata', METADATA_QUERIES]
];

describe('validate against the validation of the app', () => {
  for (const [name, queries] of SETS) {
    it(`says the same about ${name}, also with each node turned off`, () => {
      expectSameOutcome(queries.flatMap(withNodesTurnedOff));
    }, TIMEOUT);
  }

  it('says the same about a generated query, also with each node turned off', () => {
    expectSameOutcome(withNodesTurnedOff(['50 nodes', generateFetchXml(50).text]));
  }, TIMEOUT);

  for (const size of [200, 1000]) {
    it(`says the same about a generated query of ${size} nodes`, () => {
      expectSameOutcome([[`${size} nodes`, generateFetchXml(size).text]]);
    }, TIMEOUT);
  }

  it('says the same about random queries', () => {
    expectSameOutcome(randomQueries(1500, RANDOM_NAMES));
  }, TIMEOUT);

  for (const environment of ['main', 'other'] as const) {
    describe(`with the environment '${environment}' and every request answered`, () => {
      for (const [name, queries] of SETS) {
        it(`says the same about ${name}, also with each node turned off`, () => {
          expectSameOutcome(queries.flatMap(withNodesTurnedOff), environment);
        }, TIMEOUT);
      }

      it('says the same about generated queries', () => {
        expectSameOutcome([
          ...withNodesTurnedOff(['50 nodes', generateFetchXml(50).text]),
          ['200 nodes', generateFetchXml(200).text],
          ['1000 nodes', generateFetchXml(1000).text]
        ], environment);
      }, TIMEOUT);

      it('says the same about random queries with the names of the tables', () => {
        expectSameOutcome(randomQueries(1500, SCHEMA_NAMES), environment);
      }, TIMEOUT);
    });
  }

  // A text nothing produces is a text nothing compares
  it('compares every text the rules can give without an environment', () => {
    const said = new Set(SETS.flatMap(([, queries]) => queries)
      .flatMap(withNodesTurnedOff)
      .flatMap(([name, xml]) => validate(treeOf(name, xml), NO_METADATA).problems.map(problem => problem.message)));
    const texts = [
      /^Entity node is required$/, /^Entity name is required\.$/, /^Entity name is required$/, /^Attribute 'name' is required\.$/,
      /^Alias attribute is required/, /^Alias is required/, /^Alias must start/, /^Please enter an attribute name$/,
      /^Please setup a parent entity$/, /^Parent entity is not valid$/, /^Link entity name is not valid$/,
      /^The entity of this column is not valid$/, /^Link entity name is required$/,
      /^Use either Group by or a function/, /^Choose Group by or a function/,
      /^Attribute 'attribute' is required/, /needs exactly two values/, /needs at least one value/, /takes one value/,
      /needs a column to compare with/, /needs a value/, /^Only Equal/,
      /^Sorting by the alias/, /^Order needs an attribute/, /^An aggregate query sorts by an alias/, /^Choose an alias to sort by/,
      /^No attribute with Group by/, /already used in another order/,
      /already used by another entity/, /^The column name/, /does not accept an alias on its columns/,
      /^A link inside a filter needs a type/, /does not work inside a filter/, /does not work under another/,
      /^\w[\w ]* is not allowed here: the link to/, /is not allowed here: this link/, /^Top can't/,
      /is turned off\. Turn it on/, /^An order inside a link-entity/, /^A condition inside a link-entity/,
      /^No link-entity with alias or name/, /^More than one link-entity is named/, /is the name of the main entity and of a link-entity/,
      /is not a valid aggregate function name/, /^Dataverse does not support the operator/, /is not a valid condition operator/,
      /^Turn on Aggregate on the Fetch node to use an aggregate function/, /^Turn on Aggregate on the Fetch node to use Group by/,
      /is not a valid date grouping name/, /^The value must be a boolean/,
      /^Must be a whole number from 1 to 5000/, /^Must be a whole number of 1 or more/,
      /^Invalid link type/, /^Invalid filter type/
    ];

    expect(texts.filter(text => ![...said].some(message => text.test(message)))).toEqual([]);
  }, TIMEOUT);

  it('compares every text the rules can give with loaded metadata', () => {
    const current = NewDriver.start();
    const said = new Set([...SETS.flatMap(([, queries]) => queries), ...randomQueries(1500, SCHEMA_NAMES)].flatMap(([, xml]) => {
      current.load(xml);
      return current.result().problems.map(problem => problem.message);
    }));
    const texts = [
      /^Entity '.*' not found\.$/, /is not a valid attribute\.$/, /^No columns loaded$/,
      /^'\w+' is not a column of \w+\.$/, /does not support joins on its type/,
      /^Sum works only on number columns/, /^Average works only on number columns/,
      /^Minimum works only on number and date columns/, /^Maximum works only on number and date columns/,
      /^Dataverse cannot group by the multi-select/, /^Choose a date grouping/, /^Dataverse cannot sort by the multi-select/,
      /is not a whole number\.$/, /is not a number\.$/, /is not a valid GUID\.$/, /is not a Boolean/, /is not the number of an option/,
      /is not a valid date\.$/, /is not a whole number of 1 or more\.$/, /is not a whole number from 1 to 100\.$/,
      /is not a valid fiscal year\.$/,
      /works only on the primary key of a table with a hierarchy/,
      /cannot be reached from inside this link-entity/, /^No link-entity with alias '[^']*'\.$/, /Give the link-entity an alias/,
      /is not a column of \w+ \(\w+\)\.$/, /Compare columns of the same type/,
      /is the primary key of the main entity/
    ];

    expect(texts.filter(text => ![...said].some(message => text.test(message)))).toEqual([]);
  }, TIMEOUT);
});

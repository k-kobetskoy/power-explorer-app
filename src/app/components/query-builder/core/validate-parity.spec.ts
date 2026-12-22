/**
 * `validate` against the validation the app runs today, without an active environment: the same query goes both
 * ways and must give the same errors in the same order, the same Execute list and the same state of Execute.
 */
import { isConsequenceError } from '../services/attribute-services/validators/consequence-errors';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { BuilderDriver } from '../parity/builder-driver';
import { ErrorsByNode, ParityCase, QUERY, ReportedError } from '../parity/case-types';
import {
  account, aggregateAccount, attribute, condition, contactLink, filter, link, off, order, values, where
} from '../parity/cases/case-xml';
import { SCENARIOS } from '../parity/cases/checking-scenarios.cases';
import { CONDITION_RULES } from '../parity/cases/condition-rules.cases';
import { NAME_RULES } from '../parity/cases/metadata-rules.cases';
import { ROUND_TRIP_CASES } from '../parity/cases/round-trip.cases';
import { STRUCTURE_RULES } from '../parity/cases/structure-rules.cases';
import { VALUE_RULES } from '../parity/cases/value-rules.cases';
import { NODE_TYPES, NodeTag, canBeTurnedOff } from '../models/node-types';
import { NO_METADATA } from './metadata';
import { IdSource, ModelAttribute, ModelNode, createNode } from './model-node';
import { parse } from './parse';
import { render } from './render';
import { indexOf } from './tree-index';
import { setDisabled } from './tree-operations';
import { Problem, validate } from './validate';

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

const PRODUCED = new Set<NodeTag>(['fetch', 'entity', 'value']);

/** The same queries on every run: a small generator with a fixed seed. */
function randomQueries(count: number): Query[] {
  let seed = 242;
  const random = (below: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const oneOf = <T>(items: readonly T[]): T => items[random(items.length)];

  const names = ['account', 'contact', 'task', 'c', 'name', '', ' '];
  const texts = ['', ' ', 'a', 'A', 'c', 'account', 'contact', 'name', '1', '0', '5001', '-1', 'true', 'false', 'x y', '1.5', 'a.b', 'account.name'];
  const pools: Record<string, readonly string[]> = {
    name: names,
    entityname: ['', ' ', 'a', 'A', 'c', 'account', 'contact', 'task', 'gone'],
    attribute: names,
    alias: ['', ' ', 'a', 'A', 'c', 'name', 'contact', '1a', 'a.b', 'x-y'],
    operator: ['', 'eq', 'EQ', 'ne', 'in', 'not-in', 'between', 'not-between', 'like', 'null', 'not-null', 'contain-values', 'neq', 'nonsense', ' eq '],
    aggregate: ['', 'true', 'false', '1', 'count', 'countcolumn', 'sum', 'total', ' '],
    'link-type': ['', ' ', 'inner', 'outer', 'any', 'not any', 'all', 'not all', 'exists', 'in', 'matchfirstrowusingcrossapply', 'sideways', ' any '],
    type: ['', 'and', 'or', 'AND', 'xor'],
    dategrouping: ['', 'day', 'month', 'decade'],
    top: ['', '1', '5000', '5001', '0', 'x']
  };
  const newId: IdSource = (() => {
    let last = 0;
    return () => `r${++last}`;
  })();

  const attributesOf = (tag: NodeTag): ModelAttribute[] => NODE_TYPES[tag].attributes
    .filter(({ name, validators, text }) => text || validators || ['aggregate', 'returntotalrecordcount', 'distinct', 'value', 'valueof', 'alias', 'attribute'].includes(name))
    .filter(({ text }) => text || random(100) < 45)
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
    const entity = createNode(newId(), 'entity', { ...nodeOf('entity', 1), attributes: random(10) ? [{ name: 'name', value: oneOf(names) }] : [] });
    const attributes = attributesOf('fetch').filter(({ name }) => name !== 'aggregate');
    if (random(2)) attributes.push({ name: 'aggregate', value: 'true' });
    return [`random query ${number}`, render(createNode(newId(), 'fetch', { attributes, children: [entity] })).text];
  });
}

interface Outcome {
  errors: [string, ReportedError[]][];
  executeErrors: [string, ReportedError[]][];
  checking: string[];
  canExecute: boolean;
}

const ids = (): IdSource => {
  let last = 0;
  return () => `n${++last}`;
};

function treeOf(name: string, xml: string): ModelNode {
  const parsed = parse(xml, { newId: ids() });
  if ('errors' in parsed) {
    throw new Error(`${name}: ${parsed.errors.map(error => error.message).join(' ')}`);
  }
  return parsed.tree;
}

/** Nodes by their place, as the parity driver names them. */
function pathsOf(tree: ModelNode): Map<string, string> {
  const { nodes, parentOf } = indexOf(tree);
  const paths = new Map<string, string>();
  const siblings = new Map<string, number>();

  for (const node of nodes) {
    const parent = parentOf.get(node.id);
    if (!parent) {
      paths.set(node.id, node.tag);
      continue;
    }
    const path = `${parentOf.has(parent.id) ? `${paths.get(parent.id)}/` : ''}${node.tag}`;
    const number = siblings.get(path) ?? 0;
    siblings.set(path, number + 1);
    paths.set(node.id, number ? `${path}[${number}]` : path);
  }

  return paths;
}

function oldOutcome(driver: BuilderDriver, name: string, xml: string): Outcome {
  expect(driver.load(xml).errors, name).toEqual([]);
  const entries = (errors: ErrorsByNode) => Object.entries(errors);

  return {
    errors: entries(driver.errors()),
    executeErrors: entries(driver.executeErrors()),
    checking: driver.checking(),
    canExecute: driver.canExecute()
  };
}

function newOutcome(name: string, xml: string): Outcome {
  const tree = treeOf(name, xml);
  const paths = pathsOf(tree);
  const { problems, checking, needs } = validate(tree, NO_METADATA);

  const byNode = (listed: readonly Problem[]): [string, ReportedError[]][] => {
    const groups = new Map<string, ReportedError[]>();
    for (const { nodeId, field, message, afterLeave, remedy } of listed) {
      const path = nodeId === null ? QUERY : paths.get(nodeId)!;
      const group = groups.get(path) ?? [];
      group.push({ message, ...(field && { field }), ...(afterLeave && { afterLeave }), ...(remedy && { remedy }) });
      groups.set(path, group);
    }
    return [...groups];
  };

  expect(needs, name).toEqual([]);
  for (const problem of problems) {
    expect(!!problem.consequence, `${name}: ${problem.message}`).toBe(isConsequenceError(problem.message));
    expect(problem.kind, name).toBe('error');
  }

  return {
    errors: byNode(problems),
    executeErrors: byNode(problems.filter(problem => !problem.off && !problem.consequence)),
    checking: checking.map(({ nodeId }) => paths.get(nodeId)!),
    canExecute: problems.every(problem => problem.off) && checking.length === 0
  };
}

/** The query as it is, then once with each of its nodes turned off. */
function withNodesTurnedOff([name, xml]: Query): Query[] {
  const tree = treeOf(name, xml);
  const variants = indexOf(tree).nodes
    .filter(node => canBeTurnedOff(node.tag) && !node.disabled)
    .map((node, number): Query => [`${name}, <${node.tag}> ${number} turned off`, render(setDisabled(tree, node.id, true)).text]);

  return [[name, xml], ...variants];
}

/** One builder loads all of them. Stops at the first few differences: more say nothing new. */
function expectSameOutcome(queries: Query[]): void {
  const driver = BuilderDriver.start({ environment: 'none' });
  let different = 0;

  for (const [name, xml] of queries) {
    const old = oldOutcome(driver, name, xml);
    const current = newOutcome(name, xml);
    if (JSON.stringify(current) !== JSON.stringify(old)) {
      expect.soft(current, `${name}\n${xml}`).toEqual(old);
      if (++different === 5) break;
    }
  }
}

const TIMEOUT = 300_000;

describe('validate against the validation of the app', () => {
  const sets: [string, Query[]][] = [
    ['the rule cases', RULE_QUERIES],
    ['the scenario cases', SCENARIO_QUERIES],
    ['the round trip cases', ROUND_TRIP_QUERIES],
    ['queries for the other branches', MORE_QUERIES]
  ];

  for (const [name, queries] of sets) {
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
    expectSameOutcome(randomQueries(1500));
  }, TIMEOUT);

  // A text nothing produces is a text nothing compares
  it('compares every text the rules can give without an environment', () => {
    const said = new Set([...RULE_QUERIES, ...SCENARIO_QUERIES, ...ROUND_TRIP_QUERIES, ...MORE_QUERIES]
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
});

import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ATTRIBUTE_RULES } from '../core/attribute-rules';
import { createNode } from '../core/model-node';
import { NODE_RULES } from '../core/node-rules';
import { Validation } from '../core/validate';
import { AttributeData } from '../models/constants/attribute-data';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { QueryNodeData } from '../models/constants/query-node-data';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { NodeAttribute } from '../models/node-attribute';
import { QueryChecksService } from '../services/query-checks.service';
import { TreeValidationService } from '../services/tree-validation.service';
import { BuilderDriver } from './builder-driver';
import { ErrorsByNode, Expectation, ExpectedError, ParityCase, ReportedError } from './case-types';
import { account, aggregateAccount, at, attribute, condition, contactLink, entityOf, filter, link, order, where } from './cases/case-xml';
import { MOVED_TREE_RULES } from './cases/moved-tree-rules.cases';
import { entitySetName } from '../services/query-model-testing';
import { NodeTreeService } from '../services/node-tree.service';
import { NODE_TYPES } from '../models/node-types';
import { TestQuery, testQuery } from '../services/query-testing';

/** What Execute lists, when the case does not say: not the consequence errors and not the turned-off nodes. */
function listedByExecute(errors: ErrorsByNode<ExpectedError>): ErrorsByNode {
  return Object.fromEntries(Object.entries(errors)
    .map(([path, ofNode]) => [path, ofNode.filter(error => !error.consequence && !error.off).map(reported)] as const)
    .filter(([, ofNode]) => ofNode.length > 0));
}

function reported(expected: ExpectedError): ReportedError {
  const error = { ...expected };
  delete error.consequence;
  delete error.off;
  return error;
}

function inAnyOrder(errors: ErrorsByNode): ErrorsByNode {
  const key = (error: ReportedError) => `${error.field ?? ''} ${error.message}`;
  return Object.fromEntries(Object.entries(errors)
    .map(([path, ofNode]) => [path, [...ofNode].sort((a, b) => key(a).localeCompare(key(b)))]));
}

function expectState(driver: BuilderDriver, expected: Expectation, step: string): void {
  const errors = expected.errors ?? {};
  const actual = {
    errors: inAnyOrder(driver.errors()),
    executeErrors: inAnyOrder(driver.executeErrors()),
    checking: driver.checking(),
    canExecute: driver.canExecute(),
  };
  const requests = driver.takeRequests();

  expect.soft(actual, step).toEqual({
    errors: inAnyOrder(Object.fromEntries(Object.entries(errors).map(([path, ofNode]) => [path, ofNode.map(reported)]))),
    executeErrors: inAnyOrder(expected.executeErrors ?? listedByExecute(errors)),
    checking: [...expected.checking ?? []].sort(),
    canExecute: expected.canExecute,
  });
  if (expected.requests) {
    expect.soft(requests, `requests ${step}`).toEqual([...expected.requests].sort());
  }
}

function run({ xml, environment, server, expected, then = [] }: ParityCase): void {
  const driver = BuilderDriver.start({ environment, server });

  expect(driver.load(xml).errors).toEqual([]);
  expectState(driver, expected, 'after Parse');

  then.forEach((step, index) => {
    driver.apply(step.event);
    expectState(driver, step.expected, `after step ${index + 1}: ${JSON.stringify(step.event)}`);
  });
}

function loaded(xml: string): BuilderDriver {
  const driver = BuilderDriver.start();
  expect(driver.load(xml).errors).toEqual([]);
  driver.takeRequests();
  return driver;
}

/** Writes to the query as a form does, and answers the requests that follow. */
function edit<T>(driver: BuilderDriver, change: (nodeTree: TestQuery) => T): T {
  const result = change(testQuery());
  driver.settle();
  return result;
}

const valid: Expectation = { canExecute: true };
const invalid = (path: string, ...errors: ExpectedError[]): Expectation => ({ canExecute: false, errors: { [path]: errors } });

describe('Rules moved from the validator specs', () => {
  for (const { topic, cases } of MOVED_TREE_RULES) {
    describe(topic, () => {
      for (const parityCase of cases) {
        it(parityCase.name, () => run(parityCase));
      }
    });
  }

  describe('after an edit of the query', () => {
    it('drops the error of a link-entity without a name once it has one', () => {
      const driver = loaded(account());

      const added = edit(driver, nodeTree => nodeTree.addNode(QueryNodeData.Link.NodeName, driver.node('entity')));
      expectState(driver, invalid('entity/link-entity', at('name', 'Entity name is required.')), 'without a name');

      edit(driver, () => added.setAttribute(AttributeData.Link.Entity, 'contact'));
      expectState(driver, valid, 'with a name');
    });

    it('checks an attribute that the node gets later', () => {
      const driver = loaded(account(link('name="contact"')));
      expectState(driver, valid, 'before');

      edit(driver, () => driver.node('entity/link-entity').setAttribute(AttributeData.Link.From, 'nope'));

      expectState(driver, invalid('entity/link-entity', at('from', '\'nope\' is not a column of contact.')), 'after');
    });

    it('follows the link-type of a parsed link-entity', () => {
      const driver = loaded(account(contactLink('link-type="innr"')));
      const wrong = invalid('entity/link-entity', at('link-type', 'Invalid link type.'));
      const write = (type: string) => edit(driver, () => driver.node('entity/link-entity').setAttribute(AttributeData.Link.Type, type));
      expectState(driver, wrong, 'after Parse');

      for (const type of ['inner', 'in']) {
        write(type);
        expectState(driver, valid, type);
      }
      write('oute');
      expectState(driver, wrong, 'oute');
    });

    it('checks the link-type of an added link-entity like a parsed one', () => {
      const driver = loaded(account());

      edit(driver, nodeTree => {
        const added = nodeTree.addNode(QueryNodeData.Link.NodeName, driver.node('entity'));
        added.setAttribute(AttributeData.Link.Entity, 'contact');
        added.setAttribute(AttributeData.Link.Type, 'nope');
      });

      expectState(driver, invalid('entity/link-entity', at('link-type', 'Invalid link type.')), 'added');
    });

    it('drops the alias error once the alias is added, and restores it when the alias is removed', () => {
      const driver = loaded(aggregateAccount(attribute('name="name" groupby="true"')));
      const missing = invalid('entity/attribute',
        at('alias', 'Alias attribute is required when using aggregation.', { afterLeave: true }));
      expectState(driver, missing, 'without an alias');

      edit(driver, () => driver.node('entity/attribute').setAttribute(AttributeData.Attribute.Alias, 'n'));
      expectState(driver, valid, 'with an alias');

      edit(driver, () => driver.node('entity/attribute').removeAttribute(AttributeData.Attribute.Alias.EditorName));
      expectState(driver, missing, 'alias removed');
    });

    it('follows the aggregate setting of the fetch as it appears and disappears', () => {
      const driver = loaded(account(attribute('name="name" alias="n" aggregate="count"')));
      const off = invalid('entity/attribute', at('aggregate', 'Turn on Aggregate on the Fetch node to use an aggregate function'));
      expectState(driver, off, 'without aggregate');

      edit(driver, () => driver.node('fetch').setAttribute(AttributeData.Root.Aggregate, 'true'));
      expectState(driver, valid, 'with aggregate');

      edit(driver, () => driver.node('fetch').removeAttribute(AttributeData.Root.Aggregate.EditorName));
      expectState(driver, off, 'aggregate removed');
    });

    it('never asks for the columns of an entity name that is not valid', () => {
      const driver = loaded(entityOf('account'));
      const rename = (name: string) => edit(driver, () => driver.node('entity').setAttribute(AttributeData.Entity.Name, name));
      rename('nope');

      edit(driver, nodeTree => {
        nodeTree.addNode(QueryNodeData.Attribute.NodeName, driver.node('entity')).setAttribute(AttributeData.Attribute.Name, 'name');
        const added = nodeTree.addNode(QueryNodeData.Link.NodeName, driver.node('entity'));
        added.setAttribute(AttributeData.Link.Entity, 'contact');
        added.setAttribute(AttributeData.Link.To, 'accountid');
      });
      expect(driver.takeRequests()).toEqual([]);

      rename('account');
      expect(driver.takeRequests()).toEqual(['columns:account', 'joinColumns:account']);
      rename('other');
      expect(driver.takeRequests()).toEqual([]);
    });
  });

  // Not part of validate: Execute builds the URL from it
  it('keeps the entity set name in step with the entity name and the environment', () => {
    const driver = loaded(entityOf('account'));
    const entity = driver.node('entity');
    const rename = (name: string) => edit(driver, () => entity.setAttribute(AttributeData.Entity.Name, name));
    expect(entitySetName()).toBe('accounts');

    rename('accoun');
    expect(entitySetName()).toBeNull();
    rename('contact');
    expect(entitySetName()).toBe('contacts');
    edit(driver, () => entity.removeAttribute(AttributeData.Entity.Name.EditorName));
    expect(entitySetName()).toBeNull();

    rename('account');
    driver.apply({ environment: 'none' });
    expect(entitySetName()).toBeNull();
  });

  it('emits a new array of attributes on every change, with the value of a new attribute already set', () => {
    BuilderDriver.start({ environment: 'none' });
    const entity = TestBed.inject(NodeTreeService).getNodeTree().value.root.next!;
    const emissions: { array: NodeAttribute[], values: string[] }[] = [];
    entity.attributes$.subscribe(array => emissions.push({ array, values: array.map(one => one.value$.value) }));

    entity.setAttribute(AttributeData.Entity.Alias, 'a');
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    entity.removeAttribute(AttributeData.Entity.Alias.EditorName);

    expect(emissions.map(emission => emission.values)).toEqual([[], ['a'], ['account', 'a'], ['account']]);
    expect(emissions.map(emission => emission.array.length)).toEqual([0, 1, 2, 1]);
    expect(new Set(emissions.map(emission => emission.array)).size).toBe(4);
  });

  it('accepts every operator that a form offers', () => {
    const offered = [...new Set(Object.values(AttributeType)
      .flatMap(type => FilterStaticData.operatorOptions(type).map(option => option.value)))];
    expect(offered.length).toBeGreaterThan(0);

    const driver = BuilderDriver.start({ environment: 'none' });
    driver.load(where(offered.map(operator => condition(`attribute="name" operator="${operator}" value="1"`)).join('')));

    expect(TestBed.inject(QueryChecksService).current()!.byNode.size).toBeGreaterThan(offered.length);
    expect(Object.values(driver.errors()).flat().filter(error => error.field === 'operator')).toEqual([]);
  });

  it('asks for an entity right after the fetch, not for any child', () => {
    BuilderDriver.start({ environment: 'none' });
    const tree = createNode('n1', 'fetch', { children: [createNode('n2', 'filter')] });
    let result!: Validation;

    TestBed.inject(TreeValidationService).validate$(of(tree)).subscribe(next => result = next);

    expect(result.problems).toEqual([{ nodeId: null, field: null, message: 'Entity node is required', kind: 'error' }]);
  });

  describe('the list of Execute', () => {
    function listed(): [string | null, string[]][] {
      let groups!: [string | null, string[]][];
      TestBed.inject(QueryChecksService).executeErrors$
        .subscribe(next => groups = next.map(group => [group.node ? NODE_TYPES[group.node.tag].label : null, group.errors.map(error => error.message)]))
        .unsubscribe();
      return groups;
    }

    it('has the query as a whole first', () => {
      loaded('<fetch top="0" />');

      expect(listed()).toEqual([
        [null, ['Entity node is required']],
        [QueryNodeData.Fetch.NodeName, ['Must be a whole number from 1 to 5000 (now "0").']],
      ]);
    });

    it('has one group for each node with an error of its own, in tree order', () => {
      const driver = loaded(account(
        order('attribute="nosuch"')
        + attribute('name="name"')
        + filter(condition('attribute="name" operator="eq" value="a"'))
        + contactLink('alias="1st"')
        + link('name="nosuchtable"', attribute('name="name"'))));

      expect(listed().map(([node]) => node)).toEqual([
        QueryNodeData.Order.NodeName, QueryNodeData.Link.NodeName, QueryNodeData.Link.NodeName
      ]);
      expect(Object.keys(driver.executeErrors())).toEqual(['entity/order', 'entity/link-entity', 'entity/link-entity[1]']);
    });
  });

  describe('a check that throws', () => {
    const throwing = () => {
      throw 'offline';
    };

    beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
    afterEach(() => vi.restoreAllMocks());

    const problemsOfAttribute = (driver: BuilderDriver) => {
      const { byNode, canExecute } = TestBed.inject(QueryChecksService).current()!;
      return { canExecute, problems: byNode.get(driver.node('entity/attribute').id)!.problems.map(({ message, kind }) => [message, kind]) };
    };

    it('is not a pass, and the other rules of the attribute still answer', () => {
      vi.spyOn(ATTRIBUTE_RULES, 'aggregateFunction').mockImplementation(throwing);

      const driver = loaded(account(attribute('name="name" aggregate="count"')));

      expect(problemsOfAttribute(driver)).toEqual({
        canExecute: false,
        problems: [
          ['Could not check: offline', 'couldNotCheck'],
          ['Turn on Aggregate on the Fetch node to use an aggregate function', 'error'],
        ]
      });
      expect(Object.keys(driver.executeErrors())).toEqual(['entity/attribute']);
    });

    it('keeps Execute off when it is the only problem of a node rule', () => {
      vi.spyOn(NODE_RULES, 'attributeRequiredName').mockImplementation(throwing);

      const driver = loaded(account(attribute('name="name"')));

      expect(problemsOfAttribute(driver)).toEqual({ canExecute: false, problems: [['Could not check: offline', 'couldNotCheck']] });
      expect(driver.canExecute()).toBe(false);
    });
  });
});

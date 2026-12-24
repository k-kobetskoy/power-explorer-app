import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync } from '@angular/core/testing';
import { BehaviorSubject, NEVER } from 'rxjs';
import { MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { Command } from '../core/command';
import { addValues } from '../core/condition-commands';
import { removeAttribute, setAttribute } from '../core/field-commands';
import { parse } from '../core/parse';
import { addNode, removeNode } from '../core/structure-commands';
import { Validation } from '../core/validate';
import { select } from '../core/view-commands';
import { splitTypedValues } from '../services/multi-value-nodes.service';
import { TreeValidationService } from '../services/tree-validation.service';
import { QueryStore } from '../store/query-store';
import { ActionDriver } from './action-driver';
import { BuilderDriver } from './builder-driver';
import { ErrorsByNode, Expectation, ExpectedError, NodePath, ParityCase, ReportedError } from './case-types';
import {
  account, aggregateAccount, attribute, condition, contactLink, filter, link, order, values, where
} from './cases/case-xml';
import { MOVED_NODE_RULES } from './cases/moved-node-rules.cases';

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

// The rules decide which errors a node has, not their order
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

describe('Moved node rules: XML and metadata in, errors and Execute out', () => {
  for (const { topic, cases } of MOVED_NODE_RULES) {
    describe(topic, () => {
      for (const parityCase of cases) {
        it(parityCase.name, () => run(parityCase));
      }
    });
  }
});

const GUID = '00000000-0000-0000-0000-000000000001';
const CONDITION = 'entity/filter/condition';
const TOP_WITH_PAGING = 'Top can\'t be used together with Page size, Page or Total record count. Clear Top or those fields.';
const NEEDS_VALUE = (operator: string) => `Operator '${operator}' needs a value.`;
const NEEDS_VALUES = (operator: string) => `Operator '${operator}' needs at least one value.`;
const NEEDS_TWO = (operator: string) => `Operator '${operator}' needs exactly two values.`;
const NO_SUCH_ALIAS = (alias: string) => `No attribute with Group by or a function has the alias '${alias}'.`;

describe('Moved node rules: the verdict follows an edit', () => {
  let driver: BuilderDriver;

  function load(xml: string): void {
    driver = BuilderDriver.start();
    expect(driver.load(xml).errors).toEqual([]);
    driver.takeRequests();
  }

  function dispatch(command: Command): void {
    TestBed.inject(QueryStore).dispatch(command);
    driver.settle();
  }

  const id = (path: NodePath) => driver.node(path).id;
  // A command does not change the node whose form is open
  function set(path: NodePath, name: string, value: string): void {
    dispatch(select(id(path === 'fetch' ? 'entity' : 'fetch')));
    dispatch(setAttribute(id(path), name, value));
  }

  const drop = (path: NodePath) => dispatch(removeNode(id(path)));
  const add = (path: NodePath, values_: string[]) => dispatch(addValues(id(path), values_));
  const addValue = (path: NodePath) => dispatch(addNode(id(path), 'value'));
  const messages = (path: NodePath) => (driver.errors()[path] ?? []).map(error => error.message).sort();

  function expectValid(): void {
    expect(driver.errors()).toEqual({});
    expect(driver.checking()).toEqual([]);
    expect(driver.canExecute()).toBe(true);
  }

  describe('collisions', () => {
    it('takes the error off both attributes after the alias of one changes', () => {
      load(account(attribute('name="name" alias="x"') + attribute('name="revenue" alias="x"')));
      expect(Object.keys(driver.errors())).toEqual(['entity/attribute', 'entity/attribute[1]']);

      set('entity/attribute[1]', 'alias', 'y');

      expectValid();
    });

    it('takes the error off a link after the other one is removed', () => {
      load(account(contactLink('alias="c"') + contactLink('alias="c"')));
      expect(driver.canExecute()).toBe(false);

      drop('entity/link-entity[1]');

      expectValid();
    });

    it('follows a query replaced by Parse', () => {
      load(account(attribute('name="name" alias="x"') + attribute('name="revenue" alias="x"')));

      driver.load(account(attribute('name="name" alias="x"') + attribute('name="revenue" alias="y"')));
      expectValid();

      driver.load(account(attribute('name="name" alias="x"') + attribute('name="revenue" alias="X"')));
      expect(Object.keys(driver.errors())).toEqual(['entity/attribute', 'entity/attribute[1]']);
      expect(driver.canExecute()).toBe(false);
    });

    it('follows a change of the link type, in both directions', () => {
      load(account(attribute('name="name"')
        + link('name="account" from="accountid" to="parentaccountid" link-type="inner"',
          attribute('name="name"') + attribute('name="description" alias="x"'))));
      expectValid();

      set('entity/link-entity', 'link-type', 'matchfirstrowusingcrossapply');
      expect(Object.keys(driver.errors())).toEqual(['entity/attribute', 'entity/link-entity/attribute', 'entity/link-entity/attribute[1]']);
      expect(driver.canExecute()).toBe(false);

      set('entity/link-entity', 'link-type', 'inner');
      expectValid();
    });
  });

  describe('the parts of a condition', () => {
    it('asks a new condition for a column and a value', () => {
      load(account());

      dispatch(addNode(id('entity'), 'filter'));
      expect(messages(CONDITION)).toEqual([`Attribute 'attribute' is required.`, NEEDS_VALUE('eq')]);
      expect(driver.canExecute()).toBe(false);

      set(CONDITION, 'attribute', 'name');
      set(CONDITION, 'value', 'x');
      expectValid();
    });

    it('asks for a value again when the operator changes to one that takes it', () => {
      load(where(condition('attribute="name" operator="null"')));

      set(CONDITION, 'operator', 'eq');

      expect(messages(CONDITION)).toEqual([NEEDS_VALUE('eq')]);
    });

    it('follows the values of In being added, written, blanked and removed, and keeps another condition apart', () => {
      load(where(condition('attribute="name" operator="in"') + condition('attribute="name" operator="eq" value="x"')));
      const value = `${CONDITION}/value`;

      addValue(CONDITION);
      expect(messages(CONDITION)).toEqual([NEEDS_VALUES('in')]);

      set(value, 'valuenodeinnertext', 'a');
      expectValid();

      set(value, 'valuenodeinnertext', '  ');
      expect(messages(CONDITION)).toEqual([NEEDS_VALUES('in')]);
      expect(messages(`${CONDITION}[1]`)).toEqual([]);

      set(value, 'valuenodeinnertext', 'a');
      drop(value);
      expect(messages(CONDITION)).toEqual([NEEDS_VALUES('in')]);
      expect(driver.canExecute()).toBe(false);
    });

    it('takes values typed with commas', () => {
      load(where(condition('attribute="name" operator="in"')));

      add(CONDITION, splitTypedValues('a, b'));

      expectValid();
    });

    it('counts the same <value> elements again after the operator changes', () => {
      load(where(condition('attribute="name" operator="eq"', values('a'))));
      expect(driver.canExecute()).toBe(false);

      set(CONDITION, 'operator', 'in');

      expectValid();
    });

    it('takes the error off a condition with one value after its <value> element is removed', () => {
      load(where(condition('attribute="name" operator="eq" value="abc"', values('def'))));

      drop(`${CONDITION}/value`);

      expectValid();
    });

    for (const operator of [
      'between', 'not-between',
      'in-fiscal-period-and-year', 'in-or-after-fiscal-period-and-year', 'in-or-before-fiscal-period-and-year',
    ]) {
      it(`${operator}: clears the error when an empty third value is removed, and brings it back for one value`, () => {
        const column = operator.includes('fiscal') ? 'createdon' : 'numberofemployees';
        load(where(condition(`attribute="${column}" operator="${operator}"`, values('1', '2026', ''))));
        expect(messages(CONDITION)).toContain(NEEDS_TWO(operator));

        drop(`${CONDITION}/value[2]`);
        expectValid();

        drop(`${CONDITION}/value`);
        expect(messages(CONDITION)).toEqual([NEEDS_TWO(operator)]);
      });
    }

    it('follows the text and the number of the values of Between', () => {
      load(where(condition('attribute="numberofemployees" operator="between"', values('1', '2', ''))));
      const second = `${CONDITION}/value[1]`;

      set(`${CONDITION}/value[2]`, 'valuenodeinnertext', '3');
      expect(messages(CONDITION)).toEqual([NEEDS_TWO('between')]);

      drop(`${CONDITION}/value[2]`);
      set(second, 'valuenodeinnertext', '');
      expect(messages(CONDITION)).toEqual([NEEDS_TWO('between')]);

      set(second, 'valuenodeinnertext', '5');
      expectValid();

      drop(second);
      add(CONDITION, splitTypedValues('2'));
      expectValid();
    });
  });

  describe('the format of a value', () => {
    it('follows the value, the operator and the column, and asks for nothing again', () => {
      load(where(condition('attribute="numberofemployees" operator="eq" value="abc"')));
      expect(messages(CONDITION)).toEqual(['\'abc\' is not a whole number.']);

      set(CONDITION, 'value', '7');
      expectValid();

      set(CONDITION, 'operator', 'last-x-days');
      set(CONDITION, 'attribute', 'createdon');
      set(CONDITION, 'value', '0');
      expect(messages(CONDITION)).toEqual(['\'0\' is not a whole number of 1 or more.']);

      set(CONDITION, 'attribute', 'name');
      set(CONDITION, 'operator', 'eq');
      expectValid();
      expect(driver.takeRequests()).toEqual([]);
    });

    it('follows a value element being edited, added and removed', () => {
      load(where(condition('attribute="numberofemployees" operator="in"', values('1', '2'))));
      const wrong = (text: string) => `'${text}' is not a whole number.`;

      set(`${CONDITION}/value[1]`, 'valuenodeinnertext', 'x');
      expect(messages(CONDITION)).toEqual([wrong('x')]);

      add(CONDITION, ['y']);
      expect(messages(CONDITION)).toEqual([wrong('x'), wrong('y')]);

      drop(`${CONDITION}/value[1]`);
      expect(messages(CONDITION)).toEqual([wrong('y')]);
    });

    it('drops the error of a value element when the operator takes one value', () => {
      load(where(condition('attribute="numberofemployees" operator="in"', values('abc'))));

      set(CONDITION, 'operator', 'eq');

      expect(messages(CONDITION)).toEqual(['Operator \'eq\' takes one value in the \'value\' attribute, not <value> elements.']);
    });

    it('follows entityname to another column', () => {
      load(account(contactLink('alias="c"') + filter(condition('entityname="c" attribute="creditlimit" operator="eq" value="abc"'))));
      expect(messages(CONDITION)).toEqual(['\'abc\' is not a number.']);

      dispatch(select(id('fetch')));
      dispatch(removeAttribute(id(CONDITION), 'entityname'));
      set(CONDITION, 'attribute', 'name');

      expectValid();
    });

    it('judges the value again after the entity changes', () => {
      load(where(condition('attribute="creditlimit" operator="eq" value="abc"')));
      expect(messages(CONDITION)).toEqual(['\'creditlimit\' is not a valid attribute.']);

      set('entity', 'name', 'contact');

      expect(messages(CONDITION)).toEqual(['\'abc\' is not a number.']);
    });
  });

  describe('hierarchy operators', () => {
    it('follows the operator and the column', () => {
      load(where(condition(`attribute="name" operator="eq" value="${GUID}"`)));
      expectValid();

      set(CONDITION, 'operator', 'under');
      expect(messages(CONDITION))
        .toEqual(['Operator \'under\' works only on the primary key of a table with a hierarchy. \'name\' is not one.']);

      set(CONDITION, 'attribute', 'accountid');
      expectValid();
    });
  });

  describe('comparisons with a column', () => {
    it('checks again when the alias of the link is added', () => {
      load(account(contactLink() + filter(condition('attribute="name" operator="eq" valueof="c.fullname"'))));
      expect(messages(CONDITION)).toEqual(['No link-entity with alias \'c\'.']);

      set('entity/link-entity', 'alias', 'c');

      expectValid();
    });

    it('says nothing about a column of a table that did not load, and judges it after a Reload', () => {
      load(account(attribute('name="name"')));
      driver.apply({ server: { columns: 'fail' } });

      driver.load(account(contactLink('alias="c"') + filter(condition('attribute="name" operator="eq" valueof="c.creditlimit"'))));
      expect(messages(CONDITION)).toEqual([]);

      driver.apply({ server: {} });
      driver.apply({ reload: true });
      expect(messages(CONDITION)).toEqual(
        ['\'c.creditlimit\' is a Money column, \'name\' is a String column. Compare columns of the same type.']);
    });
  });

  describe('top and paging', () => {
    const paged = () => expect(driver.errors()).toEqual({ fetch: [{ field: 'top', message: TOP_WITH_PAGING }] });

    it('drops the error when Top is cleared', () => {
      load(account());

      set('fetch', 'top', '10');
      set('fetch', 'count', '50');
      paged();

      set('fetch', 'top', '');
      expectValid();
    });

    it('drops the error when the last of page size, page and total record count is cleared', () => {
      load(account());
      set('fetch', 'top', '10');
      set('fetch', 'count', '50');
      set('fetch', 'page', '2');
      set('fetch', 'returntotalrecordcount', 'true');

      set('fetch', 'count', '');
      paged();
      set('fetch', 'page', '');
      paged();
      set('fetch', 'returntotalrecordcount', 'false');
      expectValid();
    });

    it('reads the numbers that the number inputs of the form write', fakeAsync(() => {
      const actions = ActionDriver.start();
      try {
        actions.load('<fetch count="50"><entity name="account" /></fetch>');

        actions.perform({ write: 'top', on: 'fetch', text: '10' });
        expect(actions.builder.errors()).toEqual({ fetch: [{ field: 'top', message: TOP_WITH_PAGING }] });

        actions.perform({ write: 'top', on: 'fetch', text: '' });
        expect(actions.builder.errors()).toEqual({});
      } finally {
        actions.destroy();
      }
    }));
  });

  describe('orders', () => {
    const ORDER = 'entity/order';
    const grouped = attribute('name="name" alias="city" groupby="true"') + attribute('name="accountid" alias="total" aggregate="count"');

    it('follows the column being blanked, and the alias being removed next to it', () => {
      load(account(order('attribute="name" alias="total"')));
      expect(driver.canExecute()).toBe(false);

      set(ORDER, 'alias', '');
      expectValid();

      set(ORDER, 'attribute', '   ');
      expect(messages(ORDER)).toEqual(['Order needs an attribute.']);
    });

    it('takes a column off next to an alias in an aggregate query', () => {
      load(aggregateAccount(grouped + order('attribute="name" alias="city"')));
      expect(messages(ORDER)).toEqual(['An aggregate query sorts by an alias. Choose one to replace the column \'name\'.']);

      set(ORDER, 'attribute', '');

      expectValid();
    });

    it('follows the alias of the attribute being edited', () => {
      load(aggregateAccount(grouped + order('alias="city"')));

      set('entity/attribute', 'alias', 'town');
      expect(messages(ORDER)).toEqual([NO_SUCH_ALIAS('city')]);

      set('entity/attribute', 'alias', 'city');
      expectValid();
    });

    it('follows Aggregate being switched off and on', () => {
      load(aggregateAccount(grouped + order('alias="total"')));

      set('fetch', 'aggregate', 'false');
      expect(messages(ORDER)).toEqual(['Sorting by the alias \'total\' works only in an aggregate query. Choose a column.']);

      set('fetch', 'aggregate', 'true');
      expectValid();
    });

    it('takes the error off both orders after one sorts by another alias', () => {
      load(aggregateAccount(grouped + order('alias="city"') + order('alias="City"')));
      expect(Object.keys(driver.errors())).toEqual([ORDER, `${ORDER}[1]`]);

      set(`${ORDER}[1]`, 'alias', 'total');

      expectValid();
    });
  });
});

describe('Moved node rules: hierarchy operators on an id that is not the key', () => {
  const url = 'https://main.example.invalid';

  it('refuses every one of them', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: sessionOf({ url, apiUrl: url, friendlyName: 'main', urlName: 'main' }) },
        { provide: MetadataCacheSettingsService, useValue: { enabled: true, enabled$: NEVER } },
        { provide: NotificationService, useValue: {} }
      ]
    });
    const http = TestBed.inject(HttpTestingController);
    const operators = ['under', 'above', 'eq-or-under', 'eq-or-above', 'not-under'];
    let lastId = 0;
    const parsed = parse(where(operators.map(operator => condition(`attribute="processid" operator="${operator}" value="${GUID}"`)).join('')),
      { newId: () => `n${++lastId}` });
    if ('errors' in parsed) {
      throw new Error('The query does not parse.');
    }
    const answer = (matches: (request: string) => boolean, body: object) => {
      const pending: TestRequest[] = http.match(request => matches(request.urlWithParams));
      expect(pending.length).toBe(1);
      pending[0].flush(body);
    };
    let result!: Validation;
    const subscription = TestBed.inject(TreeValidationService).validate$(new BehaviorSubject(parsed.tree))
      .subscribe(validation => result = validation);

    answer(() => true, { value: [{ LogicalName: 'account', DisplayName: {}, EntitySetName: 'accounts', PrimaryIdAttribute: 'accountid' }] });
    answer(request => request.includes('$filter='), {
      value: [{ LogicalName: 'processid', DisplayName: {}, AttributeType: 'Uniqueidentifier', IsValidForForm: true, IsValidForRead: true }]
    });
    answer(request => request.includes('OneToManyRelationships'), { value: [{ ReferencedAttribute: 'accountid' }] });

    expect(result.problems.map(({ field, message }) => [field, message])).toEqual(operators.map(operator =>
      ['operator', `Operator '${operator}' works only on the primary key of a table with a hierarchy. 'processid' is not one.`]));
    subscription.unsubscribe();
  });
});

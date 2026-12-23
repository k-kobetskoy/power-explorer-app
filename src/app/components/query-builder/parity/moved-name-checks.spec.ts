/** The behaviour of the removed name validator specs, checked against the validation of the query. */
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { NEVER, Observable, Subject } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { AuthProvider } from 'src/app/platform/auth-provider';
import { ConnectionStore } from 'src/app/platform/connection-store';
import { authHttpInterceptor } from 'src/app/services/auth-http-interceptor.service';
import { ErrorDialogService } from 'src/app/services/error-dialog.service';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { SessionService } from 'src/app/services/session.service';
import { parse } from '../core/parse';
import { entityNamesOf } from '../core/entity-names';
import { indexOf } from '../core/tree-index';
import { AttributeData } from '../models/constants/attribute-data';
import { AttributeEntityService } from '../services/entity-services/attribute-entity.service';
import { BooleanEntityService } from '../services/entity-services/boolean-entity.service';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../services/entity-services/link-entity.service';
import { PicklistEntityService } from '../services/entity-services/picklist-entity.service';
import { StatusEntityService } from '../services/entity-services/status-entity.service';
import { NodeTreeService } from '../services/node-tree.service';
import { QueryChecksService } from '../services/query-checks.service';
import { BuilderDriver, DriverOptions } from './builder-driver';
import { Expectation, ErrorsByNode, ExpectedError, ParityCase, ReportedError } from './case-types';
import { account, at, attribute, condition, contactLink, filter, order } from './cases/case-xml';
import { MOVED_NAME_CHECKS } from './cases/moved-name-checks.cases';
import { entitySetName } from '../services/query-model-testing';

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

const COULD_NOT_CHECK = 'Could not check: *';
const NOT_A_VALID_ATTRIBUTE = (name: string) => `'${name}' is not a valid attribute.`;

function start(xml: string, options?: DriverOptions) {
  const driver = BuilderDriver.start(options);
  expect(driver.load(xml).errors).toEqual([]);

  const edit = (path: string, field: Parameters<ReturnType<BuilderDriver['node']>['setAttribute']>[0], value: string) => {
    driver.node(path).setAttribute(field, value);
    driver.settle();
  };
  const errorsAt = (path: string) => inAnyOrder(driver.errors())[path] ?? [];

  return { driver, edit, errorsAt };
}

describe('Moved name checks: XML and metadata in, errors and Execute out', () => {
  for (const { topic, cases } of MOVED_NAME_CHECKS) {
    describe(topic, () => {
      for (const parityCase of cases) {
        it(parityCase.name, () => run(parityCase));
      }
    });
  }
});

describe('Moved name checks: a retry after an edit', () => {
  it('says it could not check again when the retry for an edited entity name fails, without a loop', () => {
    const { driver, edit, errorsAt } = start(account(), { server: { entities: 'fail' } });
    driver.takeRequests();

    edit('entity', AttributeData.Entity.Name, 'contact');

    expect(driver.takeRequests()).toEqual(['entities']);
    expect(errorsAt('entity')).toEqual([at('name', COULD_NOT_CHECK)]);
    expect(driver.checking()).toEqual([]);
    expect(driver.canExecute()).toBe(false);
  });

  it('checks an edited From and To at once after the columns of the join failed', () => {
    const { driver, edit, errorsAt } = start(account('<link-entity name="contact" from="nosuch" to="nosuch" />'),
      { server: { joinColumns: 'fail' } });
    driver.apply({ server: {} });
    driver.takeRequests();

    edit('entity/link-entity', AttributeData.Link.From, 'contactid');

    expect(driver.takeRequests()).toEqual(['joinColumns:account', 'joinColumns:contact']);
    expect(errorsAt('entity/link-entity')).toEqual([at('to', '\'nosuch\' is not a column of account.')]);

    edit('entity/link-entity', AttributeData.Link.To, 'primarycontactid');

    expect(driver.errors()).toEqual({});
    expect(driver.canExecute()).toBe(true);
  });
});

describe('Moved name checks: an edit checks the column again', () => {
  const conditionNode = 'entity/filter/condition';

  it('follows the column name and the entity name of a condition', () => {
    const { edit, errorsAt } = start(account(filter(condition('attribute="revnue" operator="eq" value="1"'))));
    expect(errorsAt(conditionNode)).toEqual([at('attribute', NOT_A_VALID_ATTRIBUTE('revnue'))]);

    edit(conditionNode, AttributeData.Condition.Attribute, 'revenue');
    expect(errorsAt(conditionNode)).toEqual([]);

    edit(conditionNode, AttributeData.Condition.Attribute, 'fullname');
    expect(errorsAt(conditionNode)).toEqual([at('attribute', NOT_A_VALID_ATTRIBUTE('fullname'))]);

    edit('entity', AttributeData.Entity.Name, 'contact');
    expect(errorsAt(conditionNode)).toEqual([]);
  });

  it('follows the alias and the entity of the link, and entityname, asking for no list twice', () => {
    const { driver, edit, errorsAt } = start(account(contactLink('alias="c"')
      + filter(condition('entityname="c" attribute="fullname" operator="eq" value="1"'))));
    const noSuchLink = (name: string) => at('entityname', `No link-entity with alias or name '${name}'.`);
    driver.takeRequests();

    edit(conditionNode, AttributeData.Condition.Value, '2');
    edit('entity', AttributeData.Entity.Alias, 'a');
    expect(errorsAt(conditionNode)).toEqual([]);

    edit('entity/link-entity', AttributeData.Link.Alias, 'other');
    expect(errorsAt(conditionNode)).toEqual([noSuchLink('c')]);
    edit('entity/link-entity', AttributeData.Link.Alias, 'c');
    expect(errorsAt(conditionNode)).toEqual([]);

    edit(conditionNode, AttributeData.Condition.Entity, 'zz');
    expect(errorsAt(conditionNode)).toEqual([noSuchLink('zz')]);
    edit(conditionNode, AttributeData.Condition.Entity, 'c');
    expect(errorsAt(conditionNode)).toEqual([]);

    edit(conditionNode, AttributeData.Condition.Attribute, 'revenue');
    expect(errorsAt(conditionNode)).toEqual([at('attribute', NOT_A_VALID_ATTRIBUTE('revenue'))]);
    edit(conditionNode, AttributeData.Condition.Attribute, 'fullname');
    expect(driver.takeRequests()).toEqual([]);

    edit('entity/link-entity', AttributeData.Link.Entity, 'account');
    expect(errorsAt(conditionNode)).toEqual([at('attribute', NOT_A_VALID_ATTRIBUTE('fullname'))]);
    edit('entity/link-entity', AttributeData.Link.Entity, 'contact');
    expect(errorsAt(conditionNode)).toEqual([]);
  });

  it('follows the column of an order, without entityname and with it', () => {
    const { edit, errorsAt } = start(account(attribute('name="name"') + order('attribute="nme"')
      + contactLink('alias="c"') + order('entityname="c" attribute="fullname"')));
    expect(errorsAt('entity/order')).toEqual([at('attribute', NOT_A_VALID_ATTRIBUTE('nme'))]);

    edit('entity/order', AttributeData.Order.Attribute, 'name');
    expect(errorsAt('entity/order')).toEqual([]);

    edit('entity/order[1]', AttributeData.Order.Attribute, 'revenue');
    expect(errorsAt('entity/order[1]')).toEqual([at('attribute', NOT_A_VALID_ATTRIBUTE('revenue'))]);
  });
});

describe('Moved name checks: two link-entities of one name', () => {
  it('takes the first of them', () => {
    let lastId = 0;
    const parsed = parse(account(contactLink() + contactLink() + filter(condition('entityname="contact" attribute="fullname"'))),
      { newId: () => `n${++lastId}` });
    if ('errors' in parsed) {
      throw new Error('The query does not parse');
    }
    const index = indexOf(parsed.tree);
    const holder = index.nodes.find(node => node.tag === 'condition')!;

    expect(entityNamesOf(index).find(holder, 'contact')).toBe(index.links[0]);
  });
});

describe('Moved name checks: recovery after a required sign-in', () => {
  const environment: EnvironmentModel = {
    url: 'https://org.crm.dynamics.com',
    apiUrl: 'https://org.crm.dynamics.com',
    friendlyName: 'Test',
    urlName: 'org'
  };
  const entities = {
    value: [{ LogicalName: 'account', DisplayName: {}, EntitySetName: 'accounts' }]
  };

  let signedIn: boolean;
  let prompt$: Subject<boolean>;
  let showError: ReturnType<typeof vi.fn>;
  let http: HttpTestingController;

  beforeEach(() => {
    signedIn = false;
    showError = vi.fn(() => {
      prompt$ = new Subject<boolean>();
      return { afterClosed: () => prompt$ };
    });
    const auth = {
      getToken: () => Promise.resolve(signedIn
        ? { success: true, accessToken: 'test-token' }
        : { success: false, loginRequired: true }),
      login: () => {
        signedIn = true;
        return Promise.resolve({ success: true });
      },
      activeAccountChanged$: NEVER
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptors([authHttpInterceptor])),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: sessionOf(environment) },
        { provide: AuthProvider, useValue: auth },
        { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
        { provide: ErrorDialogService, useValue: { showError } },
        { provide: NotificationService, useValue: { showSuccess: vi.fn(), showError: vi.fn() } },
      ]
    });
    TestBed.inject(SessionService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const signIn = () => {
    expect(showError).toHaveBeenCalledTimes(1);
    prompt$.next(true);
    prompt$.complete();
    tick();
  };

  it('checks the entity name after the sign-in and fills the entity list', fakeAsync(() => {
    const entity = TestBed.inject(NodeTreeService).getNodeTree().value.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    const checks = TestBed.inject(QueryChecksService);
    const ofEntity = () => checks.current()!.byNode.get(entity.id)!;
    let listed!: string[];
    TestBed.inject(EntityEntityService).getEntities().subscribe(list => listed = list.map(item => item.logicalName));
    tick();

    expect(ofEntity().errors).toEqual([]);
    expect([...ofEntity().checkingFields]).toEqual(['name']);
    expect(checks.current()!.canExecute).toBe(false);
    expect(listed).toBeUndefined();

    signIn();
    http.expectOne(request => request.url.includes('/EntityDefinitions?')).flush(entities);
    tick();

    expect(listed).toEqual(['account']);
    expect([...ofEntity().checkingFields]).toEqual([]);
    expect(checks.current()!.canExecute).toBe(true);
    expect(entitySetName()).toBe('accounts');

    entity.setAttribute(AttributeData.Entity.Name, 'missing');
    tick();
    expect(ofEntity().errors).toEqual(['Entity \'missing\' not found.']);
    flush();
  }));

  const optionRequests: [string, () => Observable<unknown>, object][] = [
    ['picklist options', () => TestBed.inject(PicklistEntityService).getOptions('account', 'a', 'Picklist'), { Options: [] }],
    ['boolean values', () => TestBed.inject(BooleanEntityService).getBooleanValues('account', 'a'), {
      TrueOption: { Value: 1, Label: { UserLocalizedLabel: { Label: 'Yes' } } },
      FalseOption: { Value: 0, Label: { UserLocalizedLabel: { Label: 'No' } } }
    }],
    ['status codes', () => TestBed.inject(StatusEntityService).getStateOrStatusCodeValues('account', 'statecode'), { Options: [] }],
    ['attributes', () => TestBed.inject(AttributeEntityService).getAttributes('account'), {
      value: [{ LogicalName: 'name', DisplayName: {}, AttributeType: 'String', IsValidForForm: true }]
    }],
    ['join attributes', () => TestBed.inject(AttributeEntityService).getJoinAttributes('account'), {
      value: [{ LogicalName: 'accountid', DisplayName: {}, AttributeType: 'Uniqueidentifier' }]
    }],
    ['link entities', () => TestBed.inject(LinkEntityService).getLinkEntities('account'), {
      OneToManyRelationships: [], ManyToOneRelationships: []
    }]
  ];

  optionRequests.forEach(([name, request, response]) => {
    it(`requests ${name} again`, fakeAsync(() => {
      let received: unknown;
      request().subscribe(value => received = value);
      tick();

      // A request that was not sent is no answer: the stream waits instead of giving an empty list
      expect(received).toBeUndefined();

      signIn();
      http.expectOne(() => true).flush(response);

      expect(received).toBeDefined();
    }));
  });
});

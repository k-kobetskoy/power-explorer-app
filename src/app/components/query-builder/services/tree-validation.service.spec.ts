import { HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, NEVER, Subscription, take, throwError } from 'rxjs';
import { AccountInfo } from 'src/app/models/account-info';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { ModelNode, createNode } from '../core/model-node';
import { parse } from '../core/parse';
import { indexOf } from '../core/tree-index';
import { insert, setAttributes, setDisabled } from '../core/tree-operations';
import { Validation } from '../core/validate';
import { AttributeEntityService } from './entity-services/attribute-entity.service';
import { EntityEntityService } from './entity-services/entity-entity.service';
import { TreeValidationService } from './tree-validation.service';

const MAIN = 'https://main.example.invalid';
const OTHER = 'https://other.example.invalid';
const environment = (url: string) => ({ url, apiUrl: url, friendlyName: url, urlName: url });

/** The lists a request can be for, as they are named below. */
function nameOf({ request }: TestRequest): string {
  const table = /LogicalName='([^']*)'/.exec(request.urlWithParams)?.[1];
  if (!table) {
    return 'entities';
  }
  if (request.urlWithParams.includes('OneToManyRelationships')) {
    return `hierarchyKeys:${table}`;
  }
  return `${request.urlWithParams.includes('$filter=') ? 'columns' : 'joinColumns'}:${table}`;
}

const entities = (...names: string[]) => ({
  value: names.map(name => ({ LogicalName: name, DisplayName: {}, EntitySetName: `${name}s`, PrimaryIdAttribute: `${name}id` }))
});

const columns = (...names: string[]) => ({
  value: names.map(name => ({ LogicalName: name, DisplayName: {}, AttributeType: 'String', IsValidForForm: true, IsValidForRead: true }))
});

let lastId = 0;
const newId = () => `n${++lastId}`;

function treeOf(xml: string): ModelNode {
  const parsed = parse(xml, { newId });
  if ('errors' in parsed) {
    throw new Error(parsed.errors.map(error => error.message).join(' '));
  }
  return parsed.tree;
}

const nodesOf = (tree: ModelNode, tag: string) => indexOf(tree).nodes.filter(node => node.tag === tag);

const QUERY = '<fetch><entity name="account"><attribute name="name" />'
  + '<filter><condition attribute="name" operator="eq" value="a" /></filter></entity></fetch>';

describe('TreeValidationService', () => {
  let http: HttpTestingController;
  let session: SessionStore;
  let trees: BehaviorSubject<ModelNode>;
  let results: Validation[];
  let subscription: Subscription;

  const passOn: HttpInterceptorFn = (request, next) => next(request);

  function setup({ cache = true, url = MAIN, interceptor = passOn } = {}): void {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([interceptor])),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: sessionOf(url ? environment(url) : null) },
        { provide: MetadataCacheSettingsService, useValue: { enabled: cache, enabled$: NEVER } },
        { provide: NotificationService, useValue: {} }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    session = TestBed.inject(SessionStore);
  }

  function watch(tree: ModelNode): void {
    trees = new BehaviorSubject(tree);
    results = [];
    subscription = TestBed.inject(TreeValidationService).validate$(trees).subscribe(result => results.push(result));
  }

  /** The requests made since the last call, by name. */
  const sent = (): Map<string, TestRequest> => new Map(http.match(() => true).map(request => [nameOf(request), request]));
  const sentNames = () => [...sent().keys()].sort();

  const last = () => results[results.length - 1];
  const messages = () => last().problems.map(problem => problem.message);
  const checkingNodes = () => [...new Set(last().checking.map(check => check.nodeId))];

  function answer(requests: Map<string, TestRequest>, name: string, body: object): void {
    const request = requests.get(name);
    expect(request, `no request for ${name}: ${[...requests.keys()].join()}`).toBeDefined();
    request!.flush(body);
  }

  const fail = (requests: Map<string, TestRequest>, name: string) =>
    requests.get(name)!.flush('', { status: 500, statusText: 'Server Error' });

  function loadAll(...tableColumns: string[]): void {
    answer(sent(), 'entities', entities('account', 'contact'));
    answer(sent(), 'columns:account', columns(...tableColumns));
  }

  afterEach(() => subscription?.unsubscribe());

  it('checks, asks for one list after another and then says nothing', () => {
    setup();
    watch(treeOf(QUERY));

    expect(checkingNodes().length).toBe(3);
    expect(messages()).toEqual([]);
    loadAll('name');

    expect(last().checking).toEqual([]);
    expect(last().needs).toEqual([]);
    expect(messages()).toEqual([]);
    expect(sentNames()).toEqual([]);
  });

  it('gives the full result at once when the lists are in the cache', () => {
    setup();
    TestBed.inject(EntityEntityService).getEntities().pipe(take(1)).subscribe();
    answer(sent(), 'entities', entities('account'));
    TestBed.inject(AttributeEntityService).getAttributes('account').pipe(take(1)).subscribe();
    answer(sent(), 'columns:account', columns('other'));

    watch(treeOf(QUERY));

    expect(results.length).toBe(1);
    expect(last().checking).toEqual([]);
    expect(messages()).toEqual([`'name' is not a valid attribute.`, `'name' is not a valid attribute.`]);
    expect(sentNames()).toEqual([]);
  });

  it('does not ask again for what it holds when the metadata cache is off', () => {
    setup({ cache: false });
    watch(treeOf(QUERY));
    loadAll('name');

    trees.next(treeOf(QUERY));

    expect(sentNames()).toEqual([]);
    expect(last().checking).toEqual([]);
    expect(messages()).toEqual([]);
  });

  it('asks for nothing and passes without an environment', () => {
    setup({ url: '' });

    watch(treeOf('<fetch><entity name="nosuch"><attribute name="nosuch" /></entity></fetch>'));

    expect(results.length).toBe(1);
    expect(messages()).toEqual([]);
    expect(last().needs).toEqual([]);
    expect(sentNames()).toEqual([]);
  });

  describe('after a failed request', () => {
    const COULD_NOT_CHECK = /^Could not check: /;

    it('asks for the entity list again when an entity name is edited, and keeps the error until the answer', () => {
      setup();
      const tree = treeOf(QUERY);
      watch(tree);
      fail(sent(), 'entities');
      const [condition] = nodesOf(tree, 'condition');

      trees.next(setAttributes(trees.value, condition.id, { value: 'b' }));
      trees.next(setDisabled(trees.value, condition.id, true));
      trees.next(setDisabled(trees.value, condition.id, false));
      expect(sentNames()).toEqual([]);

      trees.next(setAttributes(trees.value, nodesOf(tree, 'entity')[0].id, { name: 'contact' }));
      expect(messages()[0]).toMatch(COULD_NOT_CHECK);
      expect(last().checking).toEqual([]);
      const retried = sent();
      expect([...retried.keys()]).toEqual(['entities']);

      answer(retried, 'entities', entities('account', 'contact'));
      answer(sent(), 'columns:contact', columns('name'));
      expect(messages()).toEqual([]);
    });

    it('asks for columns again when a column name is edited, not when another node is', () => {
      setup();
      const tree = treeOf('<fetch><entity name="account"><attribute name="name" />'
        + '<link-entity name="contact" from="contactid" to="name" /></entity></fetch>');
      const attribute = nodesOf(tree, 'attribute')[0].id;
      watch(tree);
      answer(sent(), 'entities', entities('account', 'contact'));
      const requests = sent();
      fail(requests, 'columns:account');
      answer(requests, 'joinColumns:account', columns('name'));
      answer(requests, 'joinColumns:contact', columns('contactid'));

      trees.next(setAttributes(trees.value, tree.id, { top: '5' }));
      trees.next(setAttributes(trees.value, nodesOf(tree, 'link-entity')[0].id, { alias: 'c' }));
      expect(sentNames()).toEqual([]);

      trees.next(setAttributes(trees.value, attribute, { name: 'nam' }));
      expect(messages()[0]).toMatch(COULD_NOT_CHECK);
      const retried = sent();
      expect([...retried.keys()]).toEqual(['columns:account']);

      // A request is on its way: no second one
      trees.next(setAttributes(trees.value, attribute, { name: 'name' }));
      expect(sentNames()).toEqual([]);

      answer(retried, 'columns:account', columns('name'));
      expect(messages()).toEqual([]);
    });

    it('asks for columns again when a value of a condition is edited', () => {
      setup();
      const tree = treeOf('<fetch><entity name="account"><filter>'
        + '<condition attribute="name" operator="in"><value>a</value></condition></filter></entity></fetch>');
      watch(tree);
      answer(sent(), 'entities', entities('account'));
      fail(sent(), 'columns:account');

      trees.next(setAttributes(trees.value, nodesOf(tree, 'value')[0].id, { valuenodeinnertext: 'b' }));

      expect(sentNames()).toEqual(['columns:account']);
    });

    it('asks again for a new node that needs the list', () => {
      setup();
      const tree = treeOf(QUERY);
      watch(tree);
      answer(sent(), 'entities', entities('account'));
      fail(sent(), 'columns:account');

      const order = createNode(newId(), 'order', { attributes: [{ name: 'attribute', value: 'name' }] });
      trees.next(insert(trees.value, nodesOf(tree, 'entity')[0].id, order));

      expect(sentNames()).toEqual(['columns:account']);
    });
  });

  // D11: a change of the link-entities does not ask again, the old validation did
  it('asks for the columns that valueof names again only after an edit of the condition', () => {
    setup();
    const tree = treeOf('<fetch><entity name="account"><link-entity name="contact" from="contactid" to="name" alias="c" />'
      + '<filter><condition attribute="name" operator="eq" valueof="c.nosuch" /></filter></entity></fetch>');
    watch(tree);
    answer(sent(), 'entities', entities('account', 'contact'));
    const requests = sent();
    fail(requests, 'columns:contact');
    answer(requests, 'columns:account', columns('name'));
    answer(requests, 'joinColumns:account', columns('name'));
    answer(requests, 'joinColumns:contact', columns('contactid'));
    expect(messages()).toEqual([]);
    expect(last().checking).toEqual([]);

    trees.next(setAttributes(trees.value, nodesOf(tree, 'link-entity')[0].id, { alias: 'c', intersect: 'true' }));
    expect(sentNames()).toEqual([]);

    trees.next(setAttributes(trees.value, nodesOf(tree, 'condition')[0].id, { valueof: 'c.other' }));
    const retried = sent();
    expect([...retried.keys()]).toEqual(['columns:contact']);
    answer(retried, 'columns:contact', columns('name'));
    expect(messages()).toEqual([expect.stringContaining('other')]);
  });

  it('drops the lists of the previous environment and ignores its late answer', () => {
    setup();
    watch(treeOf(QUERY));
    answer(sent(), 'entities', entities('account'));
    const old = sent();

    session.setEnvironment(environment(OTHER));
    expect(checkingNodes().length).toBe(3);
    loadAll('other');
    answer(old, 'columns:account', columns('name'));

    expect(messages()).toEqual([`'name' is not a valid attribute.`, `'name' is not a valid attribute.`]);
    expect(sentNames()).toEqual([]);
  });

  it('loads only what the current tree needs after a Reload', () => {
    setup();
    watch(treeOf('<fetch><entity name="contact"><attribute name="name" /></entity></fetch>'));
    answer(sent(), 'entities', entities('account', 'contact'));
    answer(sent(), 'columns:contact', columns('name'));
    trees.next(treeOf(QUERY));
    answer(sent(), 'columns:account', columns('name'));

    TestBed.inject(CacheStorageService).reload();

    expect(checkingNodes().length).toBe(3);
    answer(sent(), 'entities', entities('account', 'contact'));
    expect(sentNames()).toEqual(['columns:account']);
  });

  it('asks again for another account, as the metadata cache forgets its lists', () => {
    setup();
    session.setAccount({ homeAccountId: 'first' } as AccountInfo);
    watch(treeOf(QUERY));
    loadAll('name');

    session.setAccount({ homeAccountId: 'first' } as AccountInfo);
    expect(sentNames()).toEqual([]);
    session.setAccount({ homeAccountId: 'second' } as AccountInfo);

    expect(sentNames()).toEqual(['entities']);
  });

  // SessionService clears the account first at a logout, and the environment after it
  it('asks for nothing at a logout', () => {
    setup();
    session.setAccount({ homeAccountId: 'first' } as AccountInfo);
    watch(treeOf(QUERY));
    loadAll('name');

    session.setAccount(null);
    expect(sentNames()).toEqual([]);
    session.setEnvironment(null);
    expect(sentNames()).toEqual([]);
  });

  it('keeps checking while a sign-in is awaited and asks again after it', () => {
    let signInNeeded = true;
    setup({
      interceptor: (request, next) => signInNeeded ? throwError(() => new RequestNotSentError('Sign in to continue', true)) : next(request)
    });
    watch(treeOf(QUERY));

    expect(checkingNodes().length).toBe(3);
    expect(messages()).toEqual([]);
    signInNeeded = false;
    trees.next(treeOf(QUERY));
    expect(sentNames()).toEqual([]);

    session.announceSignInCompleted();

    loadAll('name');
    expect(last().checking).toEqual([]);
  });

  it('gives the result of each tree of the stream', () => {
    setup({ url: '' });
    watch(treeOf('<fetch><entity name="account" /></fetch>'));

    trees.next(treeOf('<fetch><entity /></fetch>'));

    expect(results.map(result => result.problems.length)).toEqual([0, 1]);
  });
});

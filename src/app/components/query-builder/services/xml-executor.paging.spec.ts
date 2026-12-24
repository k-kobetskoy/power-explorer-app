import type { Mock, MockedObject } from 'vitest';
import { SessionStore } from 'src/app/services/session-store';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { NEVER, of, throwError } from 'rxjs';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { createNode } from '../core/model-node';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { ColumnPlan } from './result-table/column-plan';
import { ExecutionState, RowsState, XmlExecutorService } from './xml-executor.service';

describe('XmlExecutorService paging and request limits', () => {
  const XML = '<fetch>\n  <entity name="account" />\n</fetch>';
  /** Stands for any tree: what `execute` takes from it is set by `setName` and `columnPlan`. */
  const tree = createNode('1', 'fetch');
  const metadata = {
    value: [{ LogicalName: 'name', DisplayName: { UserLocalizedLabel: { Label: 'Account Name' } }, AttributeType: 'String', IsValidForForm: true }]
  };
  // the shape of the annotation in the Dataverse documentation: the cookie is URL-encoded twice
  const cookie = '<cookie page="1"><name last="B &amp; B" first="A  A" /></cookie>';
  const annotation = `<cookie pagenumber="2" pagingcookie="${encodeURIComponent(encodeURIComponent(cookie))}" istracking="False" />`;
  const moreRows = (...names: string[]) => ({
    value: names.map(name => ({ name })),
    '@Microsoft.Dynamics.CRM.morerecords': true,
    '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie': annotation
  });

  let service: XmlExecutorService;
  let http: HttpTestingController;
  let session: SessionStore;
  let dialog: MockedObject<HlmDialogService>;
  let states: ExecutionState[];
  let columnPlan: Mock<() => ColumnPlan>;
  let setName: string | null;

  const environment = (host: string) => ({ url: `https://${host}.example.com` }) as EnvironmentModel;
  const isExecute = (url: string) => url.includes('?fetchXml=');
  const executeRequest = (): TestRequest => http.expectOne(request => isExecute(request.url));
  const sentXml = (request: TestRequest) => decodeURIComponent(request.request.url.split('?fetchXml=')[1]);
  const sentFetch = (request: TestRequest) => new DOMParser().parseFromString(sentXml(request), 'text/xml').documentElement;
  const tick = () => new Promise(resolve => setTimeout(resolve));
  // metadata is requested once and cached afterwards
  const settle = async () => {
    http.match(request => request.url.includes('/Attributes?')).forEach(r => r.flush(metadata));
    await tick();
  };
  const lastState = () => states[states.length - 1];
  const rowsState = () => lastState() as RowsState;
  const names = () => rowsState().result.rows.map(row => row.attributes.get('name')!.attributeRawValue);

  const executeWith = async (response: object, xml = XML) => {
    service.execute(xml, tree);
    executeRequest().flush(response);
    await settle();
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    dialog = {
      open: vi.fn().mockName('HlmDialogService.open').mockReturnValue({ closed$: NEVER })
    } as unknown as MockedObject<HlmDialogService>;
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });

    setName = 'accounts';
    columnPlan = vi.fn<() => ColumnPlan>().mockReturnValue(
      { aggregate: false, entities: [{ entityName: 'account', alias: null, attributes: [], allAttributes: true }] });
    vi.spyOn(XmlExecutorService.prototype as any, 'treeSource').mockImplementation(() => ({ entitySetName: () => of(setName), columnPlan }));

    session = TestBed.inject(SessionStore);
    session.setEnvironment(environment('first'));
    service = TestBed.inject(XmlExecutorService);
    http = TestBed.inject(HttpTestingController);

    states = [];
    service.state$.subscribe(state => states.push(state));
    vi.spyOn(console, 'error').mockReturnValue(undefined);
  });

  it('asks for the first page explicitly', () => {
    service.execute(XML, tree);

    expect(sentFetch(executeRequest()).getAttribute('page')).toBe('1');
  });

  for (const attribute of ['top="10"', 'aggregate="true"']) {
    it(`sends a query with ${attribute} without a page`, () => {
      service.execute(`<fetch ${attribute}><entity name="account" /></fetch>`, tree);

      expect(sentFetch(executeRequest()).hasAttribute('page')).toBe(false);
    });
  }

  it('sends the page and count of the query as they are and continues from the next page', async () => {
    service.execute('<fetch page="3" count="2"><entity name="account" /></fetch>', tree);
    const first = executeRequest();
    expect(sentXml(first)).toBe('<fetch page="3" count="2"><entity name="account" /></fetch>');

    first.flush(moreRows('A'));
    await settle();
    service.loadMore();
    const next = sentFetch(executeRequest());

    expect(next.getAttribute('page')).toBe('4');
    expect(next.getAttribute('count')).toBe('2');
  });

  it('keeps the request URL out of the log when a request fails', async () => {
    await executeWith(moreRows('A'));
    service.loadMore();
    executeRequest().flush(null, { status: 500, statusText: 'Server Error' });

    expect(console.error).toHaveBeenCalledExactlyOnceWith('Error executing XML request:', 'GET accounts failed with status 500');
  });

  it('marks a response with more records as incomplete', async () => {
    await executeWith(moreRows('A'));

    expect(rowsState().status).toBe('rows');
    expect(rowsState().continuation).toEqual(expect.objectContaining({ nextPage: 2, pagingCookie: cookie }));
  });

  describe('total record count', () => {
    const total = (count: number, limitExceeded = false) => ({
      '@Microsoft.Dynamics.CRM.totalrecordcount': count,
      '@Microsoft.Dynamics.CRM.totalrecordcountlimitexceeded': limitExceeded
    });

    for (const flag of ['true', '1']) {
      it(`keeps the count of a query with returntotalrecordcount="${flag}"`, async () => {
        await executeWith({ ...moreRows('A'), ...total(1234) }, `<fetch returntotalrecordcount="${flag}"><entity name="account" /></fetch>`);

        expect(rowsState().totalRecordCount).toEqual({ count: 1234, limitExceeded: false });
      });
    }

    it('keeps the count after more rows are loaded', async () => {
      await executeWith({ ...moreRows('A'), ...total(3) }, '<fetch returntotalrecordcount="true"><entity name="account" /></fetch>');
      service.loadMore();
      executeRequest().flush({ value: [{ name: 'B' }, { name: 'C' }], ...total(3) });
      await settle();

      expect(names()).toEqual(['A', 'B', 'C']);
      expect(rowsState().totalRecordCount).toEqual({ count: 3, limitExceeded: false });
    });

    it('has no count when the sent query did not ask for it', async () => {
      await executeWith({ ...moreRows('A'), ...total(1234) });
      expect(rowsState().totalRecordCount).toBeUndefined();

      await executeWith({ ...moreRows('A'), ...total(1234) }, '<fetch returntotalrecordcount="false"><entity name="account" /></fetch>');
      expect(rowsState().totalRecordCount).toBeUndefined();
    });

    it('has no count when the response does not carry it', async () => {
      await executeWith(moreRows('A'), '<fetch returntotalrecordcount="true"><entity name="account" /></fetch>');

      expect(rowsState().totalRecordCount).toBeUndefined();
    });

    it('turns -1 and the exceeded flag into an unknown count', async () => {
      await executeWith({ ...moreRows('A'), ...total(-1) }, '<fetch returntotalrecordcount="true"><entity name="account" /></fetch>');
      expect(rowsState().totalRecordCount).toEqual({ count: null, limitExceeded: true });

      await executeWith({ ...moreRows('A'), ...total(5000, true) }, '<fetch returntotalrecordcount="true"><entity name="account" /></fetch>');
      expect(rowsState().totalRecordCount).toEqual({ count: null, limitExceeded: true });
    });
  });

  it('has nothing more to load without the annotation', async () => {
    await executeWith({ value: [{ name: 'A' }] });

    expect(rowsState().continuation).toBeUndefined();
    service.loadMore();
    http.expectNone(request => isExecute(request.url));
  });

  for (const attribute of ['top="10"', 'aggregate="true"']) {
    it(`does not page a query with ${attribute}`, async () => {
      await executeWith(moreRows('A'), `<fetch ${attribute}><entity name="account" /></fetch>`);

      expect(rowsState().continuation).toBeUndefined();
    });
  }

  it('requests the next page with the decoded cookie and appends its rows', async () => {
    await executeWith(moreRows('A', 'B'));
    const executionId = rowsState().executionId;

    service.loadMore();
    expect(rowsState().isLoadingMore).toBe(true);
    expect(names()).toEqual(['A', 'B']);

    const second = executeRequest();
    expect(second.request.url).toContain('https://first.example.com/');
    expect(sentFetch(second).getAttribute('page')).toBe('2');
    expect(sentFetch(second).getAttribute('paging-cookie')).toBe(cookie);

    second.flush(moreRows('C'));
    await settle();

    expect(names()).toEqual(['A', 'B', 'C']);
    expect(rowsState().executionId).toBe(executionId);
    expect(rowsState().isLoadingMore).toBe(false);
    expect(service.getRawDataverseRawResult().value!.value).toEqual([{ name: 'A' }, { name: 'B' }, { name: 'C' }]);

    service.loadMore();
    const third = executeRequest();
    expect(sentFetch(third).getAttribute('page')).toBe('3');
    third.flush({ value: [{ name: 'D' }] });
    await settle();

    expect(names()).toEqual(['A', 'B', 'C', 'D']);
    expect(rowsState().continuation).toBeUndefined();
  });

  it('shapes the next page with the column plan of the first one and finds columns that only it has', async () => {
    const attribute = { name: 'fullname', alias: null, aggregate: null, groupBy: false };
    columnPlan.mockReturnValue({
      aggregate: false,
      entities: [
        { entityName: 'account', alias: null, attributes: [{ ...attribute, name: 'name' }], allAttributes: false },
        { entityName: 'contact', alias: null, attributes: [attribute], allAttributes: false }
      ]
    });
    await executeWith(moreRows('A'));
    expect(Object.keys(rowsState().result.header)).toEqual(['name', 'contact#1.fullname']);
    columnPlan.mockImplementation(() => {
      throw new Error('the tree must not be read again');
    });

    service.loadMore();
    executeRequest().flush({ value: [{ 'name': 'B', 'contact1.fullname': 'Contact' }] });
    await settle();

    expect(Object.keys(rowsState().result.header)).toEqual(['name', 'contact1.fullname']);
    expect(rowsState().result.rows[1].attributes.get('contact1.fullname')!.attributeRawValue).toBe('Contact');
  });

  it('pages without a cookie when Dataverse returns none', async () => {
    await executeWith({ value: [{ name: 'A' }], '@Microsoft.Dynamics.CRM.morerecords': true });

    service.loadMore();
    const second = executeRequest();

    expect(sentFetch(second).getAttribute('page')).toBe('2');
    expect(sentFetch(second).hasAttribute('paging-cookie')).toBe(false);
  });

  it('sends one request when load more is called twice', async () => {
    await executeWith(moreRows('A'));

    service.loadMore();
    service.loadMore();

    expect(http.match(request => isExecute(request.url)).length).toBe(1);
  });

  it('cancels loading more when a new execution starts', async () => {
    await executeWith(moreRows('A'));
    service.loadMore();
    const nextPage = executeRequest();

    await executeWith({ value: [{ name: 'Z' }] });

    expect(nextPage.cancelled).toBe(true);
    expect(names()).toEqual(['Z']);
  });

  it('cancels loading more on an environment change and loads only from the first environment', async () => {
    await executeWith(moreRows('A'));
    service.loadMore();
    const nextPage = executeRequest();

    session.setEnvironment(environment('second'));

    expect(nextPage.cancelled).toBe(true);
    expect(rowsState().isLoadingMore).toBe(false);
    expect(names()).toEqual(['A']);

    service.loadMore();
    http.expectNone(() => true);

    session.setEnvironment(environment('first'));
    service.loadMore();
    expect(executeRequest().request.url).toContain('https://first.example.com/');
  });

  it('keeps the shown rows when loading more fails, and can retry', async () => {
    await executeWith(moreRows('A'));
    service.loadMore();
    executeRequest().flush({ error: { code: '0x1', message: 'Throttled' } }, { status: 429, statusText: 'Too Many Requests' });

    expect(names()).toEqual(['A']);
    expect(rowsState().loadMoreError).toEqual({ message: 'Throttled', code: '0x1' });
    expect(dialog.open).toHaveBeenCalledTimes(1);

    service.loadMore();
    expect(rowsState().loadMoreError).toBeUndefined();
    executeRequest().flush({ value: [{ name: 'B' }] });
    await settle();

    expect(names()).toEqual(['A', 'B']);
  });

  it('opens no second dialog and keeps the rows when loading more needs a sign-in', async () => {
    await executeWith(moreRows('A'));
    // what the interceptor does after it has put the sign-in prompt on screen
    vi.spyOn(TestBed.inject(HttpClient), 'get').mockReturnValue(
      throwError(() => new RequestNotSentError('Sign in is required to access this environment', true)));

    service.loadMore();

    expect(dialog.open).not.toHaveBeenCalled();
    expect(names()).toEqual(['A']);
    expect(rowsState().isLoadingMore).toBe(false);
    expect(rowsState().continuation).toBeDefined();
    expect(rowsState().loadMoreError!.message).toBe('Sign in is required to access this environment');
  });

  it('does not send a query that is too long', () => {
    const values = '<value>00000000-0000-0000-0000-000000000000</value>'.repeat(700);
    service.execute(`<fetch><entity name="account"><filter><condition attribute="accountid" operator="in">${values}</condition></filter></entity></fetch>`, tree);

    http.expectNone(() => true);
    expect(lastState()).toEqual(expect.objectContaining({ status: 'requestError', message: expect.stringContaining('too long') }));
    expect(dialog.open).toHaveBeenCalledTimes(1);
  });

  it('sends whitespace inside values unchanged', () => {
    service.execute(
      '<fetch>\n  <!-- note -->\n  <entity name="account">\n    <filter>\n      <condition attribute="name" operator="eq" value="A  B" />\n      <condition attribute="name" operator="in">\n        <value>C  D</value>\n      </condition>\n    </filter>\n  </entity>\n</fetch>',
      tree);

    expect(sentXml(executeRequest())).toBe(
      '<fetch page="1"> <entity name="account"> <filter> <condition attribute="name" operator="eq" value="A  B" /> <condition attribute="name" operator="in"> <value>C  D</value> </condition> </filter> </entity> </fetch>');
  });
});

import type { MockedObject } from 'vitest';
import { SessionStore } from 'src/app/services/session-store';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { NodeTreeService } from './node-tree.service';
import { ExecutionState, RowsState, XmlExecutorService } from './xml-executor.service';

describe('XmlExecutorService executing text', () => {
  const entities = {
    value: [
      { LogicalName: 'account', DisplayName: {}, EntitySetName: 'accounts' },
      { LogicalName: 'contact', DisplayName: {}, EntitySetName: 'contacts' }
    ]
  };
  const metadata = {
    value: [{ LogicalName: 'name', DisplayName: { UserLocalizedLabel: { Label: 'Account Name' } }, AttributeType: 'String', IsValidForForm: true }]
  };

  let service: XmlExecutorService;
  let http: HttpTestingController;
  let dialog: MockedObject<HlmDialogService>;
  let nodeTree: NodeTreeService;
  let states: ExecutionState[];

  const isExecute = (url: string) => url.includes('?fetchXml=');
  const executeRequests = () => http.match(request => isExecute(request.url));
  const executeRequest = (): TestRequest => http.expectOne(request => isExecute(request.url));
  const sentXml = (request: TestRequest) => decodeURIComponent(request.request.url.split('?fetchXml=')[1]);
  const flushEntities = () => http.expectOne(request => request.url.includes('/EntityDefinitions?$select=')).flush(entities);
  const settle = async () => {
    http.match(request => request.url.includes('/Attributes?')).forEach(r => r.flush(metadata));
    await new Promise(resolve => setTimeout(resolve));
  };
  const lastState = () => states[states.length - 1];

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    dialog = {
      open: vi.fn().mockName('HlmDialogService.open')
    } as unknown as MockedObject<HlmDialogService>;
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });

    nodeTree = TestBed.inject(NodeTreeService);
    vi.spyOn(nodeTree, 'getColumnPlan').mockImplementation(() => {
      throw new Error('the query tree must not be read');
    });
    TestBed.inject(SessionStore).setEnvironment({ url: 'https://first.example.com' } as EnvironmentModel);
    service = TestBed.inject(XmlExecutorService);
    http = TestBed.inject(HttpTestingController);

    states = [];
    service.state$.subscribe(state => states.push(state));
    vi.spyOn(console, 'error').mockReturnValue(undefined);
  });

  it('finds the entity set by the name in the text and sends a query with an unknown element', () => {
    service.executeText('<fetch><entity name="contact"><mystery /></entity></fetch>');
    flushEntities();

    const request = executeRequest();
    expect(request.request.url).toContain('/api/data/v9.2/contacts?fetchXml=');
    expect(sentXml(request)).toBe('<fetch page="1"><entity name="contact"><mystery /></entity></fetch>');
  });

  it('sends text with a syntax error unchanged apart from the first page and shows the error Dataverse returns', () => {
    const broken = '<fetch><entity name="account"><attribute name="name"></fetch>';
    service.executeText(broken);
    flushEntities();

    const request = executeRequest();
    expect(sentXml(request)).toBe(broken.replace('<fetch>', '<fetch page="1">'));
    request.flush({ error: { code: '0x80040203', message: 'The XML is not valid' } }, { status: 400, statusText: 'Bad Request' });

    expect(lastState()).toEqual({ status: 'requestError', message: 'The XML is not valid', code: '0x80040203' });
  });

  it('sends nothing when the text names no entity, and says so in the result panel', () => {
    service.executeText('<fetch><entity /></fetch>');

    expect(executeRequests().length).toBe(0);
    expect(lastState().status).toBe('requestError');
    expect((lastState() as { message: string }).message).toContain('<entity>');
  });

  it('sends nothing when the entity is not in the environment', () => {
    service.executeText('<fetch><entity name="nosuchtable" /></fetch>');
    flushEntities();

    expect(executeRequests().length).toBe(0);
    expect(lastState()).toEqual(expect.objectContaining({ status: 'requestError', message: 'The entity "nosuchtable" was not found in this environment' }));
  });

  it('builds the columns from the text, not from the query tree', async () => {
    service.executeText('<fetch><entity name="account"><attribute name="name" /><mystery /></entity></fetch>');
    flushEntities();
    executeRequest().flush({ value: [{ name: 'Contoso', accountid: '1' }] });
    await settle();

    const state = lastState() as RowsState;
    expect(state.status).toBe('rows');
    expect(state.continuation).toBeUndefined();
    expect(state.result.rows.map(row => row.attributes.get('name')!.attributeRawValue)).toEqual(['Contoso']);
  });

  it('keeps the text and loads the next page of a text query', async () => {
    const cookie = '<cookie page="1" />';
    const annotation = `<cookie pagenumber="2" pagingcookie="${encodeURIComponent(encodeURIComponent(cookie))}" />`;
    service.executeText('<fetch><entity name="account"><attribute name="name" /><mystery /></entity></fetch>');
    flushEntities();
    executeRequest().flush({
      value: [{ name: 'A' }],
      '@Microsoft.Dynamics.CRM.morerecords': true,
      '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie': annotation
    });
    await settle();
    expect((lastState() as RowsState).continuation).toBeDefined();

    service.loadMore();
    const next = executeRequest();
    expect(next.request.url).toContain('/accounts?fetchXml=');
    expect(sentXml(next)).toContain('<mystery />');
    expect(sentXml(next)).toContain('page="2"');
    next.flush({ value: [{ name: 'B' }] });
    await settle();

    expect((lastState() as RowsState).result.rows.length).toBe(2);
  });
});

import type { Mock, MockedObject } from 'vitest';
import { SessionStore } from 'src/app/services/session-store';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { BehaviorSubject } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { QueryNode } from '../models/query-node';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { NodeTreeService } from './node-tree.service';
import { renderFetchXml } from './query-render.service';
import { ColumnPlan, PlannedAttribute, PlannedEntity } from './result-table/column-plan';
import { ExecutionState, XmlExecutorService } from './xml-executor.service';

describe('XmlExecutorService execution pipeline', () => {
  const XML = '<fetch><entity name="account" /></fetch>';
  const entityNode = { entitySetName$: new BehaviorSubject('accounts') } as unknown as QueryNode;
  const metadata = {
    value: [{ LogicalName: 'name', DisplayName: { UserLocalizedLabel: { Label: 'Account Name' } }, AttributeType: 'String', IsValidForForm: true }]
  };

  let service: XmlExecutorService;
  let http: HttpTestingController;
  let session: SessionStore;
  let dialog: MockedObject<HlmDialogService>;
  let columnPlan: Mock<() => ColumnPlan>;
  let states: ExecutionState[];

  const account = (attributes: PlannedAttribute[]): ColumnPlan =>
    ({ aggregate: false, entities: [{ entityName: 'account', alias: null, attributes, allAttributes: !attributes.length }] });
  const nameAttribute: PlannedAttribute = { name: 'name', alias: null, aggregate: null, groupBy: false };
  const allAttributes = account([]);
  const definedAttributes = account([nameAttribute]);

  const environment = (host: string) => ({ url: `https://${host}.example.com` }) as EnvironmentModel;
  const executeRequests = () => http.match(request => request.url.includes('?fetchXml='));
  const executeRequest = (): TestRequest => http.expectOne(request => request.url.includes('?fetchXml='));
  const flushMetadata = () => {
    http.match(request => request.url.includes('/Attributes?')).forEach(r => r.flush(metadata));
    return new Promise(resolve => setTimeout(resolve));
  };
  const lastState = () => states[states.length - 1];

  beforeEach(() => {
    dialog = {
      open: vi.fn().mockName('HlmDialogService.open')
    } as unknown as MockedObject<HlmDialogService>;
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });

    const nodeTree = TestBed.inject(NodeTreeService);
    columnPlan = vi.spyOn(nodeTree, 'getColumnPlan').mockReturnValue(allAttributes);

    session = TestBed.inject(SessionStore);
    session.setEnvironment(environment('first'));
    service = TestBed.inject(XmlExecutorService);
    http = TestBed.inject(HttpTestingController);

    states = [];
    service.state$.subscribe(state => states.push(state));
    vi.spyOn(console, 'error').mockReturnValue(undefined);
  });

  it('cancels the first request when a second execution starts', () => {
    service.execute(XML, entityNode);
    const first = executeRequest();

    service.execute(XML, entityNode);
    const second = executeRequest();

    expect(first.cancelled).toBe(true);
    expect(second.cancelled).toBe(false);

    second.flush({ value: [] });
    expect(states.map(s => s.status)).toEqual(['idle', 'loading', 'loading', 'empty']);
  });

  it('cancels the first request when the environment changes and returns the panel to idle, without a dialog', () => {
    service.execute(XML, entityNode);
    const request = executeRequest();

    session.setEnvironment(environment('second'));

    expect(request.cancelled).toBe(true);
    expect(lastState()).toEqual({ status: 'idle' });
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('cancels an execution whose first page is being processed when the environment changes', async () => {
    service.execute(XML, entityNode);
    executeRequest().flush({ value: [{ name: 'Contoso', accountid: '1' }] });

    // the attribute metadata for the columns is still on its way
    session.setEnvironment(environment('second'));
    await flushMetadata();

    expect(lastState()).toEqual({ status: 'idle' });
  });

  it('keeps a result that is shown when the environment changes', async () => {
    service.execute(XML, entityNode);
    executeRequest().flush({ value: [{ name: 'Contoso', accountid: '1' }] });
    await flushMetadata();
    expect(lastState().status).toBe('rows');

    session.setEnvironment(environment('second'));

    expect(lastState().status).toBe('rows');
  });

  const contact = (attributes: PlannedAttribute[]): PlannedEntity =>
    ({ entityName: 'contact', alias: 'c', attributes, allAttributes: !attributes.length });
  const joinDefinedAttributes: ColumnPlan = { aggregate: false, entities: [...definedAttributes.entities, contact([nameAttribute])] };
  const joinAllAttributes: ColumnPlan = { aggregate: false, entities: [...allAttributes.entities, contact([])] };
  // an attribute with an alias but no name
  const aliasOnlyAttribute = account([{ ...nameAttribute, name: null, alias: 'x' }]);

  for (const [name, map] of [
    ['all attributes', allAttributes],
    ['defined attributes', definedAttributes],
    ['two entities, defined attributes', joinDefinedAttributes],
    ['two entities, all attributes', joinAllAttributes],
    ['attribute with an alias only', aliasOnlyAttribute]
  ] as const) {
    it(`sends nothing when the environment changes after a completed execution (${name})`, async () => {
      columnPlan.mockReturnValue(map);
      service.execute(XML, entityNode);
      executeRequest().flush({ value: [{ name: 'Contoso', accountid: '1' }] });
      await flushMetadata();
      expect(lastState().status).toBe('rows');

      session.setEnvironment(environment('second'));

      expect(http.match(() => true).length).toBe(0);
    });
  }

  it('turns a 400 with a Dataverse body into a request error and opens one dialog', () => {
    service.execute(XML, entityNode);
    executeRequest().flush(
      { error: { code: '0x80041103', message: "'account' entity doesn't contain attribute with Name = 'nmae'." } },
      { status: 400, statusText: 'Bad Request' });

    expect(lastState()).toEqual({
      status: 'requestError',
      message: "'account' entity doesn't contain attribute with Name = 'nmae'.",
      code: '0x80041103'
    });
    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(vi.mocked(dialog.open).mock.lastCall![1]!.context).toEqual(expect.objectContaining({
      message: "'account' entity doesn't contain attribute with Name = 'nmae'.",
      details: 'Error code: 0x80041103'
    }));

    // the pipeline survives an error
    service.execute(XML, entityNode);
    executeRequest().flush({ value: [] });
    expect(lastState().status).toBe('empty');
  });

  it('asks to connect, without a request or a dialog, when no environment is active', () => {
    session.setEnvironment(null);
    // as after a logout: the entity set name is not known either
    const unresolved = { entitySetName$: new BehaviorSubject<string>(null!) } as unknown as QueryNode;

    service.execute(XML, unresolved);

    expect(executeRequests().length).toBe(0);
    expect(lastState()).toEqual({ status: 'requestError', message: 'Connect to an environment to run the query' });
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('reports a processing error, not empty, when the columns cannot be built', () => {
    const failure = new Error('boom');
    columnPlan.mockImplementation(() => {
      throw failure;
    });

    service.execute(XML, entityNode);
    executeRequest().flush({ value: [{ name: 'Contoso' }] });

    expect(lastState()).toEqual({ status: 'processingError', message: 'Rows were received (1) but could not be displayed' });
    expect(console.error).toHaveBeenCalledWith('Error processing the query result:', failure);
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('reports a processing error when the query has no primary entity', () => {
    columnPlan.mockReturnValue({ aggregate: false, entities: [] });

    service.execute(XML, entityNode);
    executeRequest().flush({ value: [{ name: 'Contoso' }] });

    expect(lastState().status).toBe('processingError');
  });

  it('sends a query that has comments without them (PER-123)', () => {
    const tree = TestBed.inject(NodeTreeService).getNodeTree().value.root;
    tree.comments = { before: [' top '], after: [' after fetch '], inside: [] };
    tree.next!.comments = { before: [' entity '], after: [' on the line '], inside: [] };
    const commented = renderFetchXml(tree);
    expect(commented).toContain('<!-- top -->');
    expect(commented).toContain('<!-- on the line -->');

    service.execute(commented, entityNode);

    const sent = decodeURIComponent(executeRequest().request.urlWithParams);
    expect(sent).not.toContain('<!--');
    expect(sent).toContain('<entity />');
  });

  it('turns an empty value into the empty state, with no previous rows left', async () => {
    service.execute(XML, entityNode);
    executeRequest().flush({ value: [{ name: 'Contoso' }] });
    await flushMetadata();
    expect(lastState().status).toBe('rows');

    service.execute(XML, entityNode);
    executeRequest().flush({ value: [] });

    expect(lastState()).toEqual({ status: 'empty' });
  });
});

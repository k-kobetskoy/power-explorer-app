import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Subscription } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { SessionStore } from 'src/app/services/session-store';
import { QueryNode } from '../../../models/query-node';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { QueryChecksService } from '../../../services/query-checks.service';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { QueryStore } from '../../../store/query-store';
import { ColumnChoices, columnChoices$ } from './column-choices';

// The stubs of the spec next to this one answer at once. Here the loader, the entity list and the validators
// are real, and only the HTTP answers are scripted: a link-entity whose columns are slow or fail must still show its group.
describe('columnChoices$ with the real metadata loader (PER-173)', () => {
  const environment: EnvironmentModel = { url: 'https://env-a.crm.dynamics.com', apiUrl: 'https://env-a.crm.dynamics.com', friendlyName: 'A', urlName: 'env-a' };

  let http: HttpTestingController;
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  let choices: ColumnChoices;

  const attribute = (logicalName: string, type: string) =>
    ({ LogicalName: logicalName, MetadataId: logicalName, AttributeType: type, DisplayName: { UserLocalizedLabel: { Label: logicalName } }, IsValidForForm: true, IsValidForRead: true, AttributeOf: null });
  const columnsOf = (...columns: [string, string][]) => ({ value: columns.map(([name, type]) => attribute(name, type)) });
  const entityList = { value: ['account', 'contact'].map(name => ({ LogicalName: name, DisplayName: {}, EntitySetName: `${name}s`, PrimaryIdAttribute: `${name}id` })) };

  const requestsFor = (entity: string): TestRequest[] =>
    http.match(request => request.url.includes(`LogicalName='${entity}'`) && request.url.includes('/Attributes?'));

  function start(): void {
    TestBed.inject(SessionStore).setEnvironment(environment);
    view = new EditorView({
      state: EditorState.create({
        doc: '<fetch><entity name="account"><filter><condition attribute="name" operator="eq" valueof=""/></filter>'
          + '<link-entity name="contact" from="contactid" to="primarycontactid" alias="pc"/></entity></fetch>',
        extensions: [xml()]
      })
    });
    expect(parseService.parseXmlManually(view).success).toBe(true);

    const condition: QueryNode = [...nodeTree.getNodeTree().value].find(node => node.tagName === 'condition')!;
    const attributes = TestBed.inject(AttributeEntityService);
    const load = (entity: string) => attributes.getAttributes(entity);
    subscriptions.push(columnChoices$(TestBed.inject(QueryChecksService), TestBed.inject(QueryStore).tree$, condition.id, 'name', 'String', load, attributes.changes$)
      .subscribe(value => choices = value));
  }

  function answerEntityList(): void {
    http.match(request => request.url.includes('/EntityDefinitions?')).forEach(request => request.flush(entityList));
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    http = TestBed.inject(HttpTestingController);
    nodeTree = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
    subscriptions = [];
    choices = undefined!;
  });

  afterEach(() => {
    subscriptions.forEach(subscription => subscription.unsubscribe());
    view?.destroy();
  });

  it('shows the group of a link-entity as loading while its columns are on the way', () => {
    start();
    answerEntityList();
    requestsFor('account').forEach(request => request.flush(columnsOf(['name', 'String'], ['accountnumber', 'String'])));

    expect(choices.groups.map(group => [group.heading, group.state.status])).toEqual([['account', 'ready'], ['pc · contact', 'loading']]);

    requestsFor('contact').forEach(request => request.flush(columnsOf(['fullname', 'String'])));
    expect(choices.groups.map(group => [group.heading, group.state.status])).toEqual([['account', 'ready'], ['pc · contact', 'ready']]);
  });

  it('shows the group of a link-entity as failed when its columns do not load', () => {
    start();
    answerEntityList();
    requestsFor('account').forEach(request => request.flush(columnsOf(['name', 'String'], ['accountnumber', 'String'])));
    requestsFor('contact').forEach(request => request.flush('boom', { status: 500, statusText: 'Server Error' }));

    expect(choices.groups.map(group => [group.heading, group.state.status])).toEqual([['account', 'ready'], ['pc · contact', 'failed']]);
  });
});

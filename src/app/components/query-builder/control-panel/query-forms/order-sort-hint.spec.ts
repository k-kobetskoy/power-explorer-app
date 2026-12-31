import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { of } from 'rxjs';
import { AttributeData } from '../../models/constants/attribute-data';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { FakeDialogService } from '../../services/unparsed-edits-testing';
import { XmlParseService } from '../../services/xml-parsing-services/xml-parse.service';
import { ControlPanelComponent } from '../control-panel.component';
import { orderSortHint } from './helpers/order-sort-hint';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

const BY_LABEL = 'Sorted by label, in your language. To sort by number, turn on "Sort choices by number" in Fetch, Advanced Options';
const BY_NUMBER = 'Sorted by number, as set in Fetch, Advanced Options';
const BY_NAME = 'Sorted by the name of the related record';

// PER-179
describe('orderSortHint', () => {
  it('says how choice columns are sorted, by label or by number', () => {
    ['Picklist', 'Status', 'State'].forEach(type => {
      expect(orderSortHint(type, false), type).toBe(BY_LABEL);
      expect(orderSortHint(type, true), type).toBe(BY_NUMBER);
    });
  });

  it('says that lookups are sorted by the related name, whatever the switch', () => {
    ['Lookup', 'Customer', 'Owner'].forEach(type => {
      expect(orderSortHint(type, false), type).toBe(BY_NAME);
      expect(orderSortHint(type, true), type).toBe(BY_NAME);
    });
  });

  it('says nothing for the other types, an empty type and an unknown column', () => {
    ['String', 'Integer', 'Boolean', 'DateTime', 'Money', 'Uniqueidentifier', '', null, undefined].forEach(type =>
      expect(orderSortHint(type, false), String(type)).toBeNull());
  });
});

describe('the sort hint of the Order form (PER-179)', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let view: EditorView;

  const COLUMNS: { [entity: string]: { [name: string]: string } } = {
    account: { name: 'String', industrycode: 'Picklist', statecode: 'State', statuscode: 'Status', primarycontactid: 'Lookup', ownerid: 'Owner', customerid: 'Customer', code: 'String' },
    contact: { code: 'Picklist' }
  };

  const query = (fetchAttributes: string, body: string) =>
    `<fetch ${fetchAttributes}><entity name="account"><attribute name="name" />${body}</entity></fetch>`;
  const order = (attribute: string, extra = '') => `<order attribute="${attribute}" ${extra} />`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: new FakeDialogService() }]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(
      Object.keys(COLUMNS).map(logicalName => ({ logicalName, displayName: '', entitySetName: logicalName }))));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'hasActiveEnvironment', 'get').mockReturnValue(true);
    const columnsOf = (entity: string) => of(Object.entries(COLUMNS[entity] ?? {})
      .map(([logicalName, attributeType]) => ({ logicalName, displayName: '', attributeType })));
    vi.spyOn(attributeService, 'getAttributes').mockImplementation(columnsOf);
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getJoinAttributes').mockImplementation(columnsOf);
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [] }));

    nodeTree = testQuery();
    parseService = TestBed.inject(XmlParseService);
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

  afterEach(() => view?.destroy());

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function open(text: string): TestNode {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    tick(50);
    const orderNode = nodeTree.nodes().find(node => node.tagName === 'order');
    nodeTree.selectedNode = orderNode!;
    settle();
    return orderNode!;
  }

  const element = () => fixture.nativeElement as HTMLElement;
  const hint = () => element().querySelector('#order-sort-hint')?.textContent.trim() ?? null;
  const input = () => element().querySelector('#order-attribute') as HTMLInputElement;
  const root = () => nodeTree.root;

  it('says "by label" for a choice column, in the same way for Picklist, State and Status', fakeAsync(() => {
    for (const column of ['industrycode', 'statecode', 'statuscode']) {
      open(query('', order(column)));
      expect(hint(), column).toBe(BY_LABEL);
    }
    finish();
  }));

  it('says "by number" while Sort choices by number is on, and follows the switch', fakeAsync(() => {
    open(query('useraworderby="true"', order('industrycode')));
    expect(hint()).toBe(BY_NUMBER);

    root().setAttribute(AttributeData.Root.UseRawOrderBy, 'false');
    settle();
    expect(hint()).toBe(BY_LABEL);

    root().setAttribute(AttributeData.Root.UseRawOrderBy, '1');
    settle();
    expect(hint()).toBe(BY_NUMBER);
    finish();
  }));

  it('says "by the name of the related record" for a lookup, a customer and an owner', fakeAsync(() => {
    for (const column of ['primarycontactid', 'customerid', 'ownerid']) {
      open(query('', order(column)));
      expect(hint(), column).toBe(BY_NAME);
    }
    finish();
  }));

  it('is not there for another type, an empty column or a column the entity does not have', fakeAsync(() => {
    for (const column of ['name', '', 'nosuchcolumn']) {
      open(query('', order(column)));
      expect(hint(), `"${column}"`).toBeNull();
    }
    finish();
  }));

  it('follows the column the user picks', fakeAsync(() => {
    const node = open(query('', order('name')));
    expect(hint()).toBeNull();

    node.setAttribute(AttributeData.Order.Attribute, 'industrycode');
    settle();
    expect(hint()).toBe(BY_LABEL);

    node.setAttribute(AttributeData.Order.Attribute, 'name');
    settle();
    expect(hint()).toBeNull();
    finish();
  }));

  it('takes the type from the entity named in Entity', fakeAsync(() => {
    const link = '<link-entity name="contact" alias="c" from="parentcustomerid" to="accountid" />';
    const node = open(query('', `${link}${order('code')}`));
    expect(hint()).toBeNull();

    node.setAttribute(AttributeData.Order.Entity, 'c');
    settle();
    expect(hint()).toBe(BY_LABEL);

    node.setAttribute(AttributeData.Order.Entity, '');
    settle();
    expect(hint()).toBeNull();
    finish();
  }));

  it('is linked to the Attribute field, which keeps its error', fakeAsync(() => {
    const node = open(query('', order('industrycode')));
    expect(input().getAttribute('aria-describedby')).toBe('order-sort-hint');

    node.setAttribute(AttributeData.Order.Attribute, 'name');
    settle();
    expect(input().hasAttribute('aria-describedby')).toBe(false);
    finish();
  }));
});

import type { Mock } from 'vitest';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { of } from 'rxjs';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../../services/entity-services/link-entity.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { ControlPanelComponent } from '../../control-panel.component';
import { ScalarValueFormComponent } from './scalar-value-form/scalar-value-form.component';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

// PER-142: the lookup and the hierarchy operators follow the entity a condition names with entityname
describe('Operators of a condition follow the entity it names', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let getLookupTargets: Mock;
  let getHierarchyKeys: Mock;
  let view: EditorView;

  const USER_OPERATORS = ['eq-userid', 'ne-userid'];
  const BUSINESS_UNIT_OPERATORS = ['eq-businessid', 'ne-businessid'];
  const HIERARCHY_OPERATORS = ['above', 'eq-or-above', 'under', 'eq-or-under', 'not-under'];

  const COLUMNS = [
    { logicalName: 'owner', displayName: '', attributeType: 'Lookup' },
    { logicalName: 'accountid', displayName: '', attributeType: 'Uniqueidentifier' },
    { logicalName: 'contactid', displayName: '', attributeType: 'Uniqueidentifier' }
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: '', entitySetName: 'accounts' },
      { logicalName: 'contact', displayName: '', entitySetName: 'contacts' }
    ]));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'hasActiveEnvironment', 'get').mockReturnValue(true);
    vi.spyOn(attributeService, 'getAttributes').mockReturnValue(of(COLUMNS));
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getJoinAttributes').mockReturnValue(of(COLUMNS));
    // The main entity and the link give different answers, so the form shows which one it asked
    getLookupTargets = vi.spyOn(attributeService, 'getLookupTargets').mockImplementation(entity =>
      of({ owner: [entity === 'contact' ? 'systemuser' : 'businessunit'] }));
    getHierarchyKeys = vi.spyOn(attributeService, 'getHierarchyKeys').mockImplementation(entity => of(entity === 'contact' ? ['contactid'] : []));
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

  function open(condition: string): void {
    const text = `<fetch><entity name="account"><attribute name="name" />` +
      `<link-entity name="contact" alias="c" from="parentcustomerid" to="accountid" />` +
      `<filter>${condition}</filter></entity></fetch>`;
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    tick(50);
    nodeTree.selectedNode = nodeTree.nodes().find((node: TestNode) => node.tagName === 'condition')!;
    settle();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  const offered = (): string[] =>
    fixture.debugElement.query(By.directive(ScalarValueFormComponent)).componentInstance.operators.map(operator => operator.value);
  const askedAbout = (spy: Mock): string[] => [...new Set<string>(spy.mock.calls.map(([entity]) => entity))];

  it('offers the operators of the lookup targets of the link, not of the main entity', fakeAsync(() => {
    open('<condition entityname="c" attribute="owner" operator="eq" value="x" />');

    for (const operator of USER_OPERATORS) expect(offered()).toContain(operator);
    for (const operator of BUSINESS_UNIT_OPERATORS) expect(offered()).not.toContain(operator);
    expect(askedAbout(getLookupTargets)).toEqual(['contact']);
    finish();
  }));

  it('offers the operators of the main entity when the condition names no entity', fakeAsync(() => {
    open('<condition attribute="owner" operator="eq" value="x" />');

    for (const operator of BUSINESS_UNIT_OPERATORS) expect(offered()).toContain(operator);
    for (const operator of USER_OPERATORS) expect(offered()).not.toContain(operator);
    expect(askedAbout(getLookupTargets)).toEqual(['account']);
    finish();
  }));

  it('offers the hierarchy operators for the hierarchy keys of the link, not of the main entity', fakeAsync(() => {
    open('<condition entityname="c" attribute="contactid" operator="eq" value="x" />');

    for (const operator of HIERARCHY_OPERATORS) expect(offered()).toContain(operator);
    expect(askedAbout(getHierarchyKeys)).toEqual(['contact']);
    finish();
  }));

  it('offers no hierarchy operators for an id of the main entity that has no hierarchy', fakeAsync(() => {
    open('<condition attribute="accountid" operator="eq" value="x" />');

    for (const operator of HIERARCHY_OPERATORS) expect(offered()).not.toContain(operator);
    expect(askedAbout(getHierarchyKeys)).toEqual(['account']);
    finish();
  }));
});

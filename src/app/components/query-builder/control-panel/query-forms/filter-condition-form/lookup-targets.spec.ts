import type { Mock } from 'vitest';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Observable, Subject, of } from 'rxjs';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { AttributeEntityService, LookupTargets } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { EditorTextService } from '../../../services/editor-text.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { queryText } from '../../../services/query-model-testing';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../../services/unparsed-edits-testing';
import { ControlPanelComponent } from '../../control-panel.component';
import { ScalarValueFormComponent } from './scalar-value-form/scalar-value-form.component';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

// PER-172: the user and business unit operators of a lookup follow the tables it points to
describe('Operators of a lookup column follow its targets', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let condition: TestNode;
  let getLookupTargets: Mock;
  let dialog: FakeDialogService;

  const USER_OPERATORS = ['eq-userid', 'ne-userid'];
  const BUSINESS_UNIT_OPERATORS = ['eq-businessid', 'ne-businessid'];

  const column = (logicalName: string, attributeType = 'Lookup'): AttributeModel => ({ logicalName, displayName: '', attributeType });

  function setUp(attribute: AttributeModel, targets: Observable<LookupTargets>, operator = 'eq'): void {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'pet_task', displayName: 'Task', entitySetName: 'pet_tasks' }
    ]));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'getAttributes').mockReturnValue(of([attribute]));
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    getLookupTargets = vi.spyOn(attributeService, 'getLookupTargets').mockReturnValue(targets);

    nodeTree = testQuery();
    const entity = nodeTree.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'pet_task');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, attribute.logicalName);
    condition.setAttribute(AttributeData.Condition.Operator, operator);
    fixture = TestBed.createComponent(ControlPanelComponent);
    nodeTree.selectedNode = condition;
    settle();
  }

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  const form = (): ScalarValueFormComponent => fixture.debugElement.query(By.directive(ScalarValueFormComponent)).componentInstance;
  const offered = (): string[] => form().operators.map(operator => operator.value);
  const xml = () => queryText();

  it('offers the user operators and not the business unit ones for a lookup to systemuser', fakeAsync(() => {
    setUp(column('createdby'), of({ createdby: ['systemuser'] }));

    expect(offered()).toEqual(expect.arrayContaining(USER_OPERATORS));
    for (const operator of BUSINESS_UNIT_OPERATORS) expect(offered()).not.toContain(operator);
    finish();
  }));

  it('offers the business unit operators and not the user ones for a lookup to businessunit', fakeAsync(() => {
    setUp(column('owningbusinessunit'), of({ owningbusinessunit: ['businessunit'] }));

    expect(offered()).toEqual(expect.arrayContaining(BUSINESS_UNIT_OPERATORS));
    for (const operator of USER_OPERATORS) expect(offered()).not.toContain(operator);
    finish();
  }));

  it('offers neither for a lookup to another table', fakeAsync(() => {
    setUp(column('primarycontactid'), of({ primarycontactid: ['contact'] }));

    for (const operator of [...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]) expect(offered()).not.toContain(operator);
    expect(offered()).toContain('in');
    finish();
  }));

  it('offers the operators of every table a lookup can point to', fakeAsync(() => {
    setUp(column('regardingobjectid'), of({ regardingobjectid: ['account', 'systemuser', 'businessunit'] }));

    expect(offered()).toEqual(expect.arrayContaining([...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]));
    finish();
  }));

  it('offers neither for a Customer column, which points to account and contact', fakeAsync(() => {
    setUp(column('customerid', 'Customer'), of({ customerid: ['account', 'contact'] }));

    for (const operator of [...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]) expect(offered()).not.toContain(operator);
    finish();
  }));

  it('shows the full list while the targets are loading and narrows it when they arrive, in the shown select', fakeAsync(() => {
    const targets = new Subject<LookupTargets>();
    setUp(column('primarycontactid'), targets);
    expect(offered()).toEqual(expect.arrayContaining([...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]));

    targets.next({ primarycontactid: ['contact'] });
    settle();

    for (const operator of [...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]) expect(offered()).not.toContain(operator);
    finish();
  }));

  it('keeps the full list for a column the answer does not name, and for one with no targets', fakeAsync(() => {
    setUp(column('primarycontactid'), of({ other: ['contact'] }));
    expect(offered()).toEqual(expect.arrayContaining([...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]));
    finish();

    TestBed.resetTestingModule();
    setUp(column('primarycontactid'), of({ primarycontactid: [] }));
    expect(offered()).toEqual(expect.arrayContaining([...USER_OPERATORS, ...BUSINESS_UNIT_OPERATORS]));
    finish();
  }));

  it('keeps an operator that is in the query but not in the list: the control, the node and the value stay', fakeAsync(() => {
    const targets = new Subject<LookupTargets>();
    setUp(column('primarycontactid'), targets, 'eq-userid');
    const treeBefore = xml();

    targets.next({ primarycontactid: ['contact'] });
    settle();

    expect(offered()).not.toContain('eq-userid');
    expect(form().operatorFormControl.value).toBe('eq-userid');
    expect(condition.value('operator')).toBe('eq-userid');
    expect(xml()).toBe(treeBefore);
    finish();
  }));

  it('shows the full list when the targets fail to load, and narrows it after Reload', fakeAsync(() => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    let fails = true;
    setUp(column('primarycontactid'), new Observable<LookupTargets>(subscriber => {
      if (fails) subscriber.error(new Error('boom'));
      else subscriber.next({ primarycontactid: ['contact'] });
    }));

    expect(offered()).toEqual(expect.arrayContaining(USER_OPERATORS));

    fails = false;
    TestBed.inject(CacheStorageService).reload();
    settle();

    for (const operator of USER_OPERATORS) expect(offered()).not.toContain(operator);
    finish();
  }));

  it('does not narrow the operators of an owner column by its targets', fakeAsync(() => {
    setUp(column('ownerid', 'Owner'), of({ ownerid: ['account'] }));

    expect(offered()).toEqual(expect.arrayContaining(USER_OPERATORS));
    finish();
  }));

  it('does not ask for targets of a column that is not a lookup', fakeAsync(() => {
    setUp(column('systemuserid', 'Uniqueidentifier'), of({}));
    expect(getLookupTargets).not.toHaveBeenCalled();
    expect(offered()).toEqual(expect.arrayContaining(USER_OPERATORS));
    finish();
  }));

  it('asks for the targets of the entity of the condition', fakeAsync(() => {
    setUp(column('createdby'), of({ createdby: ['systemuser'] }));

    expect(new Set(getLookupTargets.mock.calls.map(([entity]) => entity))).toEqual(new Set(['pet_task']));
    finish();
  }));

  describe('with unparsed edits in the XML editor', () => {
    it('the arrival of targets opens no question and changes neither the node nor the tree', fakeAsync(() => {
      const targets = new Subject<LookupTargets>();
      setUp(column('primarycontactid'), targets, 'eq-userid');
      const editorText = TestBed.inject(EditorTextService);
      editorText.giveTreeText(xml());
      registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText);
      editorText.publish(queryText());
      editorText.publish('<fetch top="99" />');
      const treeBefore = xml();

      targets.next({ primarycontactid: ['contact'] });
      settle();

      expect(offered()).not.toContain('eq-userid');
      expect(dialog.questions).toEqual([]);
      expect(xml()).toBe(treeBefore);
      expect(condition.value('operator')).toBe('eq-userid');
      expect(editorText.text).toBe('<fetch top="99" />');
      finish();
    }));
  });
});

import type { Mock } from 'vitest';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Observable, Subject, of } from 'rxjs';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { QueryNode } from '../../../models/query-node';
import { AttributeEntityService, HierarchyKeys } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { EditorTextService } from '../../../services/editor-text.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { renderFetchXml } from '../../../services/query-render.service';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../../services/unparsed-edits-testing';
import { ControlPanelComponent } from '../../control-panel.component';
import { ScalarValueFormComponent } from './scalar-value-form/scalar-value-form.component';

// PER-176: the hierarchy operators follow the hierarchical relationships of the table
describe('Hierarchy operators of an id column follow the hierarchy of its table', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: NodeTreeService;
  let condition: QueryNode;
  let getHierarchyKeys: Mock;
  let getLookupTargets: Mock;
  let dialog: FakeDialogService;

  const HIERARCHY_OPERATORS = ['above', 'eq-or-above', 'under', 'eq-or-under', 'not-under'];
  const GUID = '11111111-2222-3333-4444-555555555555';

  const column = (logicalName: string, attributeType = 'Uniqueidentifier'): AttributeModel => ({ logicalName, displayName: '', attributeType });

  function setUp(attribute: AttributeModel, keys: Observable<HierarchyKeys>, operator = 'eq', value = ''): void {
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
    getLookupTargets = vi.spyOn(attributeService, 'getLookupTargets').mockReturnValue(of({}));
    getHierarchyKeys = vi.spyOn(attributeService, 'getHierarchyKeys').mockReturnValue(keys);

    nodeTree = TestBed.inject(NodeTreeService);
    const entity = nodeTree.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'pet_task');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, attribute.logicalName);
    condition.setAttribute(AttributeData.Condition.Operator, operator);
    if (value) condition.setAttribute(AttributeData.Condition.Value, value);
    fixture = TestBed.createComponent(ControlPanelComponent);
    nodeTree.selectedNode$ = condition;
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
  const xml = () => renderFetchXml(nodeTree.getNodeTree().value.root);
  const expectHierarchy = (present: boolean) => {
    for (const operator of HIERARCHY_OPERATORS) {
      if (present) expect(offered()).toContain(operator); else expect(offered()).not.toContain(operator);
    }
  };

  it('offers the operators on the key a hierarchical relationship points to', fakeAsync(() => {
    setUp(column('pet_taskid'), of(['pet_taskid']));

    expectHierarchy(true);
    finish();
  }));

  it('offers none on another id column of a table with a hierarchy', fakeAsync(() => {
    setUp(column('processid'), of(['pet_taskid']));

    expectHierarchy(false);
    finish();
  }));

  it('offers none on any id column of a table without a hierarchy', fakeAsync(() => {
    setUp(column('pet_taskid'), of([]));

    expectHierarchy(false);
    finish();
  }));

  it('offers none on a lookup or a Customer column, and does not ask for the hierarchy', fakeAsync(() => {
    setUp(column('parentaccountid', 'Lookup'), of(['pet_taskid']));
    expectHierarchy(false);
    expect(getHierarchyKeys).not.toHaveBeenCalled();
    finish();

    TestBed.resetTestingModule();
    setUp(column('customerid', 'Customer'), of(['pet_taskid']));
    expectHierarchy(false);
    expect(getHierarchyKeys).not.toHaveBeenCalled();
    finish();
  }));

  it('does not ask for the hierarchy of a column that is not an id', fakeAsync(() => {
    setUp(column('name', 'String'), of([]));
    expect(getHierarchyKeys).not.toHaveBeenCalled();
    finish();
  }));

  it('asks for the hierarchy of the entity of the condition, once', fakeAsync(() => {
    setUp(column('pet_taskid'), of(['pet_taskid']));

    expect(vi.mocked(getHierarchyKeys).mock.calls.map(([entity]) => entity)).toEqual(['pet_task']);
    expect(getLookupTargets).not.toHaveBeenCalled();
    finish();
  }));

  it('shows the full list while the hierarchy is loading and narrows it when the answer arrives', fakeAsync(() => {
    const keys = new Subject<HierarchyKeys>();
    setUp(column('processid'), keys);
    expectHierarchy(true);

    keys.next(['pet_taskid']);
    settle();

    expectHierarchy(false);
    finish();
  }));

  it('keeps an operator that is in the query but not in the list: the control, the node, the value and the tree stay', fakeAsync(() => {
    const keys = new Subject<HierarchyKeys>();
    setUp(column('processid'), keys, 'under', GUID);
    const treeBefore = xml();

    keys.next([]);
    settle();

    expect(offered()).not.toContain('under');
    expect(form().operatorFormControl.value).toBe('under');
    expect(form().valueFormControl.value).toBe(GUID);
    expect(condition.findAttribute('operator')!.value$.value).toBe('under');
    expect(condition.findAttribute('value')!.value$.value).toBe(GUID);
    expect(xml()).toBe(treeBefore);
    finish();
  }));

  it('shows the full list when the request fails, and narrows it after Reload', fakeAsync(() => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    let calls = 0;
    setUp(column('processid'), new Observable<HierarchyKeys>(subscriber => {
      calls++;
      if (calls === 1) subscriber.error(new Error('boom'));
      else subscriber.next([]);
    }));
    expectHierarchy(true);

    TestBed.inject(CacheStorageService).reload();
    settle();

    expect(calls).toBe(2);
    expectHierarchy(false);
    finish();
  }));

  describe('with unparsed edits in the XML editor', () => {
    it('the arrival of the answer opens no question and changes neither the node nor the tree', fakeAsync(() => {
      const keys = new Subject<HierarchyKeys>();
      setUp(column('processid'), keys, 'under', GUID);
      const editorText = TestBed.inject(EditorTextService);
      nodeTree.xmlRequest$.next(xml());
      registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText, nodeTree);
      editorText.publish(nodeTree.xmlRequest$.value);
      editorText.publish('<fetch top="99" />');
      const treeBefore = xml();

      keys.next([]);
      settle();

      expect(offered()).not.toContain('under');
      expect(dialog.questions).toEqual([]);
      expect(xml()).toBe(treeBefore);
      expect(condition.findAttribute('operator')!.value$.value).toBe('under');
      expect(editorText.text).toBe('<fetch top="99" />');
      finish();
    }));
  });
});

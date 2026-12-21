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
import { AttributeEntityService, DateColumns } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { EditorTextService } from '../../../services/editor-text.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { renderFetchXml } from '../../../services/query-render.service';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../../services/unparsed-edits-testing';
import { ControlPanelComponent } from '../../control-panel.component';
import { ScalarValueFormComponent } from './scalar-value-form/scalar-value-form.component';

// PER-175: a column that holds only a day has no operators of hours and minutes, and its value is a day
describe('Date operators and the value field follow what a date column holds', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: NodeTreeService;
  let condition: QueryNode;
  let getDateColumns: Mock;
  let dialog: FakeDialogService;

  const TIME_OPERATORS = ['last-x-hours', 'next-x-hours', 'olderthan-x-hours', 'olderthan-x-minutes'];
  const DATE_ONLY: DateColumns = { birthdate: { format: 'DateOnly', behavior: 'DateOnly' } };
  const WITH_TIME: DateColumns = { birthdate: { format: 'DateAndTime', behavior: 'UserLocal' } };
  const DAY_IN_USER_LOCAL: DateColumns = { birthdate: { format: 'DateOnly', behavior: 'UserLocal' } };

  const column = (logicalName: string, attributeType = 'DateTime'): AttributeModel => ({ logicalName, displayName: '', attributeType });

  function setUp(attribute: AttributeModel, columns: Observable<DateColumns>, operator = 'eq', value = ''): void {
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
    getDateColumns = vi.spyOn(attributeService, 'getDateColumns').mockReturnValue(columns);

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
  const valueInput = (): HTMLInputElement => fixture.debugElement.query(By.css('#scalar-value')).nativeElement;
  const xml = () => renderFetchXml(nodeTree.getNodeTree().value.root);
  const expectTimeOperators = (present: boolean) => {
    for (const operator of TIME_OPERATORS) {
      if (present) expect(offered()).toContain(operator); else expect(offered()).not.toContain(operator);
    }
  };

  it('offers no operator of hours or minutes on a column that holds only a day, and keeps the others', fakeAsync(() => {
    setUp(column('birthdate'), of(DATE_ONLY));

    expectTimeOperators(false);
    expect(offered()).toEqual(expect.arrayContaining(['eq', 'gt', 'between', 'on', 'last-x-days', 'olderthan-x-days', 'today']));
    finish();
  }));

  it('offers them on a column that holds a time', fakeAsync(() => {
    setUp(column('birthdate'), of(WITH_TIME));

    expectTimeOperators(true);
    finish();
  }));

  it('offers them on a column of the format DateOnly with another behavior, which Dataverse runs', fakeAsync(() => {
    setUp(column('birthdate'), of(DAY_IN_USER_LOCAL));

    expectTimeOperators(true);
    finish();
  }));

  it('offers them when the answer has no such column', fakeAsync(() => {
    setUp(column('birthdate'), of({}));

    expectTimeOperators(true);
    finish();
  }));

  it('does not ask for the date columns of a column that is not a date', fakeAsync(() => {
    setUp(column('name', 'String'), of(DATE_ONLY));

    expect(getDateColumns).not.toHaveBeenCalled();
    finish();
  }));

  it('asks for the date columns of the entity of the condition, once', fakeAsync(() => {
    setUp(column('birthdate'), of(DATE_ONLY));

    expect(vi.mocked(getDateColumns).mock.calls.map(([entity]) => entity)).toEqual(['pet_task']);
    finish();
  }));

  it('shows the full list while the answer is loading and narrows it when the answer arrives', fakeAsync(() => {
    const columns = new Subject<DateColumns>();
    setUp(column('birthdate'), columns);
    expectTimeOperators(true);

    columns.next(DATE_ONLY);
    settle();

    expectTimeOperators(false);
    finish();
  }));

  it('shows the full list when the request fails, and narrows it after Reload', fakeAsync(() => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    let calls = 0;
    setUp(column('birthdate'), new Observable<DateColumns>(subscriber => {
      calls++;
      if (calls === 1) subscriber.error(new Error('boom'));
      else subscriber.next(DATE_ONLY);
    }));
    expectTimeOperators(true);

    TestBed.inject(CacheStorageService).reload();
    settle();

    expect(calls).toBe(2);
    expectTimeOperators(false);
    finish();
  }));

  describe('the value field of an operator with one date', () => {
    it('is a day on a column that holds only a day', fakeAsync(() => {
      setUp(column('birthdate'), of(DATE_ONLY), 'eq', '1990-01-01');

      expect(valueInput().type).toBe('date');
      expect(valueInput().value).toBe('1990-01-01');
      finish();
    }));

    it('is a date and a time on a column that holds a time', fakeAsync(() => {
      setUp(column('birthdate'), of(WITH_TIME), 'eq', '1990-01-01T10:30');

      expect(valueInput().type).toBe('datetime-local');
      expect(valueInput().value).toBe('1990-01-01T10:30');
      finish();
    }));

    it('is a date and a time while the answer is not there, and a day when it arrives', fakeAsync(() => {
      const columns = new Subject<DateColumns>();
      setUp(column('birthdate'), columns, 'eq', '1990-01-01');
      expect(valueInput().type).toBe('datetime-local');

      columns.next(DATE_ONLY);
      settle();

      expect(valueInput().type).toBe('date');
      finish();
    }));

    it('shows the day of a value with a time and keeps the time in the query until another day is picked', fakeAsync(() => {
      setUp(column('birthdate'), of(DATE_ONLY), 'eq', '1990-01-01T10:30:00');
      const treeBefore = xml();

      expect(valueInput().value).toBe('1990-01-01');
      expect(condition.findAttribute('value')!.value$.value).toBe('1990-01-01T10:30:00');
      expect(xml()).toBe(treeBefore);

      valueInput().value = '1991-02-03';
      valueInput().dispatchEvent(new Event('input'));
      settle();

      expect(condition.findAttribute('value')!.value$.value).toBe('1991-02-03');
      finish();
    }));
  });

  it('keeps an operator of hours that is in the query: the control, the node, the value and the tree stay', fakeAsync(() => {
    const columns = new Subject<DateColumns>();
    setUp(column('birthdate'), columns, 'last-x-hours', '5');
    const treeBefore = xml();

    columns.next(DATE_ONLY);
    settle();

    expect(offered()).not.toContain('last-x-hours');
    expect(form().operatorFormControl.value).toBe('last-x-hours');
    expect(form().valueFormControl.value).toBe('5');
    expect(condition.findAttribute('operator')!.value$.value).toBe('last-x-hours');
    expect(condition.findAttribute('value')!.value$.value).toBe('5');
    expect(xml()).toBe(treeBefore);
    finish();
  }));

  describe('with unparsed edits in the XML editor', () => {
    it('the arrival of the answer opens no question and changes neither the node nor the tree', fakeAsync(() => {
      const columns = new Subject<DateColumns>();
      setUp(column('birthdate'), columns, 'last-x-hours', '5');
      const editorText = TestBed.inject(EditorTextService);
      nodeTree.xmlRequest$.next(xml());
      registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText, nodeTree);
      editorText.publish(nodeTree.xmlRequest$.value);
      editorText.publish('<fetch top="99" />');
      const treeBefore = xml();

      columns.next(DATE_ONLY);
      settle();

      expect(offered()).not.toContain('last-x-hours');
      expect(dialog.questions).toEqual([]);
      expect(xml()).toBe(treeBefore);
      expect(condition.findAttribute('operator')!.value$.value).toBe('last-x-hours');
      expect(editorText.text).toBe('<fetch top="99" />');
      finish();
    }));
  });
});

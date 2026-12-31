import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { FilterStaticData } from '../../../models/constants/ui/filter-static-data';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { PicklistEntityService } from '../../../services/entity-services/picklist-entity.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { ControlPanelComponent } from '../../control-panel.component';
import { OptionValueFormComponent } from './option-value-form/option-value-form.component';
import { ScalarValueFormComponent } from './scalar-value-form/scalar-value-form.component';
import { TestNode, testQuery } from '../../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

describe('FilterStaticData operator sets', () => {
  it('treats the fiscal period-and-year operators and contain-values as multi-value', () => {
    for (const operator of ['in', 'between', 'in-fiscal-period-and-year', 'in-or-after-fiscal-period-and-year',
      'in-or-before-fiscal-period-and-year', 'contain-values', 'not-contain-values']) {
      expect(FilterStaticData.isMultiValueOperator(operator), operator).toBe(true);
    }
    for (const operator of ['eq', 'null', 'last-x-days', 'in-fiscal-year', '', undefined]) {
      expect(FilterStaticData.isMultiValueOperator(operator!), operator).toBe(false);
    }
  });

  it('lists the user operators among the ones without a value', () => {
    expect(FilterStaticData.isValuelessOperator('eq-userlanguage')).toBe(true);
    expect(FilterStaticData.isValuelessOperator('null')).toBe(true);
    expect(FilterStaticData.isValuelessOperator('eq')).toBe(false);
  });

  it('offers ne, not neq, for numbers, and spells the fiscal label right', () => {
    expect(FilterStaticData.operatorOptions('Integer').map(o => o.value)).toContain('ne');
    expect(FilterStaticData.operatorOptions('Integer').map(o => o.value)).not.toContain('neq');
    expect(FilterStaticData.operatorOptions('DateTime').find(o => o.value === 'in-fiscal-period-and-year')!.name)
      .toBe('In Fiscal Period And Year');
  });

  it('takes whole numbers for every listed integer operator that a date column offers', () => {
    const offered = FilterStaticData.operatorOptions('DateTime').map(o => o.value);
    for (const operator of FilterStaticData.IntegerOperators) {
      expect(offered, operator).toContain(operator);
    }
  });
});

describe('Condition value fields follow the operator', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let condition: TestNode;

  const created: AttributeModel = { logicalName: 'createdon', displayName: 'Created', attributeType: 'DateTime' };
  const state: AttributeModel = { logicalName: 'statecode', displayName: 'Status', attributeType: 'Picklist' };
  const owner: AttributeModel = { logicalName: 'ownerid', displayName: 'Owner', attributeType: 'Owner' };
  const lookup: AttributeModel = { logicalName: 'parentid', displayName: 'Parent', attributeType: 'Lookup' };
  const count: AttributeModel = { logicalName: 'numberofemployees', displayName: 'Employees', attributeType: 'Integer' };

  function setUp(attribute: AttributeModel, operator: string, value?: string): void {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'pet_task', displayName: 'Task', entitySetName: 'pet_tasks' }
    ]));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getAttributes').mockReturnValue(of([attribute]));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getColumns').mockImplementation(columnsFromAttributes(TestBed.inject(AttributeEntityService)));
    vi.spyOn(TestBed.inject(PicklistEntityService), 'getOptions').mockReturnValue(of([
      { value: 0, label: 'Active' }, { value: 1, label: 'Inactive' }
    ]));

    const nodeTree = testQuery();
    const entity = nodeTree.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'pet_task');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, attribute.logicalName);
    condition.setAttribute(AttributeData.Condition.Operator, operator);
    if (value !== undefined) condition.setAttribute(AttributeData.Condition.Value, value);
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

  function select(id: string): void {
    // Operator select is a Spartan select: drive the form control instead of the overlay
    const form = fixture.debugElement.query(By.directive(ScalarValueFormComponent))
      ?? fixture.debugElement.query(By.directive(OptionValueFormComponent));
    form.componentInstance.operatorFormControl.setValue(id);
    settle();
  }

  function quickActionLabels(): string[] {
    return Array.from(fixture.nativeElement.querySelectorAll('.quick-actions button')).map((b: HTMLElement) => b.textContent.trim());
  }

  it('shows a number input and the value from the XML for last-x-days on a date column', fakeAsync(() => {
    setUp(created, 'last-x-days', '7');

    const input: HTMLInputElement = fixture.nativeElement.querySelector('#scalar-value');
    expect(input.type).toBe('text');
    expect(input.value).toBe('7');
    finish();
  }));

  it('shows a date-time input for eq on a date column', fakeAsync(() => {
    setUp(created, 'eq');

    expect(fixture.nativeElement.querySelector('#scalar-value').type).toBe('datetime-local');
    finish();
  }));

  it('shows a field for each of the two values for in-fiscal-period-and-year', fakeAsync(() => {
    setUp(created, 'in-fiscal-period-and-year');

    expect(fixture.nativeElement.querySelector('#multi-value-first')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#multi-value-second')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#scalar-value')).toBeNull();
    finish();
  }));

  it('has no value field for null and removes the value', fakeAsync(() => {
    setUp(created, 'eq', '2025-01-01T00:00');
    select('null');

    expect(fixture.nativeElement.querySelector('#scalar-value')).toBeNull();
    expect(condition.value('value')).toBeUndefined();
    finish();
  }));

  it('offers + Value only for multi-value operators', fakeAsync(() => {
    setUp(created, 'eq');
    expect(quickActionLabels()).not.toContain('Value');

    select('in');
    expect(quickActionLabels()).toContain('Value');

    select('null');
    expect(quickActionLabels()).not.toContain('Value');
    finish();
  }));

  it('gives an owner column its own operators', fakeAsync(() => {
    setUp(owner, 'eq-userteams');
    const form: ScalarValueFormComponent = fixture.debugElement.query(By.directive(ScalarValueFormComponent)).componentInstance;

    expect(form.operators.map(operator => operator.value)).toEqual([
      'eq', 'ne', 'in', 'not-in', 'null', 'not-null', 'eq-userid', 'ne-userid',
      'eq-useroruserteams', 'eq-userteams', 'eq-useroruserhierarchy', 'eq-useroruserhierarchyandteams'
    ]);
    expect(fixture.nativeElement.querySelector('#scalar-value')).toBeNull();
    finish();
  }));

  it('does not offer the hierarchy operators on a lookup', fakeAsync(() => {
    setUp(lookup, 'eq');
    const form: ScalarValueFormComponent = fixture.debugElement.query(By.directive(ScalarValueFormComponent)).componentInstance;

    expect(form.operators.map(operator => operator.value)).not.toContain('under');
    expect(form.operators.map(operator => operator.value)).not.toContain('eq-userteams');
    finish();
  }));

  it('offers eq-userlanguage for an integer column and takes no value for it', fakeAsync(() => {
    setUp(count, 'eq-userlanguage');
    const form: ScalarValueFormComponent = fixture.debugElement.query(By.directive(ScalarValueFormComponent)).componentInstance;

    expect(form.operators.map(operator => operator.value)).toContain('eq-userlanguage');
    expect(fixture.nativeElement.querySelector('#scalar-value')).toBeNull();
    finish();
  }));

  it('keeps an operator from the XML that the select does not offer, and its value', fakeAsync(() => {
    setUp(created, 'not-on', '2026-01-05');
    const form: ScalarValueFormComponent = fixture.debugElement.query(By.directive(ScalarValueFormComponent)).componentInstance;

    expect(form.operators.map(operator => operator.value)).not.toContain('not-on');
    expect(form.operatorFormControl.value).toBe('not-on');
    expect(condition.value('operator')).toBe('not-on');
    expect(condition.value('value')).toBe('2026-01-05');
    finish();
  }));

  it('keeps the option 0 as a value and clears it for null', fakeAsync(() => {
    setUp(state, 'eq', '0');
    const form: OptionValueFormComponent = fixture.debugElement.query(By.directive(OptionValueFormComponent)).componentInstance;
    expect(form.valueFormControl.value).toBe('0');

    form.valueFormControl.setValue('1');
    form.valueFormControl.setValue('0');
    expect(condition.value('value')).toBe('0');

    select('null');
    expect(condition.value('value')).toBeUndefined();
    expect(fixture.debugElement.query(By.directive(OptionValueFormComponent)).componentInstance.showValueInput$.value).toBe(false);
    finish();
  }));
});

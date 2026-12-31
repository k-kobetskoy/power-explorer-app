import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { BooleanEntityService } from '../../services/entity-services/boolean-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { PicklistEntityService } from '../../services/entity-services/picklist-entity.service';
import { StatusEntityService } from '../../services/entity-services/status-entity.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { ControlPanelComponent } from '../control-panel.component';
import { AttributeFormComponent } from './attribute-form/attribute-form.component';
import { FilterConditionFormComponent } from './filter-condition-form/filter-condition-form.component';
import { OptionValueFormComponent } from './filter-condition-form/option-value-form/option-value-form.component';
import { StringFormComponent } from './filter-condition-form/string-form/string-form.component';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

describe('Query forms live as long as their node', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;

  const column = (logicalName: string, attributeType: string): AttributeModel => ({ logicalName, displayName: '', attributeType });
  const columns = [
    column('name', 'String'), column('industry', 'Picklist'), column('statuscode', 'Status'), column('donotemail', 'Boolean'),
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
    ]));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'getAttributes').mockReturnValue(of(columns));
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getJoinAttributes').mockReturnValue(of(columns));

    nodeTree = testQuery();
    entity = nodeTree.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function select(node: TestNode): void {
    nodeTree.selectedNode = node;
    settle();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function find<T>(type: new (...args: any[]) => T): T {
    return fixture.debugElement.query(By.directive(type))?.componentInstance;
  }

  function addCondition(attribute: string, operator = 'eq'): TestNode {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    condition.setAttribute(AttributeData.Condition.Attribute, attribute);
    condition.setAttribute(AttributeData.Condition.Operator, operator);
    return condition;
  }

  describe('keyed per node', () => {
    it('creates a new form for another node of the same type', fakeAsync(() => {
      const first = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      first.setAttribute(AttributeData.Attribute.Name, 'name');
      const second = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);

      select(first);
      const firstForm = find(AttributeFormComponent);
      select(second);
      const secondForm = find(AttributeFormComponent);

      expect(secondForm).not.toBe(firstForm);
      expect(secondForm.attributeForm.get('name')!.value).toBe('');
      finish();
    }));

    it('keeps the form while the same node is selected again', fakeAsync(() => {
      const node = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      select(node);
      const form = find(AttributeFormComponent);

      select(node);

      expect(find(AttributeFormComponent)).toBe(form);
      finish();
    }));

    it('creates new value inputs when the condition gets another attribute, and drops the typed multi values', fakeAsync(() => {
      const condition = addCondition('name', 'in');
      select(condition);
      const stringForm = find(StringFormComponent);
      expect(stringForm).toBeDefined();

      find(FilterConditionFormComponent).commitAttribute('industry');
      settle();

      expect(find(StringFormComponent)).toBeUndefined();
      finish();
    }));

    it('keeps the value inputs while the same attribute is committed again', fakeAsync(() => {
      const condition = addCondition('name', 'like');
      select(condition);
      const stringForm = find(StringFormComponent);

      find(FilterConditionFormComponent).commitAttribute('NAME');
      settle();

      expect(find(StringFormComponent)).toBe(stringForm);
      finish();
    }));
  });

  describe('option value form', () => {
    let loadingOfStatus: unknown;

    beforeEach(() => {
      vi.spyOn(TestBed.inject(PicklistEntityService), 'getOptions')
        .mockReturnValue(of([{ value: 1, label: 'Retail' }, { value: 2, label: 'Media' }]));
      vi.spyOn(TestBed.inject(StatusEntityService), 'getStateOrStatusCodeValues')
        .mockImplementation((_entity: string, _name: string, loading?: unknown) => {
          loadingOfStatus = loading;
          return of([{ value: 1, label: 'Active' }]);
        });
      vi.spyOn(TestBed.inject(BooleanEntityService), 'getBooleanValues')
        .mockReturnValue(of({ true: { value: 1, label: 'Yes' }, false: { value: 0, label: 'No' } }));
    });


    it('lists the options of a picklist attribute', fakeAsync(() => {
      select(addCondition('industry'));
      const form = find(OptionValueFormComponent);
      let options!: unknown[];
      form.options$.subscribe(list => options = list);
      tick(100);

      expect(form.source()).toBe('picklist');
      expect(options).toEqual([{ value: '1', label: 'Retail' }, { value: '2', label: 'Media' }]);
      finish();
    }));

    it('lists the options of a status attribute and shows its loading state', fakeAsync(() => {
      select(addCondition('statuscode'));
      const form = find(OptionValueFormComponent);
      let options!: unknown[];
      form.options$.subscribe(list => options = list);
      tick(100);

      expect(form.source()).toBe('status');
      expect(options).toEqual([{ value: '1', label: 'Active' }]);
      expect(loadingOfStatus).toBe(form.isLoading$);
      finish();
    }));

    it('lists the two options of a boolean attribute, true first, with its own operators', fakeAsync(() => {
      select(addCondition('donotemail'));
      const form = find(OptionValueFormComponent);
      let options!: unknown[];
      form.options$.subscribe(list => options = list);
      tick(100);

      expect(form.source()).toBe('boolean');
      expect(options).toEqual([{ value: '1', label: 'Yes' }, { value: '0', label: 'No' }]);
      expect(form.operators.map(operator => operator.value)).toContain('eq');
      finish();
    }));

    it('writes the chosen operator and value to the condition', fakeAsync(() => {
      const condition = addCondition('industry');
      select(condition);
      const form = find(OptionValueFormComponent);

      form.operatorFormControl.setValue('ne');
      form.valueFormControl.setValue('2');
      settle();

      expect(condition.value('operator')).toBe('ne');
      expect(condition.value('value')).toBe('2');
      finish();
    }));
  });
});

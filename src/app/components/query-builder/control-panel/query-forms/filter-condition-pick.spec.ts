import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { ControlPanelComponent } from '../control-panel.component';
import { FilterConditionFormComponent } from './filter-condition-form/filter-condition-form.component';
import { StringFormComponent } from './filter-condition-form/string-form/string-form.component';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

// PER-169: a column picked from the list is taken even when its name is already typed in full
describe('Condition form: picking a column whose name is already typed', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;

  const column = (logicalName: string): AttributeModel => ({ logicalName, displayName: '', attributeType: 'String' });
  // "name" is also the start of "name2": the typed text passes through a match on the way to another column
  const columns = [column('name'), column('name2'), column('city')];

  // The key manager of the list reads keyCode
  const keyCodes: { [name: string]: number } = { ArrowDown: 40, Enter: 13 };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(
      [{ logicalName: 'account', displayName: '', entitySetName: 'accounts' }]));
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities')
      .mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [] }));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getAttributes').mockReturnValue(of(columns));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getColumns').mockImplementation(columnsFromAttributes(TestBed.inject(AttributeEntityService)));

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

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  const value = (node: TestNode, name: string) => node.value(name);
  const form = () => fixture.debugElement.query(By.directive(FilterConditionFormComponent)).componentInstance as FilterConditionFormComponent;
  const operatorAndValueShown = () => !!fixture.debugElement.query(By.directive(StringFormComponent));

  function addCondition(attribute?: string, operator?: string, text?: string): TestNode {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    if (attribute) {
      condition.setAttribute(AttributeData.Condition.Attribute, attribute);
      condition.setAttribute(AttributeData.Condition.Operator, operator!);
      condition.setAttribute(AttributeData.Condition.Value, text!);
    }
    return condition;
  }

  function select(node: TestNode): HTMLInputElement {
    nodeTree.selectedNode = node;
    settle();
    return fixture.nativeElement.querySelector('app-filter-condition-form hlm-autocomplete-input input');
  }

  function type(input: HTMLInputElement, text: string): void {
    input.value = text;
    input.dispatchEvent(new Event('input'));
    settle();
  }

  function key(input: HTMLInputElement, name: string): void {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: name, keyCode: keyCodes[name], bubbles: true, cancelable: true }));
    settle();
  }

  function clickOption(logicalName: string): void {
    const option = document.querySelector(`hlm-autocomplete-item[data-value="${logicalName}"]`) as HTMLElement;
    expect(option, `option ${logicalName} of the list`).toBeTruthy();
    option.click();
    settle();
  }

  it('shows the operator and the value after a click on the option that equals the typed text', fakeAsync(() => {
    const condition = addCondition();
    const input = select(condition);
    expect(operatorAndValueShown()).toBe(false);

    type(input, 'name');
    clickOption('name');

    expect(value(condition, 'attribute')).toBe('name');
    expect(form().selectedAttribute$.value?.logicalName).toBe('name');
    expect(operatorAndValueShown()).toBe(true);
    finish();
  }));

  it('shows them after the arrow key and Enter on the option that equals the typed text', fakeAsync(() => {
    const condition = addCondition();
    const input = select(condition);

    type(input, 'name');
    key(input, 'ArrowDown');
    key(input, 'Enter');

    expect(form().selectedAttribute$.value?.logicalName).toBe('name');
    expect(operatorAndValueShown()).toBe(true);
    finish();
  }));

  it('shows them after Enter on a fully typed name with no option highlighted', fakeAsync(() => {
    const condition = addCondition();
    const input = select(condition);

    type(input, 'city');
    key(input, 'Enter');

    expect(form().selectedAttribute$.value?.logicalName).toBe('city');
    expect(operatorAndValueShown()).toBe(true);
    finish();
  }));

  it('resets the operator and the value of the previous column when the new one is picked this way', fakeAsync(() => {
    const condition = addCondition('city', 'like', 'x%');
    const input = select(condition);

    type(input, 'name');
    clickOption('name');

    expect(value(condition, 'attribute')).toBe('name');
    expect(value(condition, 'operator')).toBe('eq');
    expect(value(condition, 'value')).toBeUndefined();
    expect(form().selectedAttribute$.value?.logicalName).toBe('name');
    finish();
  }));

  it('keeps the operator and the value when the column that is already set is picked again', fakeAsync(() => {
    const condition = addCondition('name', 'like', 'x%');
    const input = select(condition);

    type(input, 'name');
    clickOption('name');

    expect(value(condition, 'operator')).toBe('like');
    expect(value(condition, 'value')).toBe('x%');
    expect(form().selectedAttribute$.value?.logicalName).toBe('name');
    finish();
  }));

  it('keeps the operator and the value of the previous column while a name is typed and not confirmed', fakeAsync(() => {
    const condition = addCondition('city', 'like', 'x%');
    const input = select(condition);

    // "name" matches a column on the way to "name2"
    type(input, 'name');

    expect(document.querySelector('hlm-autocomplete-item[data-value="name"]')).toBeTruthy();
    expect(form().selectedAttribute$.value?.logicalName).toBe('city');
    expect(value(condition, 'operator')).toBe('like');
    expect(value(condition, 'value')).toBe('x%');

    type(input, 'name2');
    expect(form().selectedAttribute$.value?.logicalName).toBe('city');
    expect(value(condition, 'operator')).toBe('like');
    expect(value(condition, 'value')).toBe('x%');
    finish();
  }));
});

import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { AttributeData, IAttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { QueryNode } from '../../models/query-node';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { BooleanEntityService } from '../../services/entity-services/boolean-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { PicklistEntityService } from '../../services/entity-services/picklist-entity.service';
import { StatusEntityService } from '../../services/entity-services/status-entity.service';
import { NodeTreeService } from '../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { TreePanelComponent } from '../../tree-panel/tree-panel.component';
import { ControlPanelComponent } from '../control-panel.component';
import { RootFormComponent } from './root-form/root-form.component';

describe('Query forms: a node selected again shows its values', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: NodeTreeService;
  let entity: QueryNode;

  const column = (logicalName: string, attributeType: string) => ({ logicalName, displayName: '', attributeType });
  const options = [{ value: 1, label: 'Active' }, { value: 2, label: 'Inactive' }];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent, TreePanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(
      ['account', 'contact'].map(logicalName => ({ logicalName, displayName: '', entitySetName: logicalName }))));
    const attributeService = TestBed.inject(AttributeEntityService);
    const columns = of([column('name', 'String'), column('statecode', 'State'), column('prioritycode', 'Picklist'),
      column('donotemail', 'Boolean'), column('primarycontactid', 'Lookup'), column('contactid', 'Uniqueidentifier'), column('createdon', 'DateTime')]);
    vi.spyOn(attributeService, 'getAttributes').mockReturnValue(columns);
    vi.spyOn(attributeService, 'getJoinAttributes').mockReturnValue(columns);
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [] }));
    vi.spyOn(TestBed.inject(StatusEntityService), 'getStateOrStatusCodeValues').mockReturnValue(of(options) as never);
    vi.spyOn(TestBed.inject(PicklistEntityService), 'getOptions').mockReturnValue(of(options) as never);
    vi.spyOn(TestBed.inject(BooleanEntityService), 'getBooleanValues').mockReturnValue(of(
      { true: { value: 1, label: 'Yes' }, false: { value: 0, label: 'No' } } as never));

    nodeTree = TestBed.inject(NodeTreeService);
    entity = nodeTree.getNodeTree().value.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function select(node: QueryNode): void {
    nodeTree.selectedNode$ = node;
    settle();
  }

  /** What the field with this id displays: the text of an input, of a closed select, or the state of a checkbox. */
  function shown(id: string): string {
    const element = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('#' + id);
    if (element instanceof HTMLInputElement) {
      return element.value;
    }
    if (element!.getAttribute('role') === 'checkbox') {
      return element!.getAttribute('aria-checked')!;
    }
    return element!.querySelector('[data-slot=select-value]')?.textContent.trim() ?? element!.textContent.trim();
  }

  /** Selects the node, another one of a different kind, then the node again, and reads its fields. */
  function expectFields(node: QueryNode, expected: { [id: string]: string }): void {
    const other = node === entity ? nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity) : entity;
    const read = () => Object.keys(expected).reduce((values, id) => ({ ...values, [id]: shown(id) }), {});

    select(node);
    expect(read(), 'selected for the first time').toEqual(expected);
    select(other);
    select(node);
    expect(read(), 'selected again').toEqual(expected);

    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function add(nodeName: string, attributes: [IAttributeData, string][], parent = entity): QueryNode {
    const node = nodeTree.addNode(nodeName, parent);
    for (const [attribute, value] of attributes) {
      node.setAttribute(attribute, value);
    }
    return node;
  }

  const condition = (attribute: string, operator: string, value: string) => add(QueryNodeData.Condition.NodeName, [
    [AttributeData.Condition.Attribute, attribute], [AttributeData.Condition.Operator, operator], [AttributeData.Condition.Value, value]]);

  it('fetch shows the error of an invalid top under the field', fakeAsync(() => {
    const fetch = nodeTree.getNodeTree().value.root;
    fetch.setAttribute(AttributeData.Root.Top, 'abc');
    select(entity);
    select(fetch);
    settle();

    const input = (fixture.nativeElement as HTMLElement).querySelector('#root-top');
    expect(input!.getAttribute('aria-invalid')).toBe('true');
    expect(input!.getAttribute('aria-describedby')).toBe('error-top');
    expect((fixture.nativeElement as HTMLElement).querySelector('#error-top')!.textContent)
      .toContain('Must be a whole number from 1 to 5000 (now "abc").');
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('fetch does not erase a number that is not complete (PER-248)', fakeAsync(() => {
    select(nodeTree.getNodeTree().value.root);
    const form: RootFormComponent = fixture.debugElement.query(By.directive(RootFormComponent)).componentInstance;
    form.topFormControl.setValue('10');
    const setValue = vi.spyOn(form.topFormControl, 'setValue');

    // A number input gives null while it holds '-' or '1e'
    form.topFormControl.setValue(null);
    settle();

    expect(setValue).toHaveBeenCalledTimes(1);
    expect(form.topFormControl.value).toBeNull();
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('entity', fakeAsync(() => {
    expectFields(entity, { 'entity-name': 'account' });
  }));

  it('attribute', fakeAsync(() => {
    const node = add(QueryNodeData.Attribute.NodeName, [[AttributeData.Attribute.Name, 'name'], [AttributeData.Attribute.Alias, 'n']]);
    expectFields(node, { 'attribute-name': 'name', 'attribute-alias': 'n' });
  }));

  it('order', fakeAsync(() => {
    const node = add(QueryNodeData.Order.NodeName, [[AttributeData.Order.Attribute, 'name'], [AttributeData.Order.Desc, 'true']]);
    expectFields(node, { 'order-attribute': 'name', 'descending-checkbox': 'true' });
  }));

  it('link-entity', fakeAsync(() => {
    const node = add(QueryNodeData.Link.NodeName, [[AttributeData.Link.Entity, 'contact'], [AttributeData.Link.From, 'contactid'],
      [AttributeData.Link.To, 'primarycontactid'], [AttributeData.Link.Type, 'outer'], [AttributeData.Link.Alias, 'c']]);
    expectFields(node, {
      'link-entity-name': 'contact', 'link-from-attribute': 'contactid', 'link-to-attribute': 'primarycontactid',
      'link-type': 'outer', 'link-alias': 'c'
    });
  }));

  it('condition with a text value', fakeAsync(() => {
    expectFields(condition('name', 'like', 'x%'), { 'condition-attribute': 'name', 'string-operator': 'Like', 'string-value': 'x%' });
  }));

  it('condition with a state value: the selects show the labels', fakeAsync(() => {
    expectFields(condition('statecode', 'eq', '1'), { 'condition-attribute': 'statecode', 'status-operator': 'Equal', 'status-value': 'Active (1)' });
  }));

  it('condition with a picklist value', fakeAsync(() => {
    expectFields(condition('prioritycode', 'eq', '2'), { 'condition-attribute': 'prioritycode', 'picklist-operator': 'Equal', 'picklist-value': 'Inactive (2)' });
  }));

  it('condition with a boolean value', fakeAsync(() => {
    expectFields(condition('donotemail', 'eq', '1'), { 'condition-attribute': 'donotemail', 'boolean-operator': 'Equal', 'boolean-value': 'Yes (1)' });
  }));

  it('condition with a boolean value spelled true or false in the XML: the select shows the option and the node keeps the text', fakeAsync(() => {
    for (const [value, label] of [['true', 'Yes (1)'], ['True', 'Yes (1)'], ['false', 'No (0)'], ['FALSE', 'No (0)'], ['1', 'Yes (1)'], ['0', 'No (0)']]) {
      const node = condition('donotemail', 'eq', value);
      select(node);
      expect(shown('boolean-value'), value).toBe(label);
      expect(node.findAttribute(AttributeData.Condition.Value.EditorName)!.value$.value, value).toBe(value);
      nodeTree.removeNode(node);
    }
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('condition with a boolean value that is no option: the select shows the text', fakeAsync(() => {
    expectFields(condition('donotemail', 'eq', 'maybe'), { 'boolean-value': 'maybe' });
  }));

  it('condition with on and a date and time from XML: the input shows the day and the node keeps the time', fakeAsync(() => {
    for (const operator of ['on', 'on-or-after', 'on-or-before']) {
      const node = condition('createdon', operator, '2026-01-05T10:30:00');
      select(node);
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#scalar-value');
      expect(input!.type, operator).toBe('date');
      expect(input!.value, operator).toBe('2026-01-05');
      expect(node.findAttribute(AttributeData.Condition.Value.EditorName)!.value$.value, operator).toBe('2026-01-05T10:30:00');
      nodeTree.removeNode(node);
    }
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('condition with on: a pick in the input is written as a day', fakeAsync(() => {
    const node = condition('createdon', 'on', '2026-01-05T10:30:00');
    select(node);
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#scalar-value');
    input!.value = '2026-02-03';
    input!.dispatchEvent(new Event('input'));
    settle();
    expect(node.findAttribute(AttributeData.Condition.Value.EditorName)!.value$.value).toBe('2026-02-03');
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('condition with a date value from XML: the input shows it and the node keeps it', fakeAsync(() => {
    for (const [value, shownValue] of [['2026-01-01', '2026-01-01T00:00'], ['2026-01-01T10:30:00Z', '2026-01-01T10:30'],
      ['2026-01-01T10:30:00+02:00', '2026-01-01T10:30'], ['2026-01-01T10:30:15', '2026-01-01T10:30:15']]) {
      const node = condition('createdon', 'eq', value);
      select(node);
      expect(shown('scalar-value'), value).toBe(shownValue);
      expect(node.findAttribute(AttributeData.Condition.Value.EditorName)!.value$.value, value).toBe(value);
      nodeTree.removeNode(node);
    }
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('condition with a date value: a pick in the input is written to the node', fakeAsync(() => {
    const node = condition('createdon', 'eq', '2026-01-01');
    select(node);
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#scalar-value');
    input!.value = '2026-02-03T04:05';
    input!.dispatchEvent(new Event('input'));
    settle();
    expect(node.findAttribute(AttributeData.Condition.Value.EditorName)!.value$.value).toBe('2026-02-03T04:05');
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('condition with a lookup value', fakeAsync(() => {
    const id = '00000000-0000-0000-0000-000000000001';
    expectFields(condition('primarycontactid', 'eq', id), { 'condition-attribute': 'primarycontactid', 'scalar-operator': 'Equal', 'scalar-value': id });
  }));

  it('filter', fakeAsync(() => {
    const node = add(QueryNodeData.Filter.NodeName, [[AttributeData.Filter.Type, 'or']]);
    expectFields(node, { 'filter-type': 'Or' });
  }));

  it('root', fakeAsync(() => {
    const root = nodeTree.getNodeTree().value.root;
    root.setAttribute(AttributeData.Root.Top, '10');
    root.setAttribute(AttributeData.Root.DataSource, 'retained');
    expectFields(root, { 'root-top': '10', 'root-data-source': 'Retained (long-term retention)' });
  }));

  it('root with data source bin', fakeAsync(() => {
    const root = nodeTree.getNodeTree().value.root;
    root.setAttribute(AttributeData.Root.DataSource, 'bin');
    expectFields(root, { 'root-data-source': 'Deleted (recycle bin)' });
  }));
});

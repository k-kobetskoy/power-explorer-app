import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { ControlPanelComponent } from '../control-panel/control-panel.component';
import { AttributeFormComponent } from '../control-panel/query-forms/attribute-form/attribute-form.component';
import { FilterConditionFormComponent } from '../control-panel/query-forms/filter-condition-form/filter-condition-form.component';
import { MultiValueFormComponent } from '../control-panel/query-forms/filter-condition-form/multi-value-form/multi-value-form.component';
import { OptionValueFormComponent } from '../control-panel/query-forms/filter-condition-form/option-value-form/option-value-form.component';
import { StringFormComponent } from '../control-panel/query-forms/filter-condition-form/string-form/string-form.component';
import { LinkEntityFormComponent } from '../control-panel/query-forms/link-entity-form/link-entity-form.component';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { NodeFactoryService } from '../services/attribute-services/node-factory.service';
import { AttributeEntityService } from '../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../services/entity-services/link-entity.service';
import { PicklistEntityService } from '../services/entity-services/picklist-entity.service';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { readTree } from './bridge';
import { Command, setAttribute, setConditionColumn, setOperator, wrapInLink } from './commands';
import { patchTree } from './patcher';

/**
 * An old form is open and a command changes the tree through the patcher. "Old form is stale" tests record what
 * the form does today, so they pass while it does not follow the model.
 */
describe('PER-236 prototype: old forms under the patcher', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: NodeTreeService;
  let entity: QueryNode;
  let joinColumnsFor: string[];

  const column = (logicalName: string, attributeType: string): AttributeModel => ({ logicalName, displayName: '', attributeType });
  const columns = [column('name', 'String'), column('industry', 'Picklist'), column('accountid', 'Uniqueidentifier')];

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ControlPanelComponent], providers: [...provideQueryBuilderTesting()] });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(['account', 'contact', 'opportunity']
      .map(name => ({ logicalName: name, displayName: name, entitySetName: `${name}s` }))));
    const attributeService = TestBed.inject(AttributeEntityService);
    joinColumnsFor = [];
    vi.spyOn(attributeService, 'getAttributes').mockReturnValue(of(columns));
    vi.spyOn(attributeService, 'getJoinAttributes').mockImplementation((entityName: string) => {
      joinColumnsFor.push(entityName);
      return of(columns);
    });
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities')
      .mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [] }));
    vi.spyOn(TestBed.inject(PicklistEntityService), 'getOptions').mockReturnValue(of([{ value: 1, label: 'Retail' }]));

    nodeTree = TestBed.inject(NodeTreeService);
    entity = nodeTree.getNodeTree().value.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
    tick(500);
    fixture.detectChanges();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function find<T>(type: new (...args: any[]) => T): T | undefined {
    return fixture.debugElement.query(By.directive(type))?.componentInstance;
  }

  const element = <T extends HTMLElement>(id: string) => (fixture.nativeElement as HTMLElement).querySelector<T>(`#${id}`);
  const valueIn = (node: QueryNode, name: string) => node.findAttribute(name)?.value$.value;

  function type(field: HTMLInputElement, value: string): void {
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }

  function openCondition(attribute: string, operator: string, value: string): QueryNode {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    condition.setAttribute(AttributeData.Condition.Attribute, attribute);
    condition.setAttribute(AttributeData.Condition.Operator, operator);
    condition.setAttribute(AttributeData.Condition.Value, value);
    settle();
    return condition;
  }

  /**
   * Applies the command through the patcher and returns what was written to the tree while it ran and for a while
   * after it, by anything but the patcher itself.
   */
  function send(command: Command) {
    const factory = TestBed.inject(NodeFactoryService);
    const root = nodeTree.getNodeTree().value.root;
    const previous = readTree(root, null);
    const next = command(previous);
    const writes = vi.spyOn(QueryNode.prototype, 'setAttribute');
    let changes = 0;
    const subscription = nodeTree.treeChanged$.subscribe(() => changes++);

    const report = patchTree({ nodeTree, factory }, previous, next);
    settle();
    subscription.unsubscribe();
    const formWrites = writes.mock.calls.length;
    writes.mockRestore();

    expect(report.foreignWrites, 'writes during the patch').toBe(0);
    expect(formWrites, 'setAttribute calls during and after the patch').toBe(0);
    expect(changes, 'treeChanged$ emissions').toBe(1);
    expect(readTree(root, null), 'the old tree is the computed one').toEqual(next);
  }

  describe('condition form: operator', () => {
    let condition: QueryNode;
    let form: FilterConditionFormComponent;
    let inputs: StringFormComponent;
    let field: HTMLInputElement;

    function open(): void {
      condition = openCondition('name', 'eq', 'abcdef');
      form = find(FilterConditionFormComponent)!;
      inputs = find(StringFormComponent)!;
      field = element<HTMLInputElement>('string-value')!;
      field.focus();
      field.setSelectionRange(3, 3);
    }

    function expectSameFormAndFocus(): void {
      expect(find(FilterConditionFormComponent)).toBe(form);
      expect(find(StringFormComponent)).toBe(inputs);
      expect(element('string-value')).toBe(field);
      expect(document.activeElement).toBe(field);
      expect(nodeTree.selectedNode).toBe(condition);
    }

    it('P5 eq to like: same form, focus and cursor stay, nothing is written back', fakeAsync(() => {
      open();
      send(setOperator(condition.id, 'like'));

      expectSameFormAndFocus();
      expect(field.selectionStart).toBe(3);
      expect(inputs.operatorFormControl.value).toBe('like');
      expect(field.value).toBe('abcdef');
      finish();
    }));

    it('P5 eq to like: old form is stale, the wildcard hint does not appear', fakeAsync(() => {
      open();
      send(setOperator(condition.id, 'like'));

      expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('as wildcard');
      finish();
    }));

    it('P5 eq to in: old form is stale, the single value input stays and no value list appears', fakeAsync(() => {
      open();
      send(setOperator(condition.id, 'in'));

      expectSameFormAndFocus();
      expect(inputs.operatorFormControl.value).toBe('in');
      expect(find(MultiValueFormComponent)).toBeUndefined();
      type(field, 'typed into a dead field');
      tick(100);
      expect(condition.findAttribute('value')).toBeUndefined();
      finish();
    }));

    it('P5 eq to null: old form is stale, typing in the left value input writes a value again', fakeAsync(() => {
      open();
      send(setOperator(condition.id, 'null'));

      expectSameFormAndFocus();
      type(field, 'x');
      tick(100);
      expect(valueIn(condition, 'value')).toBe('x');
      finish();
    }));
  });

  describe('condition form: column', () => {
    it('P5 column with reset: same form and focus, nothing written back, but the value inputs of the old column stay', fakeAsync(() => {
      const condition = openCondition('name', 'like', 'abc');
      const form = find(FilterConditionFormComponent)!;
      const field = element<HTMLInputElement>('condition-attribute')!;
      field.focus();

      send(setConditionColumn(condition.id, 'industry', { reset: true }));

      expect(find(FilterConditionFormComponent)).toBe(form);
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe('industry');
      expect(find(OptionValueFormComponent)).toBeUndefined();
      expect(find(StringFormComponent)).toBeDefined();
      expect(form.selectedAttribute$.value?.logicalName).toBe('name');
      finish();
    }));
  });

  describe('link form: a link inserted above the open link', () => {
    it('P5 same form and focus, nothing written back, and the form follows the new parent', fakeAsync(() => {
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      link.setAttribute(AttributeData.Link.Entity, 'contact');
      link.setAttribute(AttributeData.Link.From, 'name');
      link.setAttribute(AttributeData.Link.To, 'accountid');
      link.setAttribute(AttributeData.Link.Alias, 'pc');
      const child = nodeTree.addNode(QueryNodeData.Attribute.NodeName, link);
      child.setAttribute(AttributeData.Attribute.Name, 'name');
      nodeTree.selectedNode$ = link;
      settle();
      const form = find(LinkEntityFormComponent)!;
      let parentName = '';
      const names = form.parentName$.subscribe(name => parentName = name);
      const field = element<HTMLInputElement>('link-alias')!;
      field.focus();
      field.setSelectionRange(1, 1);
      expect(parentName).toBe('account');
      joinColumnsFor = [];

      send(wrapInLink(link.id, 'model-wrap', { name: 'opportunity', from: 'accountid', to: 'accountid' }));

      expect(find(LinkEntityFormComponent)).toBe(form);
      expect(element('link-alias')).toBe(field);
      expect(document.activeElement).toBe(field);
      expect(field.selectionStart).toBe(1);
      expect(nodeTree.selectedNode).toBe(link);
      expect(link.parent!.id).toBe('model-wrap');
      expect([link.level, child.level]).toEqual([3, 4]);
      expect(parentName).toBe('opportunity');
      expect(joinColumnsFor).toContain('opportunity');
      expect([field.value, element<HTMLInputElement>('link-to-attribute')!.value]).toEqual(['pc', 'accountid']);
      names.unsubscribe();
      finish();
    }));
  });

  describe('a delayed write of an old form', () => {
    it('P5 attribute form: a value typed less than 50 ms before a command overwrites what the command wrote', fakeAsync(() => {
      const node = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      node.setAttribute(AttributeData.Attribute.Name, 'name');
      settle();
      expect(find(AttributeFormComponent)).toBeDefined();
      type(element<HTMLInputElement>('attribute-alias')!, 'typed');

      const factory = TestBed.inject(NodeFactoryService);
      const previous = readTree(nodeTree.getNodeTree().value.root, null);
      patchTree({ nodeTree, factory }, previous, setAttribute(node.id, 'alias', 'from command')(previous));
      expect(valueIn(node, 'alias')).toBe('from command');
      tick(100);

      expect(valueIn(node, 'alias')).toBe('typed');
      finish();
    }));
  });
});

import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { firstValueFrom, of } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { queryText } from '../../services/query-model-testing';
import { ControlPanelComponent } from '../control-panel.component';
import { EntityFormComponent } from './entity-form/entity-form.component';
import { FilterConditionFormComponent } from './filter-condition-form/filter-condition-form.component';
import { MultiValueFormComponent } from './filter-condition-form/multi-value-form/multi-value-form.component';
import { StringFormComponent } from './filter-condition-form/string-form/string-form.component';
import { FilterFormComponent } from './filter-form/filter-form.component';
import { LinkEntityFormComponent } from './link-entity-form/link-entity-form.component';
import { setTyping } from './helpers/suggestions';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

describe('Query forms when the selected node changes', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;

  const column = (logicalName: string): AttributeModel => ({ logicalName, displayName: '', attributeType: 'String' });
  const columns: { [entity: string]: AttributeModel[] } = {
    account: [column('name'), column('city'), column('primarycontactid')],
    contact: [column('fullname'), column('parentcustomerid')],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    // Metadata as an environment would answer it; spied before the tree asks for it
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' },
    ]));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'getAttributes').mockImplementation((name: string) => of(columns[name] ?? []));
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getJoinAttributes').mockImplementation((name: string) => of(columns[name] ?? []));
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [] }));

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

  const xml = () => queryText();
  const value = (node: TestNode, name: string) => node.value(name);

  function addCondition(parent: TestNode, attribute?: string, operator?: string, text?: string): TestNode {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, parent);
    if (attribute) {
      condition.setAttribute(AttributeData.Condition.Attribute, attribute);
    }
    if (operator) {
      condition.setAttribute(AttributeData.Condition.Operator, operator);
    }
    if (text) {
      condition.setAttribute(AttributeData.Condition.Value, text);
    }
    return condition;
  }

  function typeInto(selector: string, text: string): HTMLInputElement {
    const input: HTMLInputElement = fixture.nativeElement.querySelector(selector);
    input.value = text;
    input.dispatchEvent(new Event('input'));
    return input;
  }

  const attributeInput = 'app-filter-condition-form hlm-autocomplete-input input';

  function confirmAttribute(text: string): void {
    typeInto(attributeInput, text).dispatchEvent(new Event('change', { bubbles: true }));
    settle();
  }

  describe('condition', () => {
    it('gets the default operator when it is created', fakeAsync(() => {
      const condition = addCondition(entity);

      expect(value(condition, 'operator')).toBe('eq');
      finish();
    }));

    it('selecting a second condition after the first changes neither of them', fakeAsync(() => {
      const first = addCondition(entity, 'name', 'like', 'x%');
      const second = addCondition(entity, 'city', 'ne', 'Oslo');
      const empty = addCondition(entity);
      const withoutOperator = addCondition(entity, 'name');
      withoutOperator.removeAttribute('operator');
      const before = xml();

      for (const node of [first, second, first, empty, second, withoutOperator, first]) {
        select(node);
        expect(xml()).toBe(before);
      }

      expect(find(StringFormComponent).operatorFormControl.value).toBe('like');
      expect(find(StringFormComponent).valueFormControl.value).toBe('x%');
      finish();
    }));

    it('shows an empty condition empty after a filled one', fakeAsync(() => {
      const filled = addCondition(entity, 'name', 'eq', 'x');
      const empty = addCondition(entity);

      select(filled);
      select(empty);

      expect(find(FilterConditionFormComponent).attributeFormControl.value).toBe('');
      expect(find(StringFormComponent)).toBeUndefined();
      finish();
    }));

    it('shows the multi value input for In on a node of the same type as the previous one', fakeAsync(() => {
      const first = addCondition(entity, 'name', 'eq', 'a');
      const second = addCondition(entity, 'city', 'eq', 'b');
      select(first);
      const form = find(StringFormComponent);
      select(second);
      const next = find(StringFormComponent);
      expect(next).not.toBe(form);

      next.operatorFormControl.setValue('in');
      settle();

      expect(find(MultiValueFormComponent)).toBeDefined();
      expect(value(first, 'value')).toBe('a');
      finish();
    }));

    it('keeps the list of values between operators of the same group', fakeAsync(() => {
      const condition = addCondition(entity, 'name', 'in');
      nodeTree.addValueNode(condition, 'a');
      nodeTree.addValueNode(condition, 'b');
      select(condition);

      find(StringFormComponent).operatorFormControl.setValue('not-in');
      settle();

      expect(xml()).toContain('<value>a</value>');
      expect(xml()).toContain('<value>b</value>');
      finish();
    }));

    it('keeps the value between single value operators', fakeAsync(() => {
      const condition = addCondition(entity, 'name', 'eq', 'a');
      select(condition);

      find(StringFormComponent).operatorFormControl.setValue('ne');

      expect(value(condition, 'value')).toBe('a');
      finish();
    }));

    it('follows eq, in, eq: the inputs match the model and the same text can be typed again', fakeAsync(() => {
      const condition = addCondition(entity, 'name');
      select(condition);
      const form = find(StringFormComponent);
      form.valueFormControl.setValue('abc');

      form.operatorFormControl.setValue('in');
      settle();
      form.operatorFormControl.setValue('eq');
      settle();

      expect(form.valueFormControl.value).toBe('');
      form.valueFormControl.setValue('abc');
      expect(value(condition, 'value')).toBe('abc');
      finish();
    }));

    it('resets operator and value when the user chooses another attribute', fakeAsync(() => {
      const condition = addCondition(entity, 'name', 'like', 'x%');
      select(condition);

      confirmAttribute('city');

      expect(value(condition, 'attribute')).toBe('city');
      expect(value(condition, 'operator')).toBe('eq');
      expect(value(condition, 'value')).toBeUndefined();
      expect(find(StringFormComponent).operatorFormControl.value).toBe('eq');
      expect(find(StringFormComponent).valueFormControl.value).toBe('');
      finish();
    }));

    it('applies an attribute picked from the suggestion list', fakeAsync(() => {
      const condition = addCondition(entity, 'name', 'like', 'x%');
      select(condition);

      const input = typeInto(attributeInput, 'cit');
      // The first round opens the list, which subscribes to the suggestions; the second one lets them arrive
      settle();
      settle();
      const option = Array.from(document.querySelectorAll<HTMLElement>('hlm-autocomplete-item'))
        .find(element => element.textContent.trim().startsWith('city'));
      // The pointer moves onto the option before it clicks, which is what makes it the active one
      option!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      option!.click();
      settle();

      expect(value(condition, 'attribute')).toBe('city');
      expect(value(condition, 'operator')).toBe('eq');
      expect(value(condition, 'value')).toBeUndefined();
      finish();
    }));

    it('keeps operator and value while a longer name passes through another attribute name', fakeAsync(() => {
      const condition = addCondition(entity, 'city', 'like', 'x%');
      select(condition);

      typeInto(attributeInput, 'name');
      settle();
      expect(value(condition, 'operator')).toBe('like');
      confirmAttribute('namex');
      confirmAttribute('city');

      expect(value(condition, 'operator')).toBe('like');
      expect(value(condition, 'value')).toBe('x%');
      finish();
    }));

    describe('a column that the entity does not have (PER-189)', () => {
      const clearButton = () => fixture.nativeElement
        .querySelector('#condition-attribute').closest('hlm-autocomplete-input').querySelector('button[aria-label="Clear"]') as HTMLButtonElement;

      function clearColumn(): void {
        clearButton().click();
        settle();
      }

      it('hides Operator and Value when the name is confirmed, and keeps them in the node and in the XML', fakeAsync(() => {
        const condition = addCondition(entity, 'name', 'like', 'x%');
        select(condition);
        expect(find(StringFormComponent)).toBeDefined();

        confirmAttribute('nam');

        expect(find(StringFormComponent)).toBeUndefined();
        expect(value(condition, 'attribute')).toBe('nam');
        expect(value(condition, 'operator')).toBe('like');
        expect(value(condition, 'value')).toBe('x%');
        expect(xml()).toContain('<condition attribute="nam" operator="like" value="x%"');
        finish();
      }));

      it('shows them again with what they held when the name is fixed', fakeAsync(() => {
        const condition = addCondition(entity, 'name', 'like', 'x%');
        select(condition);
        confirmAttribute('nam');

        confirmAttribute('name');

        expect(find(StringFormComponent).operatorFormControl.value).toBe('like');
        expect(find(StringFormComponent).valueFormControl.value).toBe('x%');
        expect(xml()).toContain('<condition attribute="name" operator="like" value="x%"');
        finish();
      }));

      it('keeps them when another column is chosen instead of the unknown name', fakeAsync(() => {
        const condition = addCondition(entity, 'nam', 'like', 'x%');
        select(condition);
        expect(find(StringFormComponent)).toBeUndefined();

        confirmAttribute('city');

        expect(value(condition, 'operator')).toBe('like');
        expect(value(condition, 'value')).toBe('x%');
        expect(find(StringFormComponent).valueFormControl.value).toBe('x%');
        finish();
      }));

      it('keeps the values of In, and the column of a comparison with another column', fakeAsync(() => {
        const list = addCondition(entity, 'name', 'in');
        nodeTree.addValueNode(list, 'a');
        nodeTree.addValueNode(list, 'b');
        const comparison = addCondition(entity, 'name', 'eq');
        comparison.removeAttribute('value');
        comparison.setAttribute(AttributeData.Condition.ValueOf, 'city');

        for (const condition of [list, comparison]) {
          select(condition);
          confirmAttribute('nam');
          select(entity);
          select(condition);
        }

        expect(xml()).toContain('<value>a</value>');
        expect(xml()).toContain('<value>b</value>');
        expect(value(comparison, 'valueof')).toBe('city');
        finish();
      }));

      it('opens without Operator and Value and writes nothing, also after a return to the node', fakeAsync(() => {
        const unknown = addCondition(entity, 'nam', 'like', 'x%');
        const other = addCondition(entity, 'city', 'eq', 'Oslo');
        const before = xml();

        for (const node of [unknown, other, unknown]) {
          select(node);
          expect(xml()).toBe(before);
        }

        expect(find(StringFormComponent)).toBeUndefined();
        expect(find(FilterConditionFormComponent).attributeFormControl.value).toBe('nam');
        finish();
      }));

      it('shows the error of the hidden Value in the block of errors without an input', fakeAsync(() => {
        const condition = addCondition(entity, 'nam', 'eq');
        select(condition);
        const input: HTMLInputElement = fixture.nativeElement.querySelector(attributeInput);
        input.focus();
        input.blur();
        settle();

        expect(fixture.nativeElement.querySelector('app-unplaced-errors').textContent).toContain(`Operator 'eq' needs a value.`);
        finish();
      }));

      it('resets Operator and Value, and the column of a comparison, when the column is cleared with the button', fakeAsync(() => {
        const condition = addCondition(entity, 'name', 'eq');
        condition.removeAttribute('value');
        condition.setAttribute(AttributeData.Condition.ValueOf, 'city');
        select(condition);

        clearColumn();

        expect(value(condition, 'attribute')).toBe('');
        expect(value(condition, 'operator')).toBe('eq');
        expect(condition.value('value')).toBeUndefined();
        expect(condition.value('valueof')).toBeUndefined();
        expect(find(StringFormComponent)).toBeUndefined();
        finish();
      }));

      it('resets them when the text is erased and the field is left', fakeAsync(() => {
        const condition = addCondition(entity, 'name', 'like', 'x%');
        select(condition);

        confirmAttribute('');

        expect(value(condition, 'operator')).toBe('eq');
        expect(condition.value('value')).toBeUndefined();
        expect(find(StringFormComponent)).toBeUndefined();
        finish();
      }));

      it('resets them when an unknown name is cleared, and removes the values of In', fakeAsync(() => {
        const condition = addCondition(entity, 'nam', 'in');
        nodeTree.addValueNode(condition, 'a');
        select(condition);

        clearColumn();

        expect(value(condition, 'operator')).toBe('eq');
        expect(xml()).not.toContain('<value>');
        finish();
      }));

      it('does not reset a condition that has no column in the XML, however often its form is opened or confirmed', fakeAsync(() => {
        const condition = addCondition(entity, undefined, 'like', 'x%');
        const other = addCondition(entity, 'city', 'eq', 'Oslo');
        const before = xml();

        select(condition);
        select(other);
        select(condition);
        confirmAttribute('');

        expect(xml()).toBe(before);
        expect(value(condition, 'operator')).toBe('like');
        expect(value(condition, 'value')).toBe('x%');
        finish();
      }));

      it('still resets from one known column to another', fakeAsync(() => {
        const condition = addCondition(entity, 'name', 'like', 'x%');
        select(condition);

        confirmAttribute('city');

        expect(value(condition, 'operator')).toBe('eq');
        expect(condition.value('value')).toBeUndefined();
        finish();
      }));
    });
  });

  it('shows the default type for an empty filter after a filter with "or"', fakeAsync(() => {
    const orFilter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    orFilter.setAttribute(AttributeData.Filter.Type, 'or');
    orFilter.setAttribute(AttributeData.Filter.IsQuickFind, 'true');
    const empty = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);

    select(orFilter);
    const form = find(FilterFormComponent);
    expect(form.filterTypeFormControl.value).toBe('or');
    select(empty);

    const next = find(FilterFormComponent);
    expect(next).not.toBe(form);
    expect(next.filterTypeFormControl.value).toBe('and');
    expect(next.isQuickFindFieldsFormControl.value).toBe(false);
    expect(empty.attributes).toEqual([]);
    finish();
  }));

  describe('link-entity', () => {
    const names = (list: AttributeModel[]) => list.map(attribute => attribute.logicalName);

    function latest(stream: 'filteredToAttributes$' | 'filteredFromAttributes$'): string[] {
      let result!: string[];
      const subscription = find(LinkEntityFormComponent)[stream].subscribe(list => result = names(list));
      tick(100);
      subscription.unsubscribe();
      return result;
    }

    it('offers the columns of a valid parent as "To Attribute", and of the linked entity as "From"', fakeAsync(() => {
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      select(link);
      expect(latest('filteredToAttributes$')).toEqual(names(columns['account']).sort());

      find(LinkEntityFormComponent).entityNameFormControl.setValue('contact');
      find(LinkEntityFormComponent).commitEntityName('contact');
      settle();

      expect(latest('filteredFromAttributes$')).toEqual(names(columns['contact']).sort());
      finish();
    }));

    it('shows nothing of the previous link and lets the clear action remove the name', fakeAsync(() => {
      const first = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      first.setAttribute(AttributeData.Link.Entity, 'contact');
      first.setAttribute(AttributeData.Link.Alias, 'c');
      const second = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      second.setAttribute(AttributeData.Link.Entity, 'account');
      const before = xml();

      select(first);
      select(second);

      const form = find(LinkEntityFormComponent);
      expect(form.aliasFormControl.value).toBe('');
      expect(xml()).toBe(before);

      // What the clear button does
      form.clearEntity();
      expect(value(second, 'name')).toBe('');
      finish();
    }));

    it('reads the relationship list from one shared stream', fakeAsync(() => {
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      select(link);
      const form = find(LinkEntityFormComponent);

      let first: unknown;
      let second: unknown;
      const subscriptions = [
        form.filteredRelations$.subscribe(result => first = result),
        form.filteredRelations$.subscribe(result => second = result),
      ];
      // A search term makes the filter build a new object on every run of the pipeline
      form.entityNameFormControl.setValue('acc');

      expect(second).toBe(first);
      subscriptions.forEach(subscription => subscription.unsubscribe());
      finish();
    }));
  });

  describe('entity', () => {
    function suggestions(): string[] {
      let result!: string[];
      const subscription = find(EntityFormComponent).filteredEntities$
        .subscribe(list => result = list.map(item => item.logicalName));
      tick(100);
      subscription.unsubscribe();
      return result;
    }

    it('finds "account" when the user searches "Account"', fakeAsync(() => {
      select(entity);
      const form = find(EntityFormComponent);
      let result!: string[];
      const subscription = form.filteredEntities$.subscribe(list => result = list.map(item => item.logicalName));

      setTyping(form.entityForm.get('name')!, true);
      form.entityForm.get('name')!.setValue('Account');
      tick(100);

      expect(result).toEqual(['account']);
      subscription.unsubscribe();
      finish();
    }));

    it('offers suggestions again when the node is selected again', fakeAsync(() => {
      select(entity);
      select(nodeTree.root);
      select(entity);

      expect(find(EntityFormComponent).entityForm.get('name')!.value).toBe('account');
      // A field the user has not typed in lists everything, its entity first
      expect(suggestions()).toEqual(['account', 'contact']);
      finish();
    }));
  });
});

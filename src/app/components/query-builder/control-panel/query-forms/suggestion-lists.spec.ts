import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject, of } from 'rxjs';
import { map } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { RelationshipModel, RelationshipType } from 'src/app/models/incoming/link/link-entity-response-model';
import { AttributeData, IAttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { ControlPanelComponent } from '../control-panel.component';
import { LinkEntityFormComponent } from './link-entity-form/link-entity-form.component';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

// PER-152: a filled field opens a full list; typing filters it, best match first; a pick or a close makes it full again
describe('Suggestion lists of the forms', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;

  const column = (logicalName: string): AttributeModel => ({ logicalName, displayName: '', attributeType: 'String' });
  // The order of the API is not alphabetical
  const columns = ['zip', 'name2', 'city', 'name'].map(column);
  const entities = ['systemuser', 'contact', 'accountnote', 'account']
    .map(logicalName => ({ logicalName, displayName: '', entitySetName: logicalName }));

  const relation = (type: RelationshipType, schema: string, referencing: string, referencingAttribute: string,
    referenced: string, referencedAttribute: string): RelationshipModel => ({
    SchemaName: schema, RelationshipType: type,
    ReferencingEntityName: referencing, ReferencingAttribute: referencingAttribute,
    ReferencedEntityName: referenced, ReferencedAttribute: referencedAttribute,
    ReferencingEntityNavigationPropertyName: '', ReferencedEntityNavigationPropertyName: '',
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(entities));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'getAttributes').mockReturnValue(of(columns));
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getJoinAttributes').mockReturnValue(of(columns));
    vi.spyOn(attributeService, 'getJoinColumns').mockImplementation((name: string, loading?: Subject<boolean>) =>
      attributeService.getJoinAttributes(name, loading).pipe(map(usable => ({ usable, unsupported: [] }))));
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({
      OneToManyRelationships: [relation(RelationshipType.OneToMany, 'contact_customer_accounts', 'contact', 'parentcustomerid', 'account', 'accountid')],
      ManyToOneRelationships: [
        relation(RelationshipType.ManyToOne, 'account_primary_contact', 'account', 'primarycontactid', 'contact', 'contactid'),
        relation(RelationshipType.ManyToOne, 'account_createdby', 'account', 'createdby', 'systemuser', 'systemuserid')
      ]
    }));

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

  function child(tag: string, values: [IAttributeData, string][]): TestNode {
    const node = nodeTree.addNode(tag, entity);
    values.forEach(([attribute, text]) => node.setAttribute(attribute, text));
    return node;
  }

  const input = (id: string) => fixture.nativeElement.querySelector(`#${id}`) as HTMLInputElement;
  // The key of an option: the column or entity, or the relationship of a relationship list
  const shown = () => Array.from(document.querySelectorAll('hlm-autocomplete-item'))
    .map(option => (option.getAttribute('data-link-option') ?? option.getAttribute('data-value'))!.replace('entity:', ''));

  function open(field: HTMLInputElement): void {
    field.click();
    settle();
  }

  function type(field: HTMLInputElement, text: string): void {
    field.value = text;
    field.dispatchEvent(new Event('input'));
    settle();
  }

  function pick(key: string): void {
    const option = Array.from(document.querySelectorAll('hlm-autocomplete-item'))
      .find(item => (item.getAttribute('data-link-option') ?? item.getAttribute('data-value'))!.replace('entity:', '') === key) as HTMLElement;
    expect(option, `option ${key} of the list`).toBeTruthy();
    option.click();
    // The query is read in a microtask: the zone renders after it, and the list starts to close with that render
    flushMicrotasks();
    settle();
  }

  /** Open the filled field, type, pick, open again: the list is full, filtered, closed, full with the pick first. */
  function listBehavesLikeThis(field: () => HTMLInputElement, steps: { full: string[]; typed: string; filtered: string[]; picked: string; fullAfterPick: string[] }): void {
    open(field());
    expect(shown(), 'the filled field opens the full list').toEqual(steps.full);

    type(field(), steps.typed);
    expect(shown(), `typed "${steps.typed}"`).toEqual(steps.filtered);

    pick(steps.picked);
    expect(shown(), 'after the pick').toEqual([]);

    open(field());
    expect(shown(), 'the next opening').toEqual(steps.fullAfterPick);
  }

  it('Entity form: opens full with the entity first, filters, and is full again after a pick', fakeAsync(() => {
    nodeTree.selectedNode = entity;
    settle();

    listBehavesLikeThis(() => input('entity-name'), {
      full: ['account', 'accountnote', 'contact', 'systemuser'],
      typed: 'acc', filtered: ['account', 'accountnote'],
      picked: 'accountnote', fullAfterPick: ['accountnote', 'account', 'contact', 'systemuser']
    });
    finish();
  }));

  it('Attribute form: opens full with the column first, also after a pick', fakeAsync(() => {
    nodeTree.selectedNode = child(QueryNodeData.Attribute.NodeName, [[AttributeData.Attribute.Name, 'name2']]);
    settle();

    listBehavesLikeThis(() => input('attribute-name'), {
      full: ['name2', 'city', 'name', 'zip'],
      typed: 'name', filtered: ['name', 'name2'],
      picked: 'name', fullAfterPick: ['name', 'city', 'name2', 'zip']
    });
    finish();
  }));

  it('Order form: opens full with the column first, also after a pick', fakeAsync(() => {
    nodeTree.selectedNode = child(QueryNodeData.Order.NodeName, [[AttributeData.Order.Attribute, 'name2']]);
    settle();

    listBehavesLikeThis(() => input('order-attribute'), {
      full: ['name2', 'city', 'name', 'zip'],
      typed: 'name', filtered: ['name', 'name2'],
      picked: 'name', fullAfterPick: ['name', 'city', 'name2', 'zip']
    });
    finish();
  }));

  it('Condition form: opens full with the column first, also after a pick', fakeAsync(() => {
    nodeTree.selectedNode = child(QueryNodeData.Condition.NodeName, [
      [AttributeData.Condition.Attribute, 'name2'], [AttributeData.Condition.Operator, 'eq'], [AttributeData.Condition.Value, 'x']
    ]);
    settle();

    listBehavesLikeThis(() => input('condition-attribute'), {
      full: ['name2', 'city', 'name', 'zip'],
      typed: 'name', filtered: ['name', 'name2'],
      picked: 'name', fullAfterPick: ['name', 'city', 'name2', 'zip']
    });
    finish();
  }));

  describe('what a full list commits', () => {
    const value = (node: TestNode, name: string) => node.value(name);
    const enter = (field: HTMLInputElement) => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
      settle();
    };

    /** The pointer moves onto an option and rests there: the list highlights it. */
    const hover = (key: string) => {
      document.querySelector(`hlm-autocomplete-item[data-value="${key}"]`)!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      settle();
    };

    const columnForms: [string, string, string, [IAttributeData, string][]][] = [
      ['Attribute', QueryNodeData.Attribute.NodeName, 'attribute-name', [[AttributeData.Attribute.Name, 'name2']]],
      ['Order', QueryNodeData.Order.NodeName, 'order-attribute', [[AttributeData.Order.Attribute, 'name2']]],
      ['Condition', QueryNodeData.Condition.NodeName, 'condition-attribute',
        [[AttributeData.Condition.Attribute, 'name2'], [AttributeData.Condition.Operator, 'eq'], [AttributeData.Condition.Value, 'x']]]
    ];
    for (const [form, tag, id, values] of columnForms) {
      const attribute = values[0][0].EditorName;

      it(`${form} form: Enter takes the typed column, not the one under the resting pointer`, fakeAsync(() => {
        const node = child(tag, values);
        nodeTree.selectedNode = node;
        settle();
        const field = input(id);

        open(field);
        hover('city');
        enter(field);
        expect(value(node, attribute)).toBe('name2');

        open(field);
        type(field, 'name');
        hover('name2');
        enter(field);
        expect(value(node, attribute)).toBe('name');
        expect(field.value).toBe('name');
        finish();
      }));
    }

    it('Entity form: Enter with nothing highlighted keeps the entity, a click on another option takes it', fakeAsync(() => {
      nodeTree.selectedNode = entity;
      settle();
      const field = input('entity-name');
      open(field);
      expect(shown()[0]).toBe('account');

      enter(field);
      expect(value(entity, 'name')).toBe('account');
      expect(shown()).toEqual([]);

      open(field);
      pick('contact');
      expect(value(entity, 'name')).toBe('contact');
      finish();
    }));

    it('Condition form: Enter with nothing highlighted keeps the column, the operator and the value, a click on another option takes it', fakeAsync(() => {
      const condition = child(QueryNodeData.Condition.NodeName, [
        [AttributeData.Condition.Attribute, 'name2'], [AttributeData.Condition.Operator, 'like'], [AttributeData.Condition.Value, 'x%']
      ]);
      nodeTree.selectedNode = condition;
      settle();
      const field = input('condition-attribute');
      open(field);
      expect(shown()[0]).toBe('name2');

      enter(field);
      expect(value(condition, 'attribute')).toBe('name2');
      expect(value(condition, 'operator')).toBe('like');
      expect(value(condition, 'value')).toBe('x%');

      open(field);
      pick('city');
      expect(value(condition, 'attribute')).toBe('city');
      expect(value(condition, 'operator')).toBe('eq');
      finish();
    }));
  });

  describe('Link entity form', () => {
    const link = () => child(QueryNodeData.Link.NodeName, [
      [AttributeData.Link.Entity, 'contact'], [AttributeData.Link.From, 'name2'], [AttributeData.Link.To, 'name2']
    ]);
    const form = () => fixture.debugElement.query(By.directive(LinkEntityFormComponent)).componentInstance as LinkEntityFormComponent;

    it('Entity, all entities: opens full with the entity first, filters, and is full again after a pick', fakeAsync(() => {
      nodeTree.selectedNode = link();
      settle();
      form().onModeChange('all');
      settle();

      listBehavesLikeThis(() => input('link-entity-name'), {
        full: ['contact', 'account', 'accountnote', 'systemuser'],
        typed: 'acc', filtered: ['account', 'accountnote'],
        picked: 'accountnote', fullAfterPick: ['accountnote', 'account', 'contact', 'systemuser']
      });
      finish();
    }));

    it('Entity, relationships: the relationship of the node is first in its group, and the search ranks by entity', fakeAsync(() => {
      nodeTree.selectedNode = child(QueryNodeData.Link.NodeName, [
        [AttributeData.Link.Entity, 'systemuser'], [AttributeData.Link.From, 'systemuserid'], [AttributeData.Link.To, 'createdby']
      ]);
      settle();
      form().onModeChange('relationships');
      settle();

      listBehavesLikeThis(() => input('link-entity-name'), {
        full: ['1:N:contact_customer_accounts', 'N:1:account_createdby', 'N:1:account_primary_contact'],
        typed: 'contact', filtered: ['1:N:contact_customer_accounts', 'N:1:account_primary_contact'],
        picked: 'N:1:account_primary_contact',
        fullAfterPick: ['1:N:contact_customer_accounts', 'N:1:account_primary_contact', 'N:1:account_createdby']
      });
      finish();
    }));

    it('From: opens full with the column first, also after a pick', fakeAsync(() => {
      nodeTree.selectedNode = link();
      settle();

      listBehavesLikeThis(() => input('link-from-attribute'), {
        full: ['name2', 'city', 'name', 'zip'],
        typed: 'name', filtered: ['name', 'name2'],
        picked: 'name', fullAfterPick: ['name', 'city', 'name2', 'zip']
      });
      finish();
    }));

    it('To: opens full with the column first, also after a pick', fakeAsync(() => {
      nodeTree.selectedNode = link();
      settle();

      listBehavesLikeThis(() => input('link-to-attribute'), {
        full: ['name2', 'city', 'name', 'zip'],
        typed: 'name', filtered: ['name', 'name2'],
        picked: 'name', fullAfterPick: ['name', 'city', 'name2', 'zip']
      });
      finish();
    }));
  });

  describe('closing the list without a pick', () => {
    it('Escape ends the filter: the next opening is full, and typing filters from the first letter', fakeAsync(() => {
      nodeTree.selectedNode = child(QueryNodeData.Attribute.NodeName, [[AttributeData.Attribute.Name, 'name2']]);
      settle();
      const field = input('attribute-name');
      open(field);
      type(field, 'cit');
      expect(shown()).toEqual(['city']);

      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      settle();
      expect(shown()).toEqual([]);

      type(field, 'zi');
      expect(shown()).toEqual(['zip']);

      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      settle();
      open(field);
      expect(shown().length).toBe(columns.length);
      finish();
    }));

    it('a field whose text is erased lists everything, ranked by name', fakeAsync(() => {
      nodeTree.selectedNode = child(QueryNodeData.Attribute.NodeName, [[AttributeData.Attribute.Name, 'name2']]);
      settle();
      const field = input('attribute-name');
      open(field);

      type(field, '');

      expect(shown()).toEqual(['city', 'name', 'name2', 'zip']);
      finish();
    }));
  });
});

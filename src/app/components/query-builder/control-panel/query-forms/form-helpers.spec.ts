import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BrnTooltip } from '@spartan-ng/brain/tooltip';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { Observable, of, throwError } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { RelationshipModel, RelationshipType } from 'src/app/models/incoming/link/link-entity-response-model';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { TreePanelComponent } from '../../tree-panel/tree-panel.component';
import { ControlPanelComponent } from '../control-panel.component';
import { AttributeFormComponent } from './attribute-form/attribute-form.component';
import { FilterConditionFormComponent } from './filter-condition-form/filter-condition-form.component';
import { ScalarValueFormComponent } from './filter-condition-form/scalar-value-form/scalar-value-form.component';
import { SUGGESTION_LIMIT } from './helpers/suggestions';
import { LinkEntityFormComponent } from './link-entity-form/link-entity-form.component';
import { NodeActionsComponent } from './node-actions/node-actions.component';
import { OrderFormComponent } from './order-form/order-form.component';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

const column = (logicalName: string, attributeType = 'String'): AttributeModel => ({ logicalName, displayName: '', attributeType });

describe('Query forms: metadata of the parent entity, suggestions and node actions', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;
  let columns: { [entity: string]: AttributeModel[] };

  const many = (count: number) => Array.from({ length: count }, (_, index) => column(`column${index}`));
  const relations = (type: RelationshipType, count: number): RelationshipModel[] =>
    Array.from({ length: count }, (_, index) => ({
      SchemaName: `relation${index}`, RelationshipType: type,
      ReferencedEntityName: 'contact', ReferencingEntityName: 'contact',
      ReferencedAttribute: 'contactid', ReferencingAttribute: 'contactid',
      ReferencedEntityNavigationPropertyName: '', ReferencingEntityNavigationPropertyName: '',
    }));

  beforeEach(() => {
    columns = {
      account: [column('name'), column('createdon', 'DateTime')],
      contact: [column('fullname')],
      large: many(SUGGESTION_LIMIT * 3),
    };
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent, TreePanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(
      ['account', 'contact', 'large', 'broken', ...many(SUGGESTION_LIMIT * 3).map(item => item.logicalName)]
        .map(logicalName => ({ logicalName, displayName: '', entitySetName: logicalName }))));
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({
      OneToManyRelationships: relations(RelationshipType.OneToMany, SUGGESTION_LIMIT * 2),
      ManyToOneRelationships: relations(RelationshipType.ManyToOne, 3),
    }));
    const attributeService = TestBed.inject(AttributeEntityService);
    const load = (name: string): Observable<AttributeModel[]> =>
      name === 'broken' ? throwError(() => new Error('no metadata')) : of(columns[name] ?? []);
    vi.spyOn(attributeService, 'getAttributes').mockImplementation(load);
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getJoinAttributes').mockImplementation(load);

    nodeTree = testQuery();
    entity = nodeTree.root.next!;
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

  const nameEntity = (name: string) => entity.setAttribute(AttributeData.Entity.Name, name);

  /** The list a suggestion stream holds now; the returned function reads later emissions. */
  function watch(stream$: Observable<{ logicalName: string }[]>): () => string[] {
    let result: string[];
    // Unsubscribed by the form when the fixture is destroyed, or garbage collected with it
    stream$.subscribe(list => result = list.map(item => item.logicalName));
    return () => {
      tick(100);
      return result;
    };
  }

  const lists: { form: string, create: () => TestNode, suggestions: () => Observable<AttributeModel[]> }[] = [
    {
      form: 'attribute',
      create: () => nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity),
      suggestions: () => find(AttributeFormComponent).filteredAttributes$
    },
    {
      form: 'order',
      create: () => nodeTree.addNode(QueryNodeData.Order.NodeName, entity),
      suggestions: () => find(OrderFormComponent).filteredAttributes$
    },
    {
      form: 'condition',
      create: () => nodeTree.addNode(QueryNodeData.Condition.NodeName, entity),
      suggestions: () => find(FilterConditionFormComponent).filteredAttributes$
    },
    {
      form: 'link "To Attribute"',
      create: () => nodeTree.addNode(QueryNodeData.Link.NodeName, entity),
      suggestions: () => find(LinkEntityFormComponent).filteredToAttributes$
    },
  ];

  for (const list of lists) {
    describe(`columns in the ${list.form} form`, () => {
      it('follow the name of the parent entity as it appears and changes', fakeAsync(() => {
        select(list.create());
        const shown = watch(list.suggestions());

        nameEntity('account');
        expect(shown()).toEqual(['createdon', 'name']);
        nameEntity('contact');
        expect(shown()).toEqual(['fullname']);
        finish();
      }));

      it('still follow it after a failed load', fakeAsync(() => {
        vi.spyOn(console, 'error').mockReturnValue(undefined);
        nameEntity('broken');
        select(list.create());
        const shown = watch(list.suggestions());
        expect(shown()).toEqual([]);

        nameEntity('contact');
        expect(shown()).toEqual(['fullname']);
        finish();
      }));

      it('are limited', fakeAsync(() => {
        nameEntity('large');
        select(list.create());

        expect(watch(list.suggestions())().length).toBe(SUGGESTION_LIMIT);
        finish();
      }));
    });
  }

  it('limits the entities of the entity form', fakeAsync(() => {
    select(entity);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('app-entity-form input');
    // The list opens on the arrow key; there is no text to filter by yet
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    settle();

    expect(document.querySelectorAll('hlm-autocomplete-item').length).toBe(SUGGESTION_LIMIT);
    finish();
  }));

  it('limits every list of the link form, relationships of both kinds together', fakeAsync(() => {
    nameEntity('account');
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
    link.setAttribute(AttributeData.Link.Entity, 'large');
    select(link);
    const form = find(LinkEntityFormComponent);

    expect(watch(form.filteredEntities$)().length).toBeLessThanOrEqual(SUGGESTION_LIMIT);
    form.fromAttributeFormControl.setValue('');
    expect(watch(form.filteredFromAttributes$)().length).toBe(SUGGESTION_LIMIT);

    let oneToMany!: number;
    let manyToOne!: number;
    form.filteredRelations$.subscribe(result => {
      oneToMany = result.oneToMany.length;
      manyToOne = result.manyToOne.length;
    });
    form.entityNameFormControl.setValue('');
    tick(100);

    expect(manyToOne).toBe(3);
    expect(oneToMany).toBe(SUGGESTION_LIMIT - 3);
    finish();
  }));

  it('shows a date and time input and its operators for a date column', fakeAsync(() => {
    nameEntity('account');
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    condition.setAttribute(AttributeData.Condition.Attribute, 'createdon');
    condition.setAttribute(AttributeData.Condition.Value, '2026-01-31T10:30');
    select(condition);

    const form = find(ScalarValueFormComponent);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('app-scalar-value-form input');
    expect(input.type).toBe('datetime-local');
    expect(input.value).toBe('2026-01-31T10:30');
    expect(form.operators.map(operator => operator.value)).toContain('on-or-after');
    finish();
  }));

  it('adds an empty sibling of the same type and says so', fakeAsync(() => {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    condition.setAttribute(AttributeData.Condition.Attribute, 'name');
    select(condition);
    const actions = fixture.debugElement.query(By.directive(NodeActionsComponent));
    const button = actions.queryAll(By.directive(HlmTooltip)).find(candidate => candidate.nativeElement.getAttribute('aria-label') === 'Add another condition');
    expect(button!.injector.get(BrnTooltip).brnTooltip()).toBe('Add another condition');

    button!.nativeElement.click();
    settle();

    const added = condition.next;
    expect(added!.nodeName).toBe(QueryNodeData.Condition.NodeName);
    expect(added!.parent).toBe(entity);
    expect(added!.value(AttributeData.Condition.Attribute.EditorName)).toBeUndefined();
    finish();
  }));

  it('offers the actions of a tree row by its node type', fakeAsync(() => {
    nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
    const tree = TestBed.createComponent(TreePanelComponent);
    tree.detectChanges();

    const rows: HTMLElement[] = Array.from(tree.nativeElement.querySelectorAll('.tree-row'));
    const labels = rows.map(row => Array.from(row.querySelectorAll('button'), button => button.getAttribute('aria-label')));

    // fetch, entity, attribute
    expect(labels).toEqual([[], ['More actions', 'Delete node'], ['Turn off', 'Add another attribute', 'More actions', 'Delete node']]);
    tree.destroy();
    finish();
  }));

  it('runs a tree row action without selecting that row', fakeAsync(() => {
    const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
    select(entity);
    const tree = TestBed.createComponent(TreePanelComponent);
    tree.detectChanges();
    const selected: TestNode[] = [];
    const sub = nodeTree.selectedNode$.subscribe(node => selected.push(node));
    const click = (selector: string) => {
      const rows = tree.nativeElement.querySelectorAll('.tree-row');
      rows[2].querySelector(selector).click();
      settle();
      tree.detectChanges();
    };

    click('.add-sibling-button');
    const added = attribute.next;
    expect(added!.nodeName).toBe(QueryNodeData.Attribute.NodeName);
    expect(selected).toEqual([entity, added]);

    click('.remove-button');
    expect(entity.next).toBe(added);
    expect(selected).toEqual([entity, added]);
    sub.unsubscribe();
    tree.destroy();
    finish();
  }));

  it('offers to add an entity once it is removed while the root stays selected', fakeAsync(() => {
    select(nodeTree.root);
    const quickActions = () => Array.from(fixture.nativeElement.querySelectorAll('app-quick-actions button'),
      (button: HTMLElement) => button.textContent.trim());
    expect(quickActions()).toEqual([]);

    nodeTree.removeNode(entity);
    settle();

    expect(quickActions()).toContain(QueryNodeData.Entity.NodeName);
    finish();
  }));

  describe('node toolbar', () => {
    const toolbar = () => fixture.nativeElement.querySelector('.node-toolbar') as HTMLElement;
    const addButtons = () => Array.from(fixture.nativeElement.querySelectorAll('.node-toolbar .quick-actions button'),
      (button: HTMLElement) => button.textContent.trim());
    const hasNodeActions = () => !!fixture.nativeElement.querySelector('.node-toolbar app-node-actions');

    it('shows add buttons and node actions in one row for an attribute, without a form header', fakeAsync(() => {
      select(nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity));
      expect(toolbar()).toBeTruthy();
      expect(addButtons()).toEqual([]);
      expect(hasNodeActions()).toBe(true);
      expect(fixture.nativeElement.querySelector('.form-header')).toBeNull();
      finish();
    }));

    it('shows add buttons and only the delete action for the entity', fakeAsync(() => {
      select(entity);
      expect(addButtons().length).toBeGreaterThan(0);
      expect(fixture.nativeElement.querySelector('.node-toolbar [aria-label="Delete node"]')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('.node-toolbar [aria-label^="Add another"]')).toBeNull();
      expect(fixture.nativeElement.querySelector('.quick-actions').getAttribute('role')).toBe('group');
      finish();
    }));

    it('shows only the node actions for a value', fakeAsync(() => {
      const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
      const value = nodeTree.addNode(QueryNodeData.Value.NodeName, condition);
      select(value);
      expect(toolbar()).toBeTruthy();
      expect(addButtons()).toEqual([]);
      expect(hasNodeActions()).toBe(true);
      finish();
    }));

    it('shows only the entity button for a root without an entity and nothing with one', fakeAsync(() => {
      const root = nodeTree.root;
      select(root);
      expect(toolbar()).toBeNull();

      nodeTree.removeNode(entity);
      settle();
      expect(addButtons()).toEqual([QueryNodeData.Entity.NodeName]);
      expect(hasNodeActions()).toBe(false);
      finish();
    }));
  });
});

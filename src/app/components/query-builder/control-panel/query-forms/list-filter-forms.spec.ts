import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Observable, map, of, take } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { ManyToManyModel, RelationshipModel, RelationshipType } from 'src/app/models/incoming/link/link-entity-response-model';
import { AttributeData, IAttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { ListFilterState } from '../../models/list-filter';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { columnsFromAttributes } from '../../services/entity-services/columns-testing';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { ListFilterService } from '../../services/list-filter.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { ControlPanelComponent } from '../control-panel.component';
import { AttributeFormComponent } from './attribute-form/attribute-form.component';
import { FilterConditionFormComponent } from './filter-condition-form/filter-condition-form.component';
import { setTyping } from './helpers/suggestions';
import { FilteredRelations, LinkEntityFormComponent } from './link-entity-form/link-entity-form.component';
import { OrderFormComponent } from './order-form/order-form.component';
import { ValueOfFieldComponent } from './shared/valueof-field.component';

/** PER-358: every list of a form leaves out what the filter of the lists hides. */
describe('Lists of the forms with the list filter', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let query: TestQuery;
  let entity: TestNode;
  let hiddenTables: string[];
  let hiddenColumns: { [table: string]: string[] };

  const column = (logicalName: string, attributeType = 'String'): AttributeModel => ({ logicalName, displayName: '', attributeType });
  const columns: { [table: string]: AttributeModel[] } = {
    account: [column('accountid'), column('name'), column('revenue'), column('employees', 'Integer')],
    contact: [column('contactid'), column('fullname'), column('nickname')]
  };
  const keys: { [table: string]: string } = { account: 'accountid', contact: 'contactid', lead: 'leadid', systemuser: 'systemuserid' };

  const relation = (type: RelationshipType, schema: string, referencing: string, referencingAttribute: string,
    referenced: string, referencedAttribute: string): RelationshipModel => ({
    SchemaName: schema, RelationshipType: type,
    ReferencingEntityName: referencing, ReferencingAttribute: referencingAttribute,
    ReferencedEntityName: referenced, ReferencedAttribute: referencedAttribute,
    ReferencingEntityNavigationPropertyName: '', ReferencedEntityNavigationPropertyName: ''
  });
  const accountLead: ManyToManyModel = {
    SchemaName: 'accountleads_association', IntersectEntityName: 'accountleads',
    Entity1LogicalName: 'account', Entity1IntersectAttribute: 'accountid',
    Entity2LogicalName: 'lead', Entity2IntersectAttribute: 'leadid'
  };
  const relationships = {
    LogicalName: 'account',
    OneToManyRelationships: [relation(RelationshipType.OneToMany, 'contact_customer_accounts', 'contact', 'nickname', 'account', 'accountid')],
    ManyToOneRelationships: [relation(RelationshipType.ManyToOne, 'account_createdby', 'account', 'createdby', 'systemuser', 'systemuserid')],
    ManyToManyRelationships: [accountLead]
  };

  const stateOf = (hidden: string[]): ListFilterState =>
    ({ status: 'on', name: 'Contoso Core', shortName: 'Contoso Core', hidden: new Set(hidden) });

  beforeEach(() => {
    hiddenTables = [];
    hiddenColumns = { account: ['revenue', 'employees'], contact: ['nickname'] };

    TestBed.configureTestingModule({ imports: [ControlPanelComponent], providers: [...provideQueryBuilderTesting()] });
    const listFilter = TestBed.inject(ListFilterService);
    vi.spyOn(listFilter, 'tables$').mockImplementation(() => of(stateOf(hiddenTables)));
    vi.spyOn(listFilter, 'columns$').mockImplementation(table => of(stateOf(hiddenColumns[table ?? ''] ?? [])));

    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(Object.keys(keys).map(logicalName =>
      ({ logicalName, displayName: logicalName, entitySetName: `${logicalName}s`, primaryIdAttribute: keys[logicalName] }))));
    const attributes = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributes, 'getAttributes').mockImplementation(table => of(columns[table] ?? []));
    vi.spyOn(attributes, 'getColumns').mockImplementation(columnsFromAttributes(attributes));
    vi.spyOn(attributes, 'getJoinAttributes').mockImplementation(table => of(columns[table] ?? []));
    vi.spyOn(attributes, 'getJoinColumns').mockImplementation(table =>
      attributes.getJoinAttributes(table).pipe(map(usable => ({ usable, unsupported: [] }))));
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of(relationships));

    query = testQuery();
    entity = query.root.next!;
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

  function formOf<T>(node: TestNode, component: new (...args: never[]) => T): T {
    query.selectedNode = node;
    settle();
    return fixture.debugElement.query(By.directive(component)).componentInstance as T;
  }

  function add(kind: string, parent: TestNode, values: [IAttributeData, string][] = []): TestNode {
    const node = query.addNode(kind, parent);
    values.forEach(([attribute, value]) => node.setAttribute(attribute, value));
    return node;
  }

  const addLink = (values: [IAttributeData, string][] = []) => add(QueryNodeData.Link.NodeName, entity, values);

  function addCondition(values: [IAttributeData, string][]): TestNode {
    return add(QueryNodeData.Condition.NodeName, add(QueryNodeData.Filter.NodeName, entity), values);
  }

  function latest<T>(source$: Observable<T>): T {
    let value!: T;
    source$.pipe(take(1)).subscribe(result => value = result);
    return value;
  }

  const names = (list$: Observable<{ logicalName: string }[]>) => latest(list$).map(item => item.logicalName).sort();

  it('Attribute, under the entity and under a link', fakeAsync(() => {
    const own = add(QueryNodeData.Attribute.NodeName, entity);
    const linked = add(QueryNodeData.Attribute.NodeName, addLink([[AttributeData.Link.Entity, 'contact']]));

    const form = formOf(own, AttributeFormComponent);
    expect(names(form.filteredAttributes$)).toEqual(['accountid', 'name']);
    expect(latest(form.attributeFilter$).hidden).toBe(2);

    expect(names(formOf(linked, AttributeFormComponent).filteredAttributes$)).toEqual(['contactid', 'fullname']);
    finish();
  }));

  it('Order', fakeAsync(() => {
    const form = formOf(add(QueryNodeData.Order.NodeName, entity), OrderFormComponent);

    expect(names(form.filteredAttributes$)).toEqual(['accountid', 'name']);
    expect(latest(form.attributeFilter$).hidden).toBe(2);
    finish();
  }));

  it('Condition', fakeAsync(() => {
    const form = formOf(addCondition([]), FilterConditionFormComponent);

    expect(names(form.filteredAttributes$)).toEqual(['accountid', 'name']);
    expect(latest(form.attributeFilter$).hidden).toBe(2);
    finish();
  }));

  describe('valueof', () => {
    function valueofList(value = '') {
      addLink([[AttributeData.Link.Entity, 'contact'], [AttributeData.Link.Alias, 'c']]);
      const condition = addCondition([
        [AttributeData.Condition.Attribute, 'name'], [AttributeData.Condition.Operator, 'eq'], [AttributeData.Condition.ValueOf, value]
      ]);
      const view = latest(formOf(condition, ValueOfFieldComponent).view$);
      return {
        ...view,
        columns: view.groups.map(group => group.columns.map(item => item.logicalName).sort()),
        notes: view.groups.map(group => group.note)
      };
    }

    it('filters each group by the columns of its table, and counts only those of the type', fakeAsync(() => {
      const list = valueofList();

      expect(list.columns).toEqual([['accountid'], ['contactid', 'fullname']]);
      // Not `employees`: it is no column for a String condition
      expect(list.filter.hidden).toBe(2);
      finish();
    }));

    it('keeps the column the field holds', fakeAsync(() => {
      const list = valueofList('revenue');

      expect(list.columns[0]).toEqual(['accountid', 'revenue']);
      expect(list.filter.hidden).toBe(1);
      finish();
    }));

    it('says that the filter hides all the columns of a table', fakeAsync(() => {
      hiddenColumns['contact'] = ['contactid', 'fullname', 'nickname'];

      const list = valueofList();

      expect(list.notes[1]).toBe('Contoso Core hides the String columns of contact.');
      finish();
    }));
  });

  describe('Link', () => {
    function relationsOf(link: TestNode) {
      const form = formOf(link, LinkEntityFormComponent);
      const read = () => {
        const relations: FilteredRelations = latest(form.filteredRelations$);
        return {
          tables: relations.groups.flatMap(group => group.options.map(option => `${group.kind} ${option.entity}`)),
          hidden: relations.filter.hidden,
          empty: relations.filter.empty
        };
      };
      return { form, read };
    }

    it('leaves out the relationships whose table on the other end is hidden', fakeAsync(() => {
      hiddenTables = ['systemuser', 'lead'];

      const { read } = relationsOf(addLink());

      expect(read()).toEqual({ tables: ['1:N contact'], hidden: 2, empty: false });
      finish();
    }));

    it('judges an N:N relationship by the far table, not by the intersect one', fakeAsync(() => {
      hiddenTables = ['accountleads', 'systemuser'];

      const { read } = relationsOf(addLink());

      expect(read()).toEqual({ tables: ['1:N contact', 'N:N lead'], hidden: 1, empty: false });
      finish();
    }));

    it('counts only the hidden relationships that the typed text finds', fakeAsync(() => {
      hiddenTables = ['systemuser', 'lead'];
      const { form, read } = relationsOf(addLink());

      setTyping(form.entityNameFormControl, true);
      form.entityNameFormControl.setValue('user');
      tick(100);
      expect(read()).toEqual({ tables: [], hidden: 1, empty: true });

      form.entityNameFormControl.setValue('contact');
      tick(100);
      expect(read()).toEqual({ tables: ['1:N contact'], hidden: 0, empty: false });
      finish();
    }));

    it('keeps the relationships with the table of the link', fakeAsync(() => {
      hiddenTables = ['contact', 'systemuser'];

      const { read } = relationsOf(addLink([
        [AttributeData.Link.Entity, 'contact'], [AttributeData.Link.From, 'nickname'], [AttributeData.Link.To, 'accountid']
      ]));

      expect(read()).toEqual({ tables: ['1:N contact', 'N:N lead'], hidden: 1, empty: false });
      finish();
    }));

    it('leaves the hidden tables out of All entities', fakeAsync(() => {
      hiddenTables = ['systemuser', 'lead'];
      const form = formOf(addLink(), LinkEntityFormComponent);

      form.onModeChange('all');
      settle();

      expect(names(form.filteredEntities$)).toEqual(['account', 'contact']);
      expect(latest(form.entityFilter$).hidden).toBe(2);
      finish();
    }));

    it('filters From by the linked table and To by the parent one', fakeAsync(() => {
      const form = formOf(addLink([[AttributeData.Link.Entity, 'contact']]), LinkEntityFormComponent);

      expect(names(form.filteredFromAttributes$)).toEqual(['contactid', 'fullname']);
      expect(latest(form.fromFilter$).hidden).toBe(1);
      expect(names(form.filteredToAttributes$)).toEqual(['accountid', 'name']);
      expect(latest(form.toFilter$).hidden).toBe(2);
      finish();
    }));
  });
});

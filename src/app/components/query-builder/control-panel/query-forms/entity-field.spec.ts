import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { of } from 'rxjs';
import { DuplicateAttributesService, DUPLICATE_ATTRIBUTES_STORAGE_KEY } from 'src/app/services/duplicate-attributes.service';
import { AttributeData } from '../../models/constants/attribute-data';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { EditorTextService } from '../../services/editor-text.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { queryText } from '../../services/query-model-testing';
import { UnparsedEditsService } from '../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../services/unparsed-edits-testing';
import { XmlParseService } from '../../services/xml-parsing-services/xml-parse.service';
import { ControlPanelComponent } from '../control-panel.component';
import { TreePanelComponent } from '../../tree-panel/tree-panel.component';
import { FilterConditionFormComponent } from './filter-condition-form/filter-condition-form.component';
import { OrderFormComponent } from './order-form/order-form.component';
import { ScalarValueFormComponent } from './filter-condition-form/scalar-value-form/scalar-value-form.component';
import { StringFormComponent } from './filter-condition-form/string-form/string-form.component';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

// PER-142: the Entity field of a condition and an order, and the hints of the forms
describe('Entity field and hints of the forms', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let editorText: EditorTextService;
  let dialog: FakeDialogService;
  let view: EditorView;

  const COLUMNS: { [entity: string]: { [name: string]: string } } = {
    account: { name: 'String', city: 'String', accountid: 'Uniqueidentifier' },
    // `name` is a whole number here and `fullname` exists only here
    contact: { name: 'Integer', fullname: 'String', contactid: 'Uniqueidentifier' },
    lead: { name: 'String', subject: 'String' }
  };

  const link = (attributes: string, body = '') => `<link-entity ${attributes} from="parentcustomerid" to="accountid">${body}</link-entity>`;
  const condition = (attributes = 'attribute="name" operator="eq" value="abc"') => `<condition ${attributes} />`;
  const query = (body: string) => `<fetch><entity name="account"><attribute name="name" />${body}</entity></fetch>`;

  beforeEach(() => {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent, TreePanelComponent],
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(
      Object.keys(COLUMNS).map(logicalName => ({ logicalName, displayName: '', entitySetName: logicalName }))));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'hasActiveEnvironment', 'get').mockReturnValue(true);
    vi.spyOn(TestBed.inject(EntityEntityService), 'hasActiveEnvironment', 'get').mockReturnValue(true);
    const columnsOf = (entity: string) => of(Object.entries(COLUMNS[entity] ?? {})
      .map(([logicalName, attributeType]) => ({ logicalName, displayName: '', attributeType })));
    vi.spyOn(attributeService, 'getAttributes').mockImplementation(columnsOf);
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getJoinAttributes').mockImplementation(columnsOf);
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [] }));

    nodeTree = testQuery();
    parseService = TestBed.inject(XmlParseService);
    editorText = TestBed.inject(EditorTextService);
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

  afterEach(() => view?.destroy());

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    tick(50);
  }

  const nodes = (tag: string): TestNode[] => nodeTree.nodes().filter(node => node.tagName === tag);
  const firstCondition = () => nodes('condition')[0];
  const value = (node: TestNode, name: string) => node.value(name);
  const element = () => fixture.nativeElement as HTMLElement;
  const xmlText = () => queryText();

  function select(node: TestNode): void {
    nodeTree.selectedNode = node;
    settle();
  }

  const trigger = () => element().querySelector('button#column-entity') as HTMLButtonElement | null;
  const fieldText = () => trigger()?.textContent.replace(/\s+/g, ' ').trim();
  const note = () => element().querySelector('[role=note]')?.textContent.replace(/\s+/g, ' ').trim() ?? null;
  const entityError = () => element().querySelector('#error-entityname')?.textContent.trim() ?? null;
  const attributeError = () => element().querySelector('#error-attribute')?.textContent.trim() ?? null;
  const items = () => [...document.querySelectorAll('hlm-select-item')] as HTMLElement[];
  const textOf = (item: HTMLElement) => [...item.querySelectorAll('span')].map(span => span.textContent.trim()).filter(Boolean).join(' ');
  const itemTexts = () => items().map(textOf);

  function open(): void {
    trigger()!.click();
    settle();
  }

  function choose(text: string): void {
    if (!items().length) open();
    const item = items().find(candidate => textOf(candidate).startsWith(text));
    expect(item, `the option "${text}"`).toBeTruthy();
    item!.click();
    settle();
  }

  describe('the field', () => {
    it('is not there while the query has no link-entity', fakeAsync(() => {
      parse(query(`<filter>${condition()}</filter>`));
      select(firstCondition());
      expect(trigger()).toBeNull();
      expect(element().querySelector('app-entity-field')?.childElementCount ?? 0).toBe(0);
      finish();
    }));

    it('shows the entity of the condition when there is a link, and lists the entity and the links', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + link('name="lead"') + `<filter>${condition()}</filter>`));
      select(firstCondition());

      expect(fieldText()).toBe('account (main entity)');
      open();
      expect(itemTexts()).toEqual(['account Main entity', 'c contact', 'lead No alias']);
      finish();
    }));

    it('is also on the order form, and takes the columns of the chosen entity', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + '<order attribute="name" />'));
      select(nodes('order')[0]);

      expect(fieldText()).toBe('account (main entity)');
      choose('c');
      expect(value(nodes('order')[0], 'entityname')).toBe('c');
      expect(fieldText()).toBe('c (contact)');
      expect(element().querySelector('app-order-form')).toBeTruthy();
      finish();
    }));

    it('writes the alias to the XML, and the first entry takes entityname out of it', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition()}</filter>`));
      select(firstCondition());

      choose('c');
      expect(value(firstCondition(), 'entityname')).toBe('c');
      expect(xmlText()).toContain('<condition entityname="c" attribute="name"');

      choose('account');
      expect(fieldText()).toBe('account (main entity)');
      expect(xmlText()).not.toContain('entityname');
      finish();
    }));

    it('writes nothing when the form is opened', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition()}</filter>`));
      const before = xmlText();
      select(firstCondition());
      expect(xmlText()).toBe(before);
      finish();
    }));

    it('shows a value from the XML that names no link as it is, with the error under the field and none under Attribute', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition('entityname="zz" attribute="name" operator="eq" value="abc"')}</filter>`));
      select(firstCondition());

      expect(fieldText()).toBe('zz');
      expect(entityError()).toBe(`No link-entity with alias or name 'zz'.`);
      expect(attributeError()).toBeNull();
      expect(trigger()!.getAttribute('aria-invalid')).toBe('true');
      expect(trigger()!.getAttribute('aria-describedby')).toContain('error-entityname');

      open();
      expect(itemTexts()).toEqual(['account Main entity', 'c contact']);
      finish();
    }));

    it('shows the main entity name that is written in the XML without an error', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition('entityname="account" attribute="name" operator="eq" value="abc"')}</filter>`));
      select(firstCondition());

      expect(fieldText()).toBe('account');
      expect(entityError()).toBeNull();
      finish();
    }));

    it('stays after the value is cleared in a query that has no link, so that it does not vanish under the focus', fakeAsync(() => {
      parse(query(`<filter>${condition('entityname="zz" attribute="name" operator="eq" value="abc"')}</filter>`));
      select(firstCondition());
      expect(trigger()).toBeTruthy();

      choose('account');
      expect(value(firstCondition(), 'entityname')).toBe('');
      expect(trigger()).toBeTruthy();
      expect(entityError()).toBeNull();
      finish();
    }));

    it('inside a link-entity is there only when the XML has a value, and says to clear it', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"', `<filter>${condition('attribute="fullname" operator="eq" value="abc"')}<filter>${condition('entityname="c" attribute="fullname" operator="eq" value="abc"')}</filter></filter>`)));
      const [plain, named] = nodes('condition');

      select(plain);
      expect(trigger()).toBeNull();

      select(named);
      expect(fieldText()).toBe('c (contact)');
      expect(entityError()).toBe('A condition inside a link-entity cannot use entityname. Clear Entity.');
      open();
      expect(itemTexts()).toEqual(['contact This link']);
      choose('contact');
      expect(entityError()).toBeNull();
      expect(fieldText()).toBe('contact (this link)');
      finish();
    }));

    it('has an error under the field for an order inside a link-entity', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"', '<order entityname="c" attribute="fullname" />')));
      select(nodes('order')[0]);
      expect(entityError()).toBe('An order inside a link-entity cannot use entityname. Clear Entity.');
      finish();
    }));

    it('disables the entries that cannot be told apart, and says what to do under the field', fakeAsync(() => {
      parse(query(link('name="contact"') + link('name="contact"') + link('name="lead"') + `<filter>${condition()}</filter>`));
      select(firstCondition());

      open();
      expect(itemTexts()).toEqual(['account Main entity', 'contact 2 links without an alias', 'lead No alias']);
      const disabled = items().filter(item => item.hasAttribute('data-disabled'));
      expect(disabled.map(textOf)).toEqual(['contact 2 links without an alias']);
      expect(element().querySelector('#column-entity-note')?.textContent.trim())
        .toBe('2 links to contact have no alias. Set an alias on one of them to choose it here.');
      expect(trigger()!.getAttribute('aria-describedby')).toContain('column-entity-note');

      disabled[0].click();
      settle();
      expect(value(firstCondition(), 'entityname') ?? '').toBe('');
      finish();
    }));

    it('follows the link: another alias is another entry', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition()}</filter>`));
      select(firstCondition());
      choose('c');
      expect(fieldText()).toBe('c (contact)');

      nodes('link-entity')[0].setAttribute(AttributeData.Link.Alias, 'k');
      settle();
      expect(entityError()).toBe(`No link-entity with alias or name 'c'.`);
      expect(value(firstCondition(), 'entityname')).toBe('c');
      finish();
    }));
  });

  describe('changing Entity', () => {
    const valueField = () => element().querySelector('app-string-form, app-scalar-value-form');

    it('keeps the column, the operator and the value, hides their inputs while the new entity lacks the column (PER-189), and does not reset them', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition('attribute="city" operator="like" value="Par%"')}</filter>`));
      select(firstCondition());
      const form = fixture.debugElement.query(By.directive(FilterConditionFormComponent)).componentInstance as FilterConditionFormComponent;
      expect(form.selectedAttribute$.value?.logicalName).toBe('city');

      choose('c');

      expect(value(firstCondition(), 'attribute')).toBe('city');
      expect(value(firstCondition(), 'operator')).toBe('like');
      expect(value(firstCondition(), 'value')).toBe('Par%');
      expect(xmlText()).toContain('<condition entityname="c" attribute="city" operator="like" value="Par%"');
      expect(valueField()).toBeNull();

      choose('account');
      expect(valueField()).toBeTruthy();
      expect(value(firstCondition(), 'operator')).toBe('like');
      expect(value(firstCondition(), 'value')).toBe('Par%');
      finish();
    }));

    it('marks a column that the new entity does not have under Attribute at once, and the way back clears it', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition('attribute="city" operator="eq" value="Paris"')}</filter>`));
      select(firstCondition());
      expect(attributeError()).toBeNull();

      choose('c');
      expect(attributeError()).toBe(`'city' is not a valid attribute.`);
      expect(value(firstCondition(), 'attribute')).toBe('city');
      expect(value(firstCondition(), 'value')).toBe('Paris');
      expect(element().querySelector('app-string-form')).toBeNull();

      choose('account');
      expect(attributeError()).toBeNull();
      expect(element().querySelector('app-string-form')).toBeTruthy();
      expect(value(firstCondition(), 'value')).toBe('Paris');
      finish();
    }));

    it('gives the value field the type of the column in the new entity, keeps the value and shows its format error', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition('attribute="name" operator="eq" value="abc"')}</filter>`));
      select(firstCondition());
      expect(element().querySelector('app-string-form')).toBeTruthy();
      expect(element().querySelector('app-scalar-value-form')).toBeNull();

      choose('c');
      expect(element().querySelector('app-scalar-value-form')).toBeTruthy();
      expect(element().querySelector('app-string-form')).toBeNull();
      expect(fixture.debugElement.query(By.directive(ScalarValueFormComponent))).toBeTruthy();
      expect(value(firstCondition(), 'value')).toBe('abc');
      expect(element().textContent).toContain(`'abc' is not a whole number.`);

      choose('account');
      expect(element().querySelector('app-string-form')).toBeTruthy();
      expect(element().textContent).not.toContain('is not a whole number');
      finish();
    }));

    it('also moves the columns that the Attribute list offers', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition()}</filter>`));
      select(firstCondition());
      const form = fixture.debugElement.query(By.directive(FilterConditionFormComponent)).componentInstance as FilterConditionFormComponent;
      const listed = () => {
        let names: string[] = [];
        form.attributes$.subscribe(attributes => names = attributes.map(attribute => attribute.logicalName)).unsubscribe();
        return names;
      };

      expect(listed()).toEqual(['name', 'city', 'accountid']);
      choose('c');
      expect(listed()).toEqual(['name', 'fullname', 'contactid']);
      finish();
    }));

    it('moves the columns of the order form, and the Hide mode hides what the other orders of that entity use', fakeAsync(() => {
      TestBed.inject(DuplicateAttributesService).setMode('hide');
      try {
        parse(query(link('name="contact" alias="c"') + '<order attribute="name" /><order entityname="c" attribute="fullname" /><order />'));
        select(nodes('order')[2]);
        const form = fixture.debugElement.query(By.directive(OrderFormComponent)).componentInstance as OrderFormComponent;
        const listed = () => {
          let names: string[] = [];
          form.filteredAttributes$.subscribe(attributes => names = attributes.map(attribute => attribute.logicalName)).unsubscribe();
          return names;
        };

        // account: `name` is taken by the first order
        expect(listed()).toEqual(['accountid', 'city']);

        choose('c');
        tick(100);
        // contact: `fullname` is taken by the second order, `name` by the first one only on account
        expect(listed()).toEqual(['contactid', 'name']);
      } finally {
        localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY);
      }
      finish();
    }));
  });

  describe('with edits in the XML editor that the tree does not have', () => {
    it('asks first, and Cancel leaves the Entity as it was', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + `<filter>${condition()}</filter>`));
      select(firstCondition());
      editorText.giveTreeText(queryText());
      registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText);
      editorText.publish(queryText());
      editorText.publish('<fetch top="99" />');
      const before = xmlText();

      choose('c');

      expect(dialog.questions).toEqual([{ reason: 'change' }]);
      expect(xmlText()).toBe(before);
      expect(value(firstCondition(), 'entityname') ?? '').toBe('');

      dialog.answer('cancel');
      flushMicrotasks();
      settle();
      expect(xmlText()).toBe(before);
      expect(value(firstCondition(), 'entityname') ?? '').toBe('');
      expect(fieldText()).toBe('account (main entity)');
      finish();
    }));
  });

  describe('the hints', () => {
    it('are the first thing in the filter, condition and order forms of an outer link, and name the way out', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="outer"',
        `<filter>${condition('attribute="fullname" operator="eq" value="x"')}</filter><order attribute="fullname" />`)));

      const filterHint = 'Applied during the outer join, so it does not remove account rows. ' +
        'To filter them, add a condition to a filter of account with Entity set to c.';
      select(nodes('filter')[0]);
      expect(note()).toBe(filterHint);
      expect(element().querySelector('[role=note]')!.closest('.form-flex')!.firstElementChild!.tagName).toBe('APP-ENTITY-HINT');

      select(firstCondition());
      expect(note()).toBe(filterHint);

      select(nodes('order')[0]);
      expect(note()).toBe('Applied after the orders of account. To sort by this column earlier, add an order to account with Entity set to c.');
      finish();
    }));

    it('go when the link is no longer outer, and come back with it', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="outer"', `<filter>${condition('attribute="fullname" operator="eq" value="x"')}</filter>`)));
      select(nodes('filter')[0]);
      expect(note()).not.toBeNull();

      nodes('link-entity')[0].setAttribute(AttributeData.Link.Type, 'inner');
      settle();
      expect(note()).toBeNull();

      nodes('link-entity')[0].setAttribute(AttributeData.Link.Type, 'outer');
      settle();
      expect(note()).not.toBeNull();
      finish();
    }));

    it('follow the alias of the link', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="outer"', `<filter>${condition('attribute="fullname" operator="eq" value="x"')}</filter>`)));
      select(nodes('filter')[0]);

      nodes('link-entity')[0].setAttribute(AttributeData.Link.Alias, 'contacts');
      settle();
      expect(note()).toContain('with Entity set to contacts.');
      finish();
    }));
  });

  describe('the tree', () => {
    it('shows the entity of a condition and an order before the column', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') +
        `<filter><condition entityname="c" attribute="fullname" operator="eq" value="Smith" /></filter>` +
        '<order entityname="c" attribute="fullname" descending="true" />'));
      const tree = TestBed.createComponent(TreePanelComponent);
      tree.detectChanges();
      tick(100);
      tree.detectChanges();

      const texts = [...tree.nativeElement.querySelectorAll('.tree-row p')].map((p: Element) => p.textContent.replace(/\s+/g, ' ').trim());
      expect(texts).toContain('c.fullname eq Smith');
      expect(texts).toContain('c.fullname Desc');
      tree.destroy();
      finish();
    }));
  });
});

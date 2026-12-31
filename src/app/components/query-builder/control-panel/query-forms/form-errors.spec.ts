import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { of } from 'rxjs';
import { DestroyRef } from '@angular/core';
import { FormErrors, FormErrorsFactory } from './shared/form-errors';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { XmlParseService } from '../../services/xml-parsing-services/xml-parse.service';
import { TreePanelComponent } from '../../tree-panel/tree-panel.component';
import { ControlPanelComponent } from '../control-panel.component';
import { NodeError, describeError } from '../../models/node-errors';
import { QueryChecksService, nodeErrorOf } from '../../services/query-checks.service';
import { By } from '@angular/platform-browser';
import { LinkEntityFormComponent } from './link-entity-form/link-entity-form.component';
import { TestNode, TestQuery, testQuery } from '../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

const ALIAS_RULE_MESSAGE = 'Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.';

describe('Form errors', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let view: EditorView;

  const column = (logicalName: string, attributeType: string) => ({ logicalName, displayName: '', attributeType });
  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent.replace(/\s+/g, ' ');
  const errorOf = (field: string) => element().querySelector('#error-' + field)?.textContent.trim() ?? null;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent, TreePanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(
      ['account', 'contact'].map(logicalName => ({ logicalName, displayName: '', entitySetName: logicalName }))));
    const columns = of([column('name', 'String'), column('accountid', 'Uniqueidentifier')]);
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getAttributes').mockReturnValue(columns);
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getColumns').mockImplementation(columnsFromAttributes(TestBed.inject(AttributeEntityService)));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getJoinAttributes').mockReturnValue(columns);
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [] }));

    nodeTree = testQuery();
    parseService = TestBed.inject(XmlParseService);
    nodeTree.root.next!.setAttribute(AttributeData.Entity.Name, 'account');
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

  function select(node: TestNode): void {
    nodeTree.selectedNode = node;
    settle();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function parse(text: string): TestNode[] {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    return nodeTree.nodes();
  }

  const nodesOf = (tag: string) => nodeTree.nodes().filter(node => node.tagName === tag);

  // Also reads a change of the tree that waits
  const checks = () => TestBed.inject(QueryChecksService);

  function errorsOfNode(node: TestNode): NodeError[] {
    return checks().current()!.byNode.get(node.id)!.problems.map(nodeErrorOf);
  }

  describe('when they show', () => {
    it('a node that was just added shows the error of an empty field only after the user leaves it', fakeAsync(() => {
      const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, nodeTree.root.next);
      select(attribute);
      expect(errorOf('name')).toBeNull();

      const input = element().querySelector('#attribute-name') as HTMLInputElement;
      input.focus();
      input.blur();
      settle();

      expect(errorOf('name')).toContain(`Attribute 'name' is required.`);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toContain('error-name');
      finish();
    }));

    it('typing hides the error again until the field is left', fakeAsync(() => {
      const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, nodeTree.root.next);
      select(attribute);
      const input = element().querySelector('#attribute-name') as HTMLInputElement;
      input.focus();
      input.blur();
      settle();
      expect(errorOf('name')).not.toBeNull();

      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      settle();
      expect(errorOf('name')).toBeNull();
      expect(input.hasAttribute('aria-invalid')).toBe(false);

      input.blur();
      settle();
      expect(errorOf('name')).not.toBeNull();
      finish();
    }));

    it('a node that is opened again shows its errors at once', fakeAsync(() => {
      const entity = nodeTree.root.next;
      const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      select(attribute);
      expect(errorOf('name')).toBeNull();

      select(entity!);
      select(attribute);
      expect(errorOf('name')).toContain(`Attribute 'name' is required.`);
      finish();
    }));

    it('a node that comes from the XML shows its errors at once, also in empty fields', fakeAsync(() => {
      const [, , attribute] = parse('<fetch><entity name="account"><attribute /></entity></fetch>');
      select(attribute);

      expect(errorOf('name')).toContain(`Attribute 'name' is required.`);
      finish();
    }));

    it('a warning of an aggregate field shows under the field, as a warning and not as an error', fakeAsync(() => {
      const [, , attribute] = parse('<fetch aggregate="true"><entity name="account"><attribute name="name" alias="n" aggregate="count" dategrouping="month" /></entity></fetch>');
      select(attribute);

      expect(errorOf('dategrouping')).toContain('Date grouping may have no effect without Group by.');
      expect(element().querySelector('#attribute-date-grouping')?.hasAttribute('aria-invalid')).toBe(false);
      expect(element().querySelector('#error-dategrouping .icon-warning')).not.toBeNull();
      expect(element().querySelector('#error-dategrouping .icon-error')).toBeNull();
      finish();
    }));

    it('an error of a format shows at once, also on a new node', fakeAsync(() => {
      const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, nodeTree.root.next);
      attribute.setAttribute(AttributeData.Attribute.Alias, '1 a');
      select(attribute);

      expect(errorOf('alias')).toContain(ALIAS_RULE_MESSAGE);
      finish();
    }));
  });

  describe('the state of a field', () => {
    let callbacks: (() => void)[];
    const destroy = () => callbacks.forEach(callback => callback());
    const destroyRef = { onDestroy: (callback: () => void) => { callbacks.push(callback); return () => undefined; } } as unknown as DestroyRef;

    beforeEach(() => callbacks = []);
    const messageOf = (errors: FormErrors, field: string) => {
      let latest: string;
      errors.field(field).message$.subscribe(m => latest = m);
      return () => {
        checks().current();
        return latest;
      };
    };

    function newAttribute(): TestNode {
      return nodeTree.addNode(QueryNodeData.Attribute.NodeName, nodeTree.root.next);
    }

    it('shows an error after leave, hides it on reset, and a field of a format at once', () => {
      const attribute = newAttribute();
      attribute.setAttribute(AttributeData.Attribute.Alias, '1 a');
      const errors = TestBed.inject(FormErrorsFactory).create(attribute.id,{ name: 'afterLeave', alias: 'immediately' }, destroyRef);
      const name = messageOf(errors, 'name');
      const alias = messageOf(errors, 'alias');

      expect(name()).toBe('');
      expect(alias()).toContain('Alias must start');
      errors.field('name').leave();
      expect(name()).toContain(`Attribute 'name' is required.`);
      errors.field('name').reset();
      expect(name()).toBe('');
    });

    it('does not count a move inside the field as leaving it', () => {
      const attribute = newAttribute();
      const errors = TestBed.inject(FormErrorsFactory).create(attribute.id,{ name: 'afterLeave' }, destroyRef);
      const name = messageOf(errors, 'name');
      const container = document.createElement('div');
      const inside = document.createElement('button');
      container.appendChild(inside);

      errors.field('name').leave({ currentTarget: container, relatedTarget: inside } as unknown as FocusEvent);
      expect(name()).toBe('');
      errors.field('name').leave({ currentTarget: container, relatedTarget: null } as unknown as FocusEvent);
      expect(name()).not.toBe('');
    });

    it('a field that Enter does not leave, and that typing does not hide, stays as the user left it', () => {
      const attribute = newAttribute();
      const errors = TestBed.inject(FormErrorsFactory).create(attribute.id,{ name: { timing: 'afterLeave', enter: false, hideWhileTyping: false } }, destroyRef);
      const name = messageOf(errors, 'name');

      errors.field('name').enter();
      expect(name()).toBe('');
      errors.field('name').leave();
      errors.field('name').typing();
      expect(name()).not.toBe('');
    });

    it('a node is new until the first form is closed', () => {
      const attribute = newAttribute();
      expect(nodeTree.isNewNode(attribute)).toBe(true);

      const first = TestBed.inject(FormErrorsFactory).create(attribute.id,{ name: 'afterLeave' }, destroyRef);
      expect(messageOf(first, 'name')()).toBe('');
      destroy();

      expect(nodeTree.isNewNode(attribute)).toBe(false);
      expect(messageOf(TestBed.inject(FormErrorsFactory).create(attribute.id,{ name: 'afterLeave' }, destroyRef), 'name')()).not.toBe('');
    });

    it('the node of Parse and the start entity: the entity of a started query is new, a parsed node is not', () => {
      const parsed = parse('<fetch><entity name="account"><attribute /></entity></fetch>')[2];
      expect(nodeTree.isNewNode(parsed)).toBe(false);
    });

    it('puts an error of an attribute that the form has no input for on the last line, with the way to fix it', () => {
      const attribute = newAttribute();
      attribute.setAttribute(AttributeData.Attribute.UserTimeZone, 'maybe');
      const errors = TestBed.inject(FormErrorsFactory).create(attribute.id,{ name: 'afterLeave' }, destroyRef);
      let unplaced!: string[];
      errors.unplaced$.subscribe(lines => unplaced = lines);
      checks().current();

      expect(unplaced).toContain('usertimezone="maybe": The value must be a boolean. No field for it here, edit it in the XML.');
    });

    it('asks for a field that the form does not have', () => {
      const errors = TestBed.inject(FormErrorsFactory).create(newAttribute().id,{ name: 'afterLeave' }, destroyRef);
      expect(() => errors.field('alias')).toThrowError(/no field 'alias'/);
    });
  });

  describe('where they show', () => {
    describe('a column in a link that only filters (PER-70)', () => {
      const xmlOf = (column: string) => `<fetch><entity name="account"><filter><link-entity name="contact" from="parentcustomerid" to="accountid" link-type="any">${column}</link-entity></filter></entity></fetch>`;

      for (const [tag, column, first] of [['attribute', '<attribute name="name" />', 'Attribute'], ['order', '<order attribute="name" />', 'Order']]) {
        it(`${first} says to delete the node, and the tree error has no such ending`, fakeAsync(() => {
          parse(xmlOf(column));
          const node = nodesOf(tag)[0];
          select(node);

          expect(text()).toContain(`${first} is not allowed here: the link to 'contact' only filters the parent rows. Delete this node.`);
          expect(text()).not.toContain('No field for it here');
          const [error] = errorsOfNode(node);
          expect(describeError(node.model, error)).toBe(`${first} is not allowed here: the link to 'contact' only filters the parent rows.`);
          finish();
        }));
      }
    });

    it('an error of the order column is under the field', fakeAsync(() => {
      const [, , order] = parse('<fetch><entity name="account"><order /></entity></fetch>');
      select(order);

      expect(errorOf('attribute')).toContain('Order needs an attribute.');
      finish();
    }));

    it('the alias that collides is under Alias of a link-entity, and the name under Attribute when the attribute has no alias', fakeAsync(() => {
      const nodes = parse(`<fetch><entity name="account">
        <attribute name="name" /><attribute name="name" alias="name" />
        <link-entity name="contact" from="a" to="b" alias="x" /><link-entity name="contact" from="a" to="b" alias="x" />
      </entity></fetch>`);

      select(nodes.filter(node => node.tagName === 'link-entity')[0]);
      expect(errorOf('alias')).toContain(`The alias 'x' is already used by another entity or link-entity`);

      select(nodes.filter(node => node.tagName === 'attribute')[0]);
      expect(errorOf('name')).toContain(`The column name 'name' is used by another attribute`);
      expect(errorOf('alias')).toBeNull();

      select(nodes.filter(node => node.tagName === 'attribute')[1]);
      expect(errorOf('alias')).toContain(`The column name 'name' is used by another attribute`);
      finish();
    }));
  });

  describe('a node that comes from the XML and is opened', () => {
    const marked = (id: string) => element().querySelector(`[aria-invalid="true"][aria-describedby~="error-${id}"]`);

    it('tells a screen reader about the error of a filter, an order and a condition', fakeAsync(() => {
      parse(`<fetch><entity name="account"><order />
        <filter type="xor"><condition attribute="name" operator="zz" value="x" /></filter></entity></fetch>`);

      select(nodesOf('order')[0]);
      expect(marked('attribute'), 'order').not.toBeNull();

      select(nodesOf('filter')[0]);
      expect(marked('type'), 'filter').not.toBeNull();

      select(nodesOf('condition')[0]);
      expect(marked('operator'), 'condition').not.toBeNull();
      finish();
    }));

    it('opens the Advanced block of a link-entity when the error is inside it', fakeAsync(() => {
      parse('<fetch><entity name="account"><link-entity name="contact" from="accountid" to="accountid" intersect="yes" /></entity></fetch>');
      select(nodesOf('link-entity')[0]);

      const form: LinkEntityFormComponent = fixture.debugElement.query(By.directive(LinkEntityFormComponent)).componentInstance;
      expect(form.advancedOpened).toBe(true);
      expect(errorOf('intersect')).toContain('boolean');
      finish();
    }));
  });

  describe('the clear button', () => {
    const clearButton = (inputId: string) => element().querySelector(`#${inputId}`)!.closest('[data-slot=input-group]')!.querySelector<HTMLElement>('button[aria-label^="Clear"]');

    it('hides an error that waits for the user to leave, and the leave brings it back', fakeAsync(() => {
      const [, , attribute] = parse('<fetch><entity name="account"><attribute name="name" /><attribute name="accountid" alias="name" /></entity></fetch>');
      select(attribute);
      expect(errorOf('name')).toContain("The column name 'name' is used by another attribute");

      clearButton('attribute-name')!.click();
      settle();
      expect(errorOf('name')).toBeNull();
      expect(document.activeElement?.id).toBe('attribute-name');

      (document.activeElement as HTMLElement).blur();
      settle();
      expect(errorOf('name')).toContain('Please enter an attribute name');
      finish();
    }));

    it('gives the focus back to the Value of a condition', fakeAsync(() => {
      const [, , , condition] = parse('<fetch><entity name="account"><filter><condition attribute="name" operator="eq" value="x" /></filter></entity></fetch>');
      select(condition);

      clearButton('string-value')!.click();
      settle();

      expect(document.activeElement?.id).toBe('string-value');
      finish();
    }));
  });

  describe('the alias rule', () => {
    it('is not checked on the entity (Dataverse accepts any value there), but is on an attribute and a link-entity', fakeAsync(() => {
      for (const alias of ['1 a', 'a-b']) {
        const [, entity, attribute, link] = parse(`<fetch><entity name="account" alias="${alias}">
          <attribute name="name" alias="${alias}" /><link-entity name="contact" from="a" to="b" alias="${alias}" /></entity></fetch>`);
        settle();

        const messagesOf = (node: TestNode) => errorsOfNode(node).map(error => error.message).join();
        expect(messagesOf(entity), `entity '${alias}'`).toBe('');
        expect(messagesOf(attribute), `attribute '${alias}'`).toContain(ALIAS_RULE_MESSAGE);
        expect(messagesOf(link), `link-entity '${alias}'`).toContain(ALIAS_RULE_MESSAGE);
      }
      finish();
    }));
  });

  describe('every error of a node is on its form', () => {
    it('under a field or on the last lines, for every kind of node', fakeAsync(() => {
      const nodes = parse(`<fetch top="abc">
        <entity name="account" alias="1 a">
          <attribute groupby="maybe" /><attribute name="name" alias="n" aggregate="count" distinct="maybe" />
          <attribute name="name" alias="n" />
          <order descending="maybe" entityname="nolink" />
          <filter type="xor" isquickfindfields="maybe">
            <condition attribute="name" operator="zz" />
            <condition entityname="nolink" attribute="name" operator="between"><value>1</value></condition>
          </filter>
          <link-entity from="a" to="b" link-type="bogus" intersect="maybe" visible="maybe" alias="x" />
          <link-entity name="contact" from="a" to="b" alias="x" />
        </entity>
      </fetch>`);

      const withErrors = nodes.filter(node => errorsOfNode(node).length > 0);
      expect(withErrors.length).toBeGreaterThan(8);

      for (const node of withErrors) {
        select(node);
        for (const error of errorsOfNode(node)) {
          expect(text(), `${node.tagName}: ${error.message}`).toContain(error.message);
        }
      }
      finish();
    }));

    it('also for an entity, whose alias is not an error', fakeAsync(() => {
      const [, entity] = parse('<fetch><entity alias="1 a" /></fetch>');
      settle();

      expect(errorsOfNode(entity).length).toBe(1);
      select(entity);
      expect(text()).toContain(errorsOfNode(entity)[0].message);
      finish();
    }));
  });
});

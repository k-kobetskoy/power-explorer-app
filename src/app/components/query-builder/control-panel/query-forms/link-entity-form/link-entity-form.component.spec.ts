import type { Mock } from 'vitest';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { map, take } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { ManyToManyModel, RelationshipModel, RelationshipType } from 'src/app/models/incoming/link/link-entity-response-model';
import { AttributeData, IAttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { NodeError } from '../../../models/node-errors';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../../services/entity-services/link-entity.service';
import { SessionStore } from 'src/app/services/session-store';
import { LINK_ALIAS_MODE_STORAGE_KEY, LinkAliasModeService } from 'src/app/services/link-alias-mode.service';
import { addNode } from '../../../core/structure-commands';
import { LinkRelationMemory } from './link-relation-memory';
import { QueryChecksService } from '../../../services/query-checks.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { queryText } from '../../../services/query-model-testing';
import { BuilderUiEventsService } from '../../../services/builder-ui-events.service';
import { EditorTextService } from '../../../services/editor-text.service';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../../services/unparsed-edits-testing';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { ControlPanelComponent } from '../../control-panel.component';
import { QueryStore } from '../../../store/query-store';
import { setTyping } from '../helpers/suggestions';
import { AttributeFormComponent } from '../attribute-form/attribute-form.component';
import { FilteredRelations, LinkEntityFormComponent } from './link-entity-form.component';
import { JoinCard, RelationOption, defaultMode, describeJoin, findMatch, offeredRelation, relationOptions } from './link-join';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

const linkTypeError: NodeError = { message: 'The link type is not valid.', field: AttributeData.Link.Type.EditorName, afterLeave: false };

/** The errors the form of one node is given, in place of those of the validation. */
function errorsOfNode(node: TestNode, errors: NodeError[]): BehaviorSubject<NodeError[]> {
  const errors$ = new BehaviorSubject(errors);
  const checks = TestBed.inject(QueryChecksService);
  const real = checks.nodeErrors$.bind(checks);
  vi.spyOn(checks, 'nodeErrors$').mockImplementation(id => id === node.id ? errors$ : real(id));
  return errors$;
}

describe('Link entity form', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;
  let getJoinAttributes: Mock;

  const column = (logicalName: string): AttributeModel => ({ logicalName, displayName: '', attributeType: 'String' });
  const columns: { [entity: string]: AttributeModel[] } = {
    account: [column('name'), column('accountid'), column('primarycontactid')],
    contact: [column('fullname'), column('contactid'), column('parentcustomerid')],
    systemuser: [column('systemuserid')],
  };

  const relation = (type: RelationshipType, schema: string, referencing: string, referencingAttribute: string,
    referenced: string, referencedAttribute: string): RelationshipModel => ({
    SchemaName: schema, RelationshipType: type,
    ReferencingEntityName: referencing, ReferencingAttribute: referencingAttribute,
    ReferencedEntityName: referenced, ReferencedAttribute: referencedAttribute,
    ReferencingEntityNavigationPropertyName: '', ReferencedEntityNavigationPropertyName: '',
  });
  // Two relationships between account and contact, one of each kind, as Dataverse has them
  const contactsOfAccount = relation(RelationshipType.OneToMany, 'contact_customer_accounts', 'contact', 'parentcustomerid', 'account', 'accountid');
  const primaryContact = relation(RelationshipType.ManyToOne, 'account_primary_contact', 'account', 'primarycontactid', 'contact', 'contactid');
  const createdBy = relation(RelationshipType.ManyToOne, 'account_createdby', 'account', 'createdby', 'systemuser', 'systemuserid');
  const linkEntities = {
    OneToManyRelationships: [contactsOfAccount],
    ManyToOneRelationships: [primaryContact, createdBy],
  };
  const options = relationOptions(linkEntities);

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' },
      { logicalName: 'systemuser', displayName: 'User', entitySetName: 'systemusers' },
    ]));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'getAttributes').mockImplementation((name: string) => of(columns[name] ?? []));
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    getJoinAttributes = vi.spyOn(attributeService, 'getJoinAttributes').mockImplementation((name: string) => of(columns[name] ?? []));
    vi.spyOn(attributeService, 'getJoinColumns').mockImplementation((name: string, loading?: Subject<boolean>) =>
      attributeService.getJoinAttributes(name, loading).pipe(map(usable => ({ usable, unsupported: [] }))));
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of(linkEntities));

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

  function select(node: TestNode): LinkEntityFormComponent {
    nodeTree.selectedNode = node;
    settle();
    return form();
  }

  function form(): LinkEntityFormComponent {
    return fixture.debugElement.query(By.directive(LinkEntityFormComponent))?.componentInstance;
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function addLink(values: { [name: string]: string } = {}): TestNode {
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
    const attributes: { [name: string]: IAttributeData } = {
      name: AttributeData.Link.Entity, from: AttributeData.Link.From, to: AttributeData.Link.To,
      alias: AttributeData.Link.Alias, 'link-type': AttributeData.Link.Type, intersect: AttributeData.Link.Intersect
    };
    for (const [name, text] of Object.entries(values)) {
      link.setAttribute(attributes[name], text);
    }
    return link;
  }

  const xmlText = () => queryText();
  const value = (node: TestNode, name: string) => node.value(name);
  const card = (link: LinkEntityFormComponent) => {
    let latest!: JoinCard;
    link.card$.pipe(take(1)).subscribe(result => latest = result);
    return latest;
  };
  const mode = (link: LinkEntityFormComponent) => link.mode$.value;

  describe('clearing the entity (B1)', () => {
    it('clears from and to in the node and the fields, and keeps the rest', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', alias: 'c', 'link-type': 'outer', intersect: 'true' });
      const child = nodeTree.addNode(QueryNodeData.Attribute.NodeName, link);
      child.setAttribute(AttributeData.Attribute.Name, 'fullname');
      const linkForm = select(link);

      linkForm.clearEntity();
      settle();

      expect(xmlText()).toContain('<link-entity link-type="outer" intersect="true" alias="c">');
      expect(xmlText()).toContain('<attribute name="fullname" />');
      expect(xmlText()).not.toMatch(/from=|to=|name="contact"/);
      expect(linkForm.fromAttributeFormControl.value).toBeFalsy();
      expect(linkForm.toAttributeFormControl.value).toBeFalsy();
      expect(linkForm.aliasFormControl.value).toBe('c');
      expect(card(linkForm).text).toContain('Entity cleared, so From and To were cleared too.');
      finish();
    }));

    it('clears them when the text is deleted, without waiting for Enter or blur', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid' });
      const linkForm = select(link);

      linkForm.entityNameFormControl.setValue('');
      settle();

      expect(value(link, 'name')).toBe('');
      expect(value(link, 'from')).toBe('');
      expect(value(link, 'to')).toBe('');
      finish();
    }));

    it('says nothing about clearing when there was nothing to clear', fakeAsync(() => {
      const link = addLink({ name: 'contact' });
      const linkForm = select(link);

      linkForm.clearEntity();

      expect(card(linkForm).text).not.toContain('cleared');
      finish();
    }));
  });

  describe('changing the entity (B2, B10)', () => {
    it('clears from and to when another name is committed, and not while it is typed', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid' });
      const linkForm = select(link);
      getJoinAttributes.mockClear();

      for (const text of ['s', 'sy', 'sys', 'syst']) {
        linkForm.entityNameFormControl.setValue(text);
      }
      settle();

      expect(value(link, 'name')).toBe('contact');
      expect(value(link, 'from')).toBe('parentcustomerid');
      expect(getJoinAttributes).not.toHaveBeenCalled();

      linkForm.entityNameFormControl.setValue('systemuser');
      linkForm.onEntityBlur();
      settle();

      expect(value(link, 'name')).toBe('systemuser');
      expect(value(link, 'from')).toBe('');
      expect(value(link, 'to')).toBe('');
      const looked = vi.mocked(getJoinAttributes).mock.calls.map(args => args[0]);
      expect(looked).toContain('systemuser');
      expect(looked).not.toContain('syst');
      expect(card(linkForm).text).toBe('Entity changed, so From and To were cleared.');
      finish();
    }));

    it('picking an entity under All entities does the same', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid' });
      const linkForm = select(link);

      linkForm.pickEntity('systemuser');

      expect(value(link, 'name')).toBe('systemuser');
      expect(value(link, 'from')).toBe('');
      finish();
    }));

    it('does not look up the columns of a name that is not valid', fakeAsync(() => {
      const link = addLink();
      const linkForm = select(link);
      getJoinAttributes.mockClear();
      // Empty name: nothing to load
      linkForm.filteredFromAttributes$.subscribe();
      settle();

      expect(getJoinAttributes).not.toHaveBeenCalledWith('');
      finish();
    }));
  });

  describe('picking a relationship (B7, B11)', () => {
    it('writes name, from and to together, and says so', fakeAsync(() => {
      const link = addLink();
      const linkForm = select(link);

      linkForm.pickRelation(options.manyToOne[0]);
      settle();

      expect(xmlText()).toContain('<link-entity name="contact" from="contactid" to="primarycontactid" />');
      expect(card(linkForm).text).toBe('account_primary_contact · N:1 · filled From and To');
      finish();
    }));

    it('does not apply a relationship because the typed text equals its entity', fakeAsync(() => {
      const link = addLink();
      const linkForm = select(link);

      linkForm.entityNameFormControl.setValue('contact');
      linkForm.onEntityBlur();
      settle();

      expect(value(link, 'name')).toBe('contact');
      expect(value(link, 'from') ?? '').toBe('');
      expect(value(link, 'to') ?? '').toBe('');
      finish();
    }));

    it('checks only the relationship that matches name, from and to', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid' });
      const linkForm = select(link);

      expect(linkForm.isChosen(options.oneToMany[0])).toBe(true);
      expect(linkForm.isChosen(options.manyToOne[0])).toBe(false);
      finish();
    }));
  });

  describe('the list mode (B5, B6)', () => {
    it('is only form state: switching clears nothing and writes nothing to the XML', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', alias: 'c' });
      const linkForm = select(link);
      const before = xmlText();

      linkForm.onModeChange('all');
      linkForm.onModeChange('relationships');
      settle();

      expect(xmlText()).toBe(before);
      expect(xmlText()).not.toContain('fetchallentities');
      expect(linkForm.fromAttributeFormControl.value).toBe('parentcustomerid');
      finish();
    }));

    it('opens on Relationships when the relationship matches, on All entities when it does not', fakeAsync(() => {
      const matching = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid' });
      const custom = addLink({ name: 'contact', from: 'contactid', to: 'accountid' });
      const empty = addLink();

      expect(mode(select(matching))).toBe('relationships');
      expect(mode(select(custom))).toBe('all');
      expect(mode(select(empty))).toBe('relationships');
      finish();
    }));

    it('opens on All entities while the parent has no valid entity, and follows it once it has', fakeAsync(() => {
      entity.setAttribute(AttributeData.Entity.Name, '');
      const link = addLink();
      const linkForm = select(link);
      expect(mode(linkForm)).toBe('all');

      entity.setAttribute(AttributeData.Entity.Name, 'account');
      settle();

      expect(mode(linkForm)).toBe('relationships');
      finish();
    }));

    it('stays where the user put it', fakeAsync(() => {
      entity.setAttribute(AttributeData.Entity.Name, '');
      const linkForm = select(addLink());
      linkForm.onModeChange('relationships');

      entity.setAttribute(AttributeData.Entity.Name, 'account');
      settle();
      linkForm.onModeChange('all');
      entity.setAttribute(AttributeData.Entity.Name, 'contact');
      settle();

      expect(mode(linkForm)).toBe('all');
      finish();
    }));

    it('stays on All entities after a press of it while it is already on, before the relationships arrive', fakeAsync(() => {
      const relationships$ = new Subject<typeof linkEntities>();
      vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(relationships$);
      const linkForm = select(addLink());
      expect(mode(linkForm)).toBe('all');

      (fixture.nativeElement.querySelector('[aria-label="Entity list"] button[value="all"]') as HTMLButtonElement).click();
      relationships$.next(linkEntities);
      settle();

      expect(mode(linkForm)).toBe('all');
      finish();
    }));

    it('goes to Relationships when they arrive and no mode was pressed', fakeAsync(() => {
      const relationships$ = new Subject<typeof linkEntities>();
      vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(relationships$);
      const linkForm = select(addLink());

      relationships$.next(linkEntities);
      settle();

      expect(mode(linkForm)).toBe('relationships');
      finish();
    }));

    it('does not keep fetchallentities of a parsed query on the node or in the XML', fakeAsync(() => {
      const parser = TestBed.inject(XmlParseService);
      const view = new EditorView({ state: EditorState.create({ extensions: [xml()], doc:
        '<fetch><entity name="account"><link-entity name="contact" from="parentcustomerid" to="accountid" fetchallentities="true" /></entity></fetch>' }) });
      parser.parseXmlManually(view);
      tick(50);

      expect(queryText()).not.toContain('fetchallentities');
      view.destroy();
      finish();
    }));
  });

  describe('lists under the link (B3)', () => {
    it('keeps the columns of a link whose name is valid when another attribute has an error', fakeAsync(() => {
      const link = addLink({ name: 'contact', alias: '1bad' });
      const child = nodeTree.addNode(QueryNodeData.Attribute.NodeName, link);
      select(child);
      const attributeForm: AttributeFormComponent = fixture.debugElement.query(By.directive(AttributeFormComponent)).componentInstance;

      let names: string[] = [];
      attributeForm.filteredAttributes$.subscribe(list => names = list.map(item => item.logicalName));
      tick(100);

      expect(names).toEqual(columns['contact'].map(item => item.logicalName).sort());
      finish();
    }));
  });

  describe('what the form shows while it works', () => {
    const element = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
    // The key manager of the list reads keyCode
    const keyCodes: { [name: string]: number } = { ArrowDown: 40, Enter: 13 };
    const key = (target: HTMLElement, name: string) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key: name, keyCode: keyCodes[name], bubbles: true, cancelable: true }));

    it('says that the relationships are loading before they arrive', fakeAsync(() => {
      TestBed.inject(SessionStore).setEnvironment({ url: 'https://card.example.test', apiUrl: 'https://card.example.test', friendlyName: 'Test', urlName: 'card' });
      const linkService = TestBed.inject(LinkEntityService);
      // The request of the form is on its way: the spinner of the call is on and no answer arrives
      (linkService.getLinkEntities as Mock).mockImplementation((_entityName: string, loading: Subject<boolean>) => {
        loading?.next(true);
        return new Subject();
      });
      const linkForm = select(addLink());

      expect(card(linkForm).text).toBe('Loading relationships of account…');
      expect(card(linkForm).spinner).toBe(true);
      expect(element('#link-join-status').textContent).toContain('Loading relationships of account…');
      finish();
    }));

    it('gives From and To a spinner of their own while their columns load', fakeAsync(() => {
      // The columns of the linked entity are on their way; those of the parent are answered at once
      getJoinAttributes.mockImplementation((name: string, loading?: Subject<boolean>) => {
        if (name === 'contact') {
          loading?.next(true);
          return new Subject();
        }
        loading?.next(false);
        return of(columns[name] ?? []);
      });
      const linkForm = select(addLink({ name: 'contact' }));

      expect(linkForm.isLoadingFromAttributes$.value).toBe(true);
      expect(linkForm.isLoadingToAttributes$.value).toBe(false);
      expect(element('#link-from-attribute').closest('hlm-autocomplete-search')!.querySelector('hlm-spinner')).not.toBeNull();
      expect(element('#link-to-attribute').closest('hlm-autocomplete-search')!.querySelector('hlm-spinner')).toBeNull();
      finish();
    }));

    it('shows the error of Entity after blur or Enter, not while the text is typed or cleared', fakeAsync(() => {
      const linkForm = select(addLink({ name: 'contact' }));

      linkForm.clearEntity();
      settle();
      expect(element('#error-name')).toBeNull();

      linkForm.entityNameFormControl.setValue('x');
      linkForm.entityNameFormControl.setValue('');
      settle();
      expect(element('#error-name')).toBeNull();

      linkForm.onEntityBlur();
      settle();
      expect(element('#error-name')?.textContent).toContain('Entity name is required');
      finish();
    }));

    it('puts the focus back into the field after its clear button', fakeAsync(() => {
      select(addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', alias: 'c' }));
      const clicks: [string, string][] = [
        ['Clear entity', 'link-entity-name'], ['Clear From', 'link-from-attribute'], ['Clear To', 'link-to-attribute'], ['Clear alias', 'link-alias']
      ];

      for (const [label, id] of clicks) {
        // The entity is cleared last: clearing it also clears From and To
        if (label === 'Clear entity') {
          continue;
        }
        element(`button[aria-label="${label}"]`).click();
        settle();
        expect(document.activeElement?.id, label).toBe(id);
      }
      element('button[aria-label="Clear entity"]').click();
      settle();
      expect(document.activeElement?.id).toBe('link-entity-name');
      finish();
    }));

    it('writes the name from the list when the typed text differs from it only by case, and keeps from and to', fakeAsync(() => {
      const link = addLink({ name: 'Contact', from: 'parentcustomerid', to: 'accountid' });
      const linkForm = select(link);

      linkForm.entityNameFormControl.setValue('CONTACT');
      linkForm.onEntityBlur();

      expect(value(link, 'name')).toBe('contact');
      expect(value(link, 'from')).toBe('parentcustomerid');
      expect(value(link, 'to')).toBe('accountid');
      expect(linkForm.entityNameFormControl.value).toBe('contact');
      finish();
    }));

    it('clears the "Entity not found" error once the case is fixed', fakeAsync(() => {
      vi.spyOn(TestBed.inject(EntityEntityService), 'hasActiveEnvironment', 'get').mockReturnValue(true);
      const link = addLink({ name: 'Contact', from: 'parentcustomerid', to: 'accountid' });
      const linkForm = select(link);
      let ofName!: string[];
      TestBed.inject(QueryChecksService).nodeErrors$(link.id)
        .subscribe(errors => ofName = errors.filter(error => error.field === 'name').map(error => error.message));
      settle();
      expect(ofName[0]).toContain('not found');

      linkForm.entityNameFormControl.setValue('CONTACT');
      linkForm.onEntityBlur();
      settle();

      expect(ofName).toEqual([]);
      expect(value(link, 'from')).toBe('parentcustomerid');
      finish();
    }));

    describe('the error of Entity with real focus events', () => {
      const input = () => element('#link-entity-name') as HTMLInputElement;
      const clearButton = () => element('button[aria-label="Clear entity"]');

      it('does not come back after a click on the clear button', fakeAsync(() => {
        select(addLink({ name: 'contact' }));

        // A mouse click moves the focus to the button first, then clicks it
        input().focus();
        clearButton().focus();
        clearButton().click();
        settle();

        expect(document.activeElement?.id).toBe('link-entity-name');
        expect(element('#error-name')).toBeNull();
        finish();
      }));

      it('does not come back after the clear button is used with the keyboard', fakeAsync(() => {
        select(addLink({ name: 'contact' }));

        // Tab to the button; Enter on a focused button is a click
        input().focus();
        clearButton().focus();
        settle();
        expect(document.activeElement).toBe(clearButton());
        clearButton().click();
        settle();

        expect(document.activeElement?.id).toBe('link-entity-name');
        expect(element('#error-name')).toBeNull();
        finish();
      }));

      it('shows the error when the empty field is left for another element', fakeAsync(() => {
        select(addLink({ name: 'contact' }));
        input().focus();
        clearButton().focus();
        clearButton().click();
        settle();
        expect(element('#error-name')).toBeNull();

        (element('#link-from-attribute') as HTMLInputElement).focus();
        settle();

        expect(element('#error-name')?.textContent).toContain('Entity name is required');
        finish();
      }));
    });

    describe('with the keyboard', () => {
      function openList(): HTMLInputElement {
        const input = element('#link-entity-name') as HTMLInputElement;
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        settle();
        return input;
      }

      it('applies the highlighted relationship on Enter', fakeAsync(() => {
        const link = addLink();
        select(link);
        const input = openList();
        expect(document.querySelectorAll('hlm-autocomplete-item').length).toBe(3);

        key(input, 'ArrowDown');   // contact_customer_accounts
        key(input, 'ArrowDown');   // account_primary_contact
        settle();
        expect(document.querySelector('hlm-autocomplete-item[data-highlighted]')?.textContent).toContain('account_primary_contact');
        key(input, 'Enter');
        settle();

        expect(value(link, 'name')).toBe('contact');
        expect(value(link, 'from')).toBe('contactid');
        expect(value(link, 'to')).toBe('primarycontactid');
        finish();
      }));

      it('takes the typed name on Enter without a highlighted option and fills nothing else', fakeAsync(() => {
        const link = addLink();
        select(link);
        const input = openList();

        input.value = 'contact';
        input.dispatchEvent(new Event('input'));
        settle();
        key(input, 'Enter');
        settle();

        expect(value(link, 'name')).toBe('contact');
        expect(value(link, 'from') ?? '').toBe('');
        expect(value(link, 'to') ?? '').toBe('');
        finish();
      }));

      // PER-266, and PER-262: the keys of Parse and Execute are Enter too
      for (const [keys, modifiers] of [['Enter', {}], ['Ctrl+Enter', { ctrlKey: true }], ['Ctrl+Shift+Enter', { ctrlKey: true, shiftKey: true }]] as const) {
        it(`takes the typed entity on ${keys} in All entities, not the one under the resting pointer`, fakeAsync(() => {
          vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(['contact', 'pet_contact']
            .map(logicalName => ({ logicalName, displayName: '', entitySetName: logicalName, primaryIdAttribute: `${logicalName}id` }))));
          const link = addLink();
          select(link).onModeChange('all');
          settle();
          const input = openList();
          input.focus();
          input.value = 'contact';
          input.dispatchEvent(new Event('input'));
          settle();
          document.querySelector('hlm-autocomplete-item[data-link-option="entity:pet_contact"]')!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
          settle();

          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true, ...modifiers }));
          settle();
          expect(value(link, 'name')).toBe('contact');

          input.blur();
          settle();
          expect(value(link, 'name')).toBe('contact');
          expect(input.value).toBe('contact');
          finish();
        }));
      }
    });
  });

  describe('the card and the join line', () => {
    const base = { mode: 'relationships' as const, parentName: 'account', parentIsValid: true, loading: false,
      name: '', from: '', to: '', options: [...options.oneToMany, ...options.manyToOne], note: null };

    it('tells apart no relationship, other columns and a match', () => {
      expect(describeJoin({ ...base, name: 'team', from: 'x', to: 'y' }).text).toContain('No relationship between team and account.');
      expect(describeJoin({ ...base, name: 'contact', from: 'x', to: 'y' }).text).toBe('No relationship of contact uses these columns.');
      const match = describeJoin({ ...base, name: 'contact', from: 'parentcustomerid', to: 'accountid' });
      expect(match.text).toBe('contact_customer_accounts · 1:N');
      expect(match.join).toEqual({ left: { entity: 'contact', column: 'parentcustomerid' }, right: { entity: 'account', column: 'accountid' } });
    });

    it('explains an empty form per mode and a parent without an entity', () => {
      expect(describeJoin(base).text).toBe('Pick a relationship to fill From and To.');
      expect(describeJoin({ ...base, mode: 'all' }).text).toBe('Pick an entity, then set From and To yourself.');
      expect(describeJoin({ ...base, parentIsValid: false }).text)
        .toBe('The parent has no valid entity yet, so there are no relationships. Set the parent first, or switch to All entities.');
      expect(describeJoin({ ...base, parentIsValid: false, mode: 'all', name: 'contact' }).text)
        .toBe('The parent has no valid entity yet, so To has no columns to offer. Set the parent first.');
      // What was done to From and To is more important than the parent
      expect(describeJoin({ ...base, parentIsValid: false, note: 'cleared' }).text).toContain('Entity cleared');
      // The join line names the parent as the label of To does
      expect(describeJoin({ ...base, parentIsValid: false, parentName: 'nosuchentity', name: 'contact' }).join!.right.entity).toBe('nosuchentity');
      expect(describeJoin({ ...base, parentIsValid: false, parentName: '', name: 'contact' }).join!.right.entity).toBe('parent');
      expect(describeJoin({ ...base, loading: true }).spinner).toBe(true);
    });

    it('turns into a warning with Restore when the columns left the relationship the node was on', () => {
      const remembered = options.oneToMany[0];
      const broken = describeJoin({ ...base, name: 'contact', from: 'parentcustomerid', to: 'name', remembered });
      expect(broken.tone).toBe('warning');
      expect(broken.text).toBe('From and To no longer match contact_customer_accounts.');
      expect(broken.restore!.option).toBe(remembered);
      expect(broken.restore!.ariaLabel).toBe('Restore From and To of contact_customer_accounts');
      expect(broken.restore!.tooltip).toBe('Back to contact.parentcustomerid = account.accountid');

      // Without a pick, and for another entity, the card stays calm
      expect(describeJoin({ ...base, name: 'contact', from: 'x', to: 'y' }).tone).toBe('muted');
      expect(describeJoin({ ...base, name: 'contact', from: 'x', to: 'y' }).restore).toBeNull();
      expect(describeJoin({ ...base, name: 'systemuser', from: 'x', to: 'y', remembered }).tone).toBe('muted');
    });

    it('stays calm when the parent no longer has the remembered relationship', () => {
      const remembered = options.oneToMany[0];
      const card = describeJoin({ ...base, options: options.manyToOne, name: 'contact', from: 'parentcustomerid', to: 'name', remembered });
      expect(card.tone).toBe('muted');
      expect(card.restore).toBeNull();
      expect(card.text).toBe('No relationship of contact uses these columns.');
    });

    it('prefers a match over the remembered relationship, and says when it was restored', () => {
      const remembered = options.oneToMany[0];
      const other = describeJoin({ ...base, name: 'contact', from: 'contactid', to: 'primarycontactid', remembered });
      expect(other.tone).toBe('muted');
      expect(other.text).toBe('account_primary_contact · N:1');
      expect(describeJoin({ ...base, name: 'contact', from: 'parentcustomerid', to: 'accountid', remembered, note: 'restored' }).text)
        .toBe('contact_customer_accounts · 1:N · restored From and To');
    });

    it('opens on Relationships when the relationship the node left can be restored', () => {
      const remembered = options.oneToMany[0];
      expect(defaultMode(true, 'contact', null, remembered)).toBe('relationships');
      expect(defaultMode(true, 'contact', null, null)).toBe('all');
      expect(offeredRelation(base.options, remembered, 'contact')).toBe(remembered);
      expect(offeredRelation(options.manyToOne, remembered, 'contact')).toBeNull();
      expect(offeredRelation(base.options, remembered, 'systemuser')).toBeNull();
    });

    it('chooses the default mode and the match by name, from and to', () => {
      const match = findMatch(base.options, 'contact', 'contactid', 'primarycontactid');
      expect(match?.relation.SchemaName).toBe('account_primary_contact');
      expect(defaultMode(true, 'contact', match)).toBe('relationships');
      expect(defaultMode(true, 'contact', null)).toBe('all');
      expect(defaultMode(false, '', null)).toBe('all');
    });
  });

  describe('a relationship the user left (PER-96)', () => {
    function breakTo(link: TestNode, linkForm: LinkEntityFormComponent) {
      linkForm.toAttributeFormControl.setValue('name');
      settle();
      expect(value(link, 'to')).toBe('name');
    }

    it('is restored by Restore: From and To only, a note, and the focus on the card', fakeAsync(() => {
      const link = addLink();
      const linkForm = select(link);
      linkForm.pickRelation(options.oneToMany[0]);
      settle();
      breakTo(link, linkForm);
      expect(card(linkForm).restore).not.toBeNull();

      linkForm.restoreRelation(card(linkForm).restore!.option);
      settle();

      expect(xmlText()).toContain('<link-entity name="contact" from="parentcustomerid" to="accountid" />');
      expect(card(linkForm).text).toBe('contact_customer_accounts · 1:N · restored From and To');
      expect(card(linkForm).restore).toBeNull();
      expect(document.activeElement?.id).toBe('link-join-status');
      finish();
    }));

    it('is remembered per node, over a switch to another node', fakeAsync(() => {
      const first = addLink();
      const second = addLink();
      select(first).pickRelation(options.oneToMany[0]);
      settle();
      breakTo(first, form());

      select(second);
      const back = select(first);

      expect(card(back).tone).toBe('warning');
      expect(card(back).restore!.option.relation.SchemaName).toBe('contact_customer_accounts');
      finish();
    }));

    it('is kept when the entity changes, so going back to the entity offers Restore', fakeAsync(() => {
      const link = addLink();
      const linkForm = select(link);
      linkForm.pickRelation(options.oneToMany[0]);
      settle();

      linkForm.pickEntity('systemuser');
      settle();
      expect(card(linkForm).restore).toBeNull();
      linkForm.pickEntity('contact');
      settle();

      expect(card(linkForm).tone).toBe('warning');
      expect(card(linkForm).restore!.option.relation.SchemaName).toBe('contact_customer_accounts');
      expect(value(link, 'from')).toBe('');
      finish();
    }));

    it('offers Restore after the entity is cleared and entered again', fakeAsync(() => {
      const link = addLink();
      const linkForm = select(link);
      linkForm.pickRelation(options.oneToMany[0]);
      settle();

      linkForm.clearEntity();
      settle();
      linkForm.pickEntity('contact');
      settle();
      linkForm.restoreRelation(card(linkForm).restore!.option);
      settle();

      expect(xmlText()).toContain('<link-entity name="contact" from="parentcustomerid" to="accountid" />');
      finish();
    }));

    it('offers Restore when From and To were filled in for the other entity in between', fakeAsync(() => {
      const link = addLink();
      const linkForm = select(link);
      linkForm.pickRelation(options.oneToMany[0]);
      settle();
      linkForm.pickEntity('systemuser');
      linkForm.fromAttributeFormControl.setValue('systemuserid');
      linkForm.toAttributeFormControl.setValue('accountid');
      settle();

      linkForm.pickEntity('contact');
      settle();

      expect(card(linkForm).text).toBe('From and To no longer match contact_customer_accounts.');
      expect(card(linkForm).restore).not.toBeNull();
      finish();
    }));

    it('does not remember a relationship of the new entity that uses the same columns', fakeAsync(() => {
      const regarding = (schema: string, entityName: string) => ({
        ...relation(RelationshipType.OneToMany, schema, entityName, 'regardingobjectid', 'account', 'accountid') });
      const activities = { OneToManyRelationships: [regarding('task_account', 'task'), regarding('phonecall_account', 'phonecall')], ManyToOneRelationships: [] };
      (TestBed.inject(LinkEntityService).getLinkEntities as Mock).mockReturnValue(of(activities));
      const [task] = relationOptions(activities).oneToMany;
      const link = addLink();
      const linkForm = select(link);
      linkForm.pickRelation(task);
      settle();

      linkForm.pickEntity('phonecall');
      settle();

      expect(TestBed.inject(LinkRelationMemory).get(link.id)?.relation.SchemaName).toBe('task_account');
      expect(card(linkForm).restore).toBeNull();
      finish();
    }));

    it('is replaced by another relationship of the entity that From and To come to match', fakeAsync(() => {
      const link = addLink();
      const linkForm = select(link);
      linkForm.pickRelation(options.oneToMany[0]);
      settle();
      linkForm.fromAttributeFormControl.setValue('contactid');
      linkForm.toAttributeFormControl.setValue('primarycontactid');
      settle();
      expect(card(linkForm).text).toBe('account_primary_contact · N:1');

      linkForm.toAttributeFormControl.setValue('name');
      settle();

      expect(card(linkForm).restore!.option.relation.SchemaName).toBe('account_primary_contact');
      finish();
    }));

    it('is not remembered for a query that was read again from XML', fakeAsync(() => {
      const link = addLink();
      select(link).pickRelation(options.oneToMany[0]);
      settle();
      const view = new EditorView({ state: EditorState.create({ extensions: [xml()],
        doc: '<fetch><entity name="account"><link-entity name="contact" from="parentcustomerid" to="name" /></entity></fetch>' }) });
      TestBed.inject(XmlParseService).parseXmlManually(view);
      tick(50);
      const parsed = nodeTree.root.next!.next;

      const linkForm = select(parsed!);

      expect(card(linkForm).tone).toBe('muted');
      view.destroy();
      finish();
    }));
  });

  describe('committing the text of Entity (PER-148)', () => {
    const element = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
    const input = () => element('#link-entity-name') as HTMLInputElement;
    const environment = { url: 'https://first.example.test', apiUrl: 'https://first.example.test', friendlyName: 'Test', urlName: 'first' };
    const contactLink = { name: 'contact', from: 'parentcustomerid', to: 'accountid' };

    function type(text: string) {
      input().focus();
      input().value = text;
      input().dispatchEvent(new Event('input'));
      settle();
    }

    function leave() {
      (element('#link-from-attribute') as HTMLInputElement).focus();
      settle();
    }

    function pressEnter() {
      input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
      settle();
    }

    describe('with the list of the environment', () => {
      beforeEach(() => TestBed.inject(SessionStore).setEnvironment(environment));

      it('keeps the entity and its columns when the text is a search that matches no entity, and shows the entity again', fakeAsync(() => {
        const link = addLink(contactLink);
        select(link);
        const before = xmlText();

        type('primary');
        leave();

        expect(xmlText()).toBe(before);
        expect(input().value).toBe('contact');
        expect(card(form()).text).toBe('contact_customer_accounts · 1:N');
        finish();
      }));

      it('leaves the field empty for a link without an entity, which then says that the name is required', fakeAsync(() => {
        const link = addLink();
        select(link);

        type('primary');
        leave();

        expect(value(link, 'name') ?? '').toBe('');
        expect(input().value).toBe('');
        expect(element('#error-name')?.textContent).toContain('Entity name is required');
        finish();
      }));

      it('changes nothing on Enter without a highlighted option, and the text stays', fakeAsync(() => {
        const link = addLink(contactLink);
        select(link);
        const before = xmlText();

        type('primary');
        pressEnter();

        expect(xmlText()).toBe(before);
        expect(input().value).toBe('primary');
        finish();
      }));

      it('writes a name that matches an entity, as the list spells it and with the spaces around it cut', fakeAsync(() => {
        const link = addLink(contactLink);
        select(link);

        type('  SystemUser ');
        leave();

        expect(value(link, 'name')).toBe('systemuser');
        expect(value(link, 'from')).toBe('');
        finish();
      }));

      it('writes a name that matches an entity on Enter', fakeAsync(() => {
        const link = addLink(contactLink);
        select(link);

        type('systemuser');
        pressEnter();

        expect(value(link, 'name')).toBe('systemuser');
        finish();
      }));

      it('clears the entity at once when the text is emptied', fakeAsync(() => {
        const link = addLink(contactLink);
        select(link);

        type('');

        expect(value(link, 'name')).toBe('');
        expect(value(link, 'from')).toBe('');
        finish();
      }));

      it('does not touch a name the list does not know when the field is left without an edit', fakeAsync(() => {
        const link = addLink({ name: 'custom_entity', from: 'a', to: 'b' });
        select(link);
        const before = xmlText();

        input().focus();
        leave();

        expect(xmlText()).toBe(before);
        expect(input().value).toBe('custom_entity');
        finish();
      }));

      it('does the same in the Relationships and the All entities modes', fakeAsync(() => {
        const link = addLink(contactLink);
        const linkForm = select(link);
        const before = xmlText();

        for (const listMode of ['relationships', 'all'] as const) {
          linkForm.onModeChange(listMode);
          settle();
          type('primary');
          leave();
          expect(xmlText()).toBe(before);
        }
        finish();
      }));

      it('writes the text when the list belongs to the environment that was left', fakeAsync(() => {
        const link = addLink(contactLink);
        select(link);

        TestBed.inject(SessionStore).setEnvironment({ ...environment, url: 'https://second.example.test' });
        type('primary');
        leave();

        expect(value(link, 'name')).toBe('primary');
        finish();
      }));

      it('writes the text while the list is loading', fakeAsync(() => {
        const link = addLink(contactLink);
        const linkForm = select(link);

        (linkForm as unknown as { isLoadingEntities$: BehaviorSubject<boolean> }).isLoadingEntities$.next(true);
        type('primary');
        leave();

        expect(value(link, 'name')).toBe('primary');
        finish();
      }));
    });

    it('writes the text when the list failed to load', fakeAsync(() => {
      TestBed.inject(SessionStore).setEnvironment(environment);
      (TestBed.inject(EntityEntityService).getEntities as Mock).mockReturnValue(throwError(() => new Error('boom')));
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      const link = addLink(contactLink);
      select(link);

      type('primary');
      leave();

      expect(value(link, 'name')).toBe('primary');
      finish();
    }));

    it('writes the text when there is no environment', fakeAsync(() => {
      const link = addLink(contactLink);
      select(link);

      type('primary');
      leave();

      expect(value(link, 'name')).toBe('primary');
      finish();
    }));
  });

  describe('the lists and the card when the relationships are missing (PER-153)', () => {
    const environment = { url: 'https://reason.example.test', apiUrl: 'https://reason.example.test', friendlyName: 'Test', urlName: 'reason' };
    const element = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
    const input = () => element('#link-entity-name') as HTMLInputElement;
    const empty = () => document.querySelector('[data-testid="link-entity-empty"]')?.textContent?.replace(/\s+/g, ' ').trim();
    const cardText = () => element('#link-join-status')?.textContent?.replace(/\s+/g, ' ').trim();
    const getLinkEntities = () => TestBed.inject(LinkEntityService).getLinkEntities as Mock;

    beforeEach(() => {
      TestBed.inject(SessionStore).setEnvironment(environment);
      vi.spyOn(console, 'error').mockReturnValue(undefined);
    });

    function show(text: string, values: { [name: string]: string } = {}): LinkEntityFormComponent {
      const linkForm = select(addLink(values));
      linkForm.onModeChange('relationships');
      settle();
      input().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      input().value = text;
      input().dispatchEvent(new Event('input'));
      settle();
      return linkForm;
    }

    it('keeps the empty list on the screen: the panel says why it is empty', fakeAsync(() => {
      show('zzz');

      expect(document.querySelector('hlm-autocomplete-content')?.hasAttribute('data-shows-empty')).toBe(true);
      finish();
    }));

    it('says that no relationship matches only when the relationships loaded', fakeAsync(() => {
      show('zzz');

      expect(empty()).toBe('No relationship matches "zzz". Switch to All entities to pick any entity.');
      finish();
    }));

    it('says that there is no environment, in the list and on the card', fakeAsync(() => {
      TestBed.inject(SessionStore).setEnvironment(null);
      getLinkEntities().mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [] }));
      show('zzz');

      expect(empty()).toBe('Connect to an environment to load the relationships.');
      expect(cardText()).toContain('Connect to an environment to load the relationships.');
      finish();
    }));

    it('says that the relationships are loading, in the list', fakeAsync(() => {
      getLinkEntities().mockImplementation((_entityName: string, loading: Subject<boolean>) => {
        loading?.next(true);
        return new Subject();
      });
      show('zzz');

      expect(empty()).toContain('Loading the relationships…');
      finish();
    }));

    it('says that the relationships did not load, in the list and on the card, and not that none match', fakeAsync(() => {
      getLinkEntities().mockReturnValue(throwError(() => new Error('offline')));
      show('zzz', { name: 'contact' });

      const text = 'Could not load the relationships of account. Use Reload metadata in the menu of the tab to try again.';
      expect(empty()).toBe(text);
      expect(cardText()).toContain(text);
      finish();
    }));

    it('says that the parent could not be checked when the entity list does not load', fakeAsync(() => {
      (TestBed.inject(EntityEntityService).getEntities as Mock).mockReturnValue(throwError(() => new Error('offline')));
      show('zzz');

      expect(empty()).toBe('The parent entity could not be checked, so there are no relationships to offer. Use Reload metadata in the menu of the tab to try again, or switch to All entities.');
      expect(cardText()).toContain('The parent entity could not be checked, so there are no relationships to offer.');
      finish();
    }));

    describe('in All entities', () => {
      function showAll(text: string): void {
          const linkForm = show(text);
        linkForm.onModeChange('all');
        settle();
      }

      it('says that no entity matches the text', fakeAsync(() => {
        showAll('zzz');

        expect(empty()).toBe('No entity matches "zzz".');
        finish();
      }));

      it('says that there is no environment', fakeAsync(() => {
        TestBed.inject(SessionStore).setEnvironment(null);
        showAll('zzz');

        expect(empty()).toBe('Connect to an environment to load the entities.');
        expect(cardText()).toContain('Pick an entity, then set From and To yourself.');
        finish();
      }));

      it('says that the entities are loading', fakeAsync(() => {
        (TestBed.inject(EntityEntityService).getEntities as Mock).mockImplementation((loading: Subject<boolean>) => {
          loading?.next(true);
          return new Subject();
        });
        showAll('zzz');

        expect(empty()).toContain('Loading the entities…');
        finish();
      }));

      it('says that the entities did not load', fakeAsync(() => {
        (TestBed.inject(EntityEntityService).getEntities as Mock).mockReturnValue(throwError(() => new Error('offline')));
        showAll('zzz');

        expect(empty()).toBe('Could not load the entities. Use Reload metadata in the menu of the tab to try again.');
        finish();
      }));
    });
  });

  describe('the types of From and To (PER-96)', () => {
    const typed = (type: { [column: string]: string }) => getJoinAttributes.mockImplementation((name: string) =>
      of((columns[name] ?? []).map(candidate => ({ ...candidate, attributeType: type[candidate.logicalName] ?? 'String' }))));
    const warnings = (linkForm: LinkEntityFormComponent) => {
      let latest!: string[];
      linkForm.typeWarnings$.pipe(take(1)).subscribe(result => latest = result);
      return latest;
    };

    it('warns about a GUID joined to text, with the text of the shared function', fakeAsync(() => {
      typed({ contactid: 'Uniqueidentifier', name: 'String' });
      const link = addLink({ name: 'contact', from: 'contactid', to: 'name' });
      const linkForm = select(link);

      expect(warnings(linkForm)).toEqual([
        "'contactid' (Uniqueidentifier) and 'name' (String) have different types, so the join may fail or run slowly"
      ]);
      expect(fixture.nativeElement.querySelector('#link-join-warning')?.textContent).toContain('have different types');
      const input = (id: string) => fixture.nativeElement.querySelector('#' + id) as HTMLInputElement;
      expect(input('link-from-attribute').getAttribute('aria-describedby')).toBe('link-join-warning');
      expect(input('link-to-attribute').getAttribute('aria-describedby')).toBe('link-join-warning');
      // Not on the host: one source only
      expect(fixture.nativeElement.querySelector('hlm-autocomplete-input[aria-describedby]')).toBeNull();
      // A warning is not an error: nothing is marked invalid
      expect(fixture.nativeElement.querySelector('#link-to-attribute').getAttribute('aria-invalid')).toBeNull();
      finish();
    }));

    it('describes To by its error, and by nothing when there is neither', fakeAsync(() => {
      typed({ contactid: 'Uniqueidentifier', accountid: 'Uniqueidentifier' });
      // With an environment the validation checks the column against the list
      vi.spyOn(TestBed.inject(AttributeEntityService), 'hasActiveEnvironment', 'get').mockReturnValue(true);
      vi.spyOn(TestBed.inject(EntityEntityService), 'hasActiveEnvironment', 'get').mockReturnValue(true);
      const linkForm = select(addLink({ name: 'contact', from: 'contactid', to: 'accountid' }));
      const to = () => fixture.nativeElement.querySelector('#link-to-attribute') as HTMLInputElement;
      expect(to().hasAttribute('aria-describedby')).toBe(false);

      linkForm.toAttributeFormControl.setValue('nosuchcolumn');
      settle();

      expect(fixture.nativeElement.querySelector('#error-to')).not.toBeNull();
      expect(to().getAttribute('aria-describedby')).toBe('error-to');
      expect(fixture.nativeElement.querySelector('#link-join-warning')).toBeNull();

      linkForm.toAttributeFormControl.setValue('accountid');
      settle();
      expect(to().hasAttribute('aria-describedby')).toBe(false);
      finish();
    }));

    it('says nothing for columns of one group', fakeAsync(() => {
      typed({ contactid: 'Uniqueidentifier', accountid: 'Uniqueidentifier' });
      const same = select(addLink({ name: 'contact', from: 'contactid', to: 'accountid' }));
      expect(warnings(same)).toEqual([]);
      finish();
    }));
  });

  describe('the note of the link types that only filter (PER-149)', () => {
    const note = () => fixture.nativeElement.querySelector('#link-type-note') as HTMLElement | null;
    const button = () => fixture.nativeElement.querySelector('button#link-type') as HTMLElement;

    for (const type of ['exists', 'in']) {
      it(`says that ${type} returns no columns, and describes the Link type field by it`, fakeAsync(() => {
        select(addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', 'link-type': type }));

        expect(note()?.textContent?.trim()).toBe('Returns no columns of this table, only filters the parent rows');
        expect(button().getAttribute('aria-describedby')).toBe('link-type-note');
        finish();
      }));
    }

    for (const type of ['', 'inner', 'outer', 'matchfirstrowusingcrossapply']) {
      it(`says nothing for '${type}'`, fakeAsync(() => {
        select(addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', 'link-type': type }));

        expect(note()).toBeNull();
        expect(button().hasAttribute('aria-describedby')).toBe(false);
        finish();
      }));
    }

    it('follows the type of the node', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', 'link-type': 'inner' });
      select(link);
      expect(note()).toBeNull();

      link.setAttribute(AttributeData.Link.Type, 'exists');
      settle();
      expect(note()).not.toBeNull();

      link.setAttribute(AttributeData.Link.Type, 'outer');
      settle();
      expect(note()).toBeNull();
      finish();
    }));

    it('keeps the reference to the error of the field when the type has one', fakeAsync(() => {
      select(addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', 'link-type': 'nosuchtype' }));

      expect(fixture.nativeElement.querySelector('#error-link-type')).not.toBeNull();
      expect(note()).toBeNull();
      expect(button().getAttribute('aria-describedby')).toBe('error-link-type');
      expect(button().getAttribute('aria-invalid')).toBe('true');
      finish();
    }));

    it('shows the error of the field instead of the note (PER-70), and the note again when the error is fixed', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', 'link-type': 'exists' });
      const errors$ = errorsOfNode(link, [linkTypeError]);
      select(link);

      expect(fixture.nativeElement.querySelector('#error-link-type')).not.toBeNull();
      expect(note()).toBeNull();
      expect(button().getAttribute('aria-describedby')).toBe('error-link-type');
      expect(button().getAttribute('aria-invalid')).toBe('true');

      errors$.next([]);
      settle();

      expect(fixture.nativeElement.querySelector('#error-link-type')).toBeNull();
      expect(note()).not.toBeNull();
      expect(button().getAttribute('aria-describedby')).toBe('link-type-note');
      expect(button().hasAttribute('aria-invalid')).toBe(false);
      finish();
    }));

    it('describes the button by the note, then by the error, then by the note again, and by nothing when the note goes', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', 'link-type': 'exists' });
      const errors$ = errorsOfNode(link, []);
      select(link);
      expect(button().getAttribute('aria-describedby')).toBe('link-type-note');

      errors$.next([linkTypeError]);
      settle();
      expect(button().getAttribute('aria-describedby')).toBe('error-link-type');

      errors$.next([]);
      settle();
      expect(button().getAttribute('aria-describedby')).toBe('link-type-note');

      link.setAttribute(AttributeData.Link.Type, 'inner');
      settle();
      expect(note()).toBeNull();
      expect(button().hasAttribute('aria-describedby')).toBe(false);
      finish();
    }));

    it('keeps the error of the field in the DOM, with no gap above it, while it has no error', fakeAsync(() => {
      select(addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', 'link-type': 'exists' }));
      const holder = [...fixture.nativeElement.querySelectorAll('app-field-error')]
        .map((element: HTMLElement) => element.closest('.col-span-2') as HTMLElement).find(Boolean);

      expect(holder).not.toBeNull();
      expect(holder!.classList).not.toContain('mt-1.5');
      finish();
    }));
  });

  describe('a link in a filter (PER-70)', () => {
    const note = () => (fixture.nativeElement.querySelector('#link-type-note') as HTMLElement | null)?.textContent?.trim();
    const typeError = () => fixture.nativeElement.querySelector('#error-link-type') as HTMLElement | null;
    const placeholder = () => (fixture.nativeElement.querySelector('hlm-select-value') as HTMLElement).textContent.trim();
    const groupsOf = (link: LinkEntityFormComponent) => {
      let latest!: { label: string | null; options: { value: string; description: string }[] }[];
      link.linkTypeGroups$.pipe(take(1)).subscribe(groups => latest = groups);
      return latest.map(group => [group.label, group.options.map(option => option.value)]);
    };
    const inFilter = (values: { [name: string]: string } = {}) => {
      const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, filter);
      for (const [name, text] of Object.entries(values)) {
        link.setAttribute(name === 'link-type' ? AttributeData.Link.Type : AttributeData.Link.Entity, text);
      }
      return link;
    };

    it('offers the four filter types only, with "any" picked for a new link', fakeAsync(() => {
      const link = inFilter({ name: 'contact' });
      const linkForm = select(link);

      expect(value(link, 'link-type')).toBe('any');
      expect(groupsOf(linkForm)).toEqual([['Keep the parent row when', ['any', 'not any', 'all', 'not all']]]);
      expect(note()).toBe('Returns no columns of this table, only filters the parent rows');
      expect(typeError()).toBeNull();
      finish();
    }));

    it('offers the join types and not the four filter types under the entity and under a link', fakeAsync(() => {
      const parent = addLink({ name: 'contact' });
      const first = select(parent);
      const joinTypes = [[null, ['', 'inner', 'outer']], ['Faster inner, one row per parent', ['exists', 'in', 'matchfirstrowusingcrossapply']]];
      expect(groupsOf(first)).toEqual(joinTypes);

      const nested = nodeTree.addNode(QueryNodeData.Link.NodeName, parent);
      expect(groupsOf(select(nested))).toEqual(joinTypes);
      finish();
    }));

    it('puts a type that is not allowed first, with the reason, until another one is picked', fakeAsync(() => {
      const link = inFilter({ 'link-type': 'inner' });
      const linkForm = select(link);
      expect(groupsOf(linkForm)).toEqual([[null, ['inner']], ['Keep the parent row when', ['any', 'not any', 'all', 'not all']]]);

      link.setAttribute(AttributeData.Link.Type, 'not any');
      settle();
      expect(groupsOf(linkForm)).toEqual([['Keep the parent row when', ['any', 'not any', 'all', 'not all']]]);
      finish();
    }));

    it('keeps a filter type under the entity, where it works, as the first item', fakeAsync(() => {
      const linkForm = select(addLink({ name: 'contact', 'link-type': 'not all' }));
      expect(groupsOf(linkForm)[0]).toEqual([null, ['not all']]);
      expect(note()).toBe('Returns no columns of this table, only filters the parent rows');
      expect(typeError()).toBeNull();
      finish();
    }));

    it('asks to pick a type when there is none, and shows the error under the pair, with no note', fakeAsync(() => {
      const link = inFilter({ name: 'contact' });
      link.removeAttribute('link-type');
      select(link);

      expect(placeholder()).toBe('Pick a type');
      expect(typeError()?.textContent).toContain('A link inside a filter needs a type: any, not any, all or not all.');
      expect(typeError()!.closest('.col-span-2')).not.toBeNull();
      expect(note()).toBeUndefined();
      finish();
    }));

    it('shows the placeholder of the default type under the entity', fakeAsync(() => {
      select(addLink({ name: 'contact' }));
      expect(placeholder()).toBe('Default (inner)');
      finish();
    }));

    it('shows the error of a wrong type and takes it away when the right one is picked', fakeAsync(() => {
      const link = inFilter({ 'link-type': 'inner' });
      select(link);
      expect(typeError()?.textContent).toContain(`Link type 'inner' does not work inside a filter. Use any, not any, all or not all.`);
      expect(note()).toBeUndefined();

      link.setAttribute(AttributeData.Link.Type, 'all');
      settle();
      expect(typeError()).toBeNull();
      expect(note()).toBe('Returns no columns of this table, only filters the parent rows');
      finish();
    }));

    it('shows no note for exists in a filter, only the error', fakeAsync(() => {
      select(inFilter({ 'link-type': 'exists' }));
      expect(typeError()).not.toBeNull();
      expect(note()).toBeUndefined();
      finish();
    }));

    it('says that a filter type under another link is an error, and follows the type of the link above', fakeAsync(() => {
      const outer = addLink({ name: 'contact', 'link-type': 'outer' });
      const inner = nodeTree.addNode(QueryNodeData.Link.NodeName, outer);
      inner.setAttribute(AttributeData.Link.Type, 'any');
      select(inner);
      expect(typeError()?.textContent).toContain(`Link type 'any' does not work under another link-entity. Pick another type, or add the link under a Filter.`);
      expect(note()).toBeUndefined();

      inner.setAttribute(AttributeData.Link.Type, 'outer');
      settle();
      expect(typeError()).toBeNull();
      finish();
    }));
  });

  it('keeps a query built in the form through the editor', fakeAsync(() => {
    const link = addLink();
    const linkForm = select(link);
    linkForm.pickRelation(options.oneToMany[0]);
    link.setAttribute(AttributeData.Link.Alias, 'c');
    settle();
    const built = xmlText();
    expect(built).toContain('<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" />');

    const view = new EditorView({ state: EditorState.create({ extensions: [xml()], doc: built }) });
    TestBed.inject(XmlParseService).parseXmlManually(view);
    tick(50);

    expect(queryText()).toBe(built);
    view.destroy();
    finish();
  }));

  describe('many-to-many (PER-88)', () => {
    const accountLead: ManyToManyModel = {
      SchemaName: 'accountleads_association', IntersectEntityName: 'accountleads',
      Entity1LogicalName: 'account', Entity1IntersectAttribute: 'accountid',
      Entity2LogicalName: 'lead', Entity2IntersectAttribute: 'leadid'
    };
    const accountContact: ManyToManyModel = {
      SchemaName: 'accountcontacts_association', IntersectEntityName: 'accountcontacts',
      Entity1LogicalName: 'account', Entity1IntersectAttribute: 'accountid',
      Entity2LogicalName: 'contact', Entity2IntersectAttribute: 'contactid'
    };
    const keys: { [entity: string]: string } = { account: 'accountid', contact: 'contactid', lead: 'leadid', systemuser: 'systemuserid' };
    let toLead: RelationOption;
    let toContact: RelationOption;

    beforeEach(() => {
      columns['lead'] = [column('leadid'), column('subject')];
      columns['accountleads'] = [column('accountid'), column('leadid')];
      columns['accountcontacts'] = [column('accountid'), column('contactid')];
      (TestBed.inject(EntityEntityService).getEntities as Mock).mockReturnValue(of(
        Object.keys(keys).map(logicalName => ({ logicalName, displayName: logicalName, entitySetName: logicalName + 's', primaryIdAttribute: keys[logicalName] }))));
      (TestBed.inject(LinkEntityService).getLinkEntities as Mock).mockImplementation((name: string) => of(name === 'account'
        ? { LogicalName: 'account', ...linkEntities, ManyToManyRelationships: [accountLead, accountContact] }
        : { LogicalName: name, OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [accountLead, accountContact] }));

      const { manyToMany } = relationOptions({ LogicalName: 'account', ...linkEntities, ManyToManyRelationships: [accountLead, accountContact] }, name => keys[name]);
      [toLead, toContact] = manyToMany;
    });

    const flat = () => xmlText().replace(/\s+/g, ' ');

    describe('the alias of a new link (PER-356)', () => {
      beforeEach(() => TestBed.inject(LinkAliasModeService).setMode('table'));
      afterEach(() => localStorage.removeItem(LINK_ALIAS_MODE_STORAGE_KEY));

      it('goes to the target of a pair, and follows a change of the pair', fakeAsync(() => {
        const { link, intersect } = pickLead();
        expect(link.value('alias')).toBe('lead');

        select(intersect!).pickRelation(toContact);
        settle();

        expect(flat()).toContain('<link-entity name="accountcontacts" from="accountid" to="accountid" intersect="true">'
          + ' <link-entity name="contact" from="contactid" to="contactid" alias="contact" />');
        finish();
      }));

      it('is written by the undo step that writes the table', fakeAsync(() => {
        const store = TestBed.inject(QueryStore);
        store.dispatch(addNode(entity.id, 'link-entity'));
        const linkForm = select(selected());
        const before = xmlText();

        linkForm.pickRelation(toLead);
        settle();
        expect(flat()).toContain('<link-entity name="lead" from="leadid" to="leadid" alias="lead" />');

        store.undo();
        settle();
        expect(xmlText()).toBe(before);
        finish();
      }));

      it('is written with a typed table', fakeAsync(() => {
        TestBed.inject(QueryStore).dispatch(addNode(entity.id, 'link-entity'));
        const linkForm = select(selected());

        linkForm.commitEntityName('contact');
        settle();

        expect(xmlText()).toContain('<link-entity name="contact" alias="contact" />');
        finish();
      }));
    });

    const selected = () => {
      let node!: TestNode;
      nodeTree.selectedNode$.pipe(take(1)).subscribe(current => node = current);
      return node;
    };
    const leadPair = '<link-entity name="accountleads" from="accountid" to="accountid" intersect="true"> <link-entity name="lead" from="leadid" to="leadid" /> </link-entity>';

    function pickLead(values: { [name: string]: string } = {}) {
      const link = addLink(values);
      const linkForm = select(link);
      linkForm.pickRelation(toLead);
      settle();
      return { link, linkForm, intersect: link.parent };
    }

    it('offers the relationship in a group of its own, after 1:N and N:1', fakeAsync(() => {
      const linkForm = select(addLink());
      let relations!: FilteredRelations;
      linkForm.filteredRelations$.subscribe(result => relations = result);
      linkForm.entityNameFormControl.setValue('');
      tick(100);

      expect(relations.groups.map(group => group.kind)).toEqual(['1:N', 'N:1', 'N:N']);
      expect(relations.manyToMany.map(option => option.entity)).toEqual(['contact', 'lead']);
      expect(linkForm.groupLabel(relations.groups[2], 'account')).toBe('N:N · entities linked to account through a table');
      finish();
    }));

    it('finds it by the target, the schema name, the intersect table or its column', fakeAsync(() => {
      const linkForm = select(addLink());
      let relations!: FilteredRelations;
      linkForm.filteredRelations$.subscribe(result => relations = result);

      setTyping(linkForm.entityNameFormControl, true);
      for (const [text, expected] of [['lead', 'lead'], ['accountcontacts_assoc', 'contact'], ['accountleads', 'lead'], ['contactid', 'contact']]) {
        linkForm.entityNameFormControl.setValue(text);
        tick(100);
        expect(relations.manyToMany.map(option => option.entity)).toContain(expected);
      }
      finish();
    }));

    it('writes the pair of the brief: the intersect link outside, the link to the target inside', fakeAsync(() => {
      pickLead();

      expect(flat()).toContain(leadPair);
      finish();
    }));

    it('leaves the target link selected and says that both links were filled', fakeAsync(() => {
      const { link, linkForm } = pickLead();

      expect(selected()).toBe(link);
      expect(linkForm.entityNameFormControl.value).toBe('lead');
      expect(card(linkForm).text).toBe('accountleads_association · N:N via accountleads · filled both links');
      expect(card(linkForm).join!.left).toEqual({ entity: 'lead', column: 'leadid' });
      expect(card(linkForm).join!.right).toEqual({ entity: 'accountleads', column: 'leadid' });
      finish();
    }));

    it('keeps what hangs under a link to the same entity: attributes, alias and the nodes stay with the target', fakeAsync(() => {
      const link = addLink({ name: 'lead', from: 'leadid', to: 'primarycontactid', alias: 'l' });
      nodeTree.addNode(QueryNodeData.Attribute.NodeName, link).setAttribute(AttributeData.Attribute.Name, 'subject');
      select(link).pickRelation(toLead);
      settle();

      expect(flat()).toContain('<link-entity name="accountleads" from="accountid" to="accountid" intersect="true">'
        + ' <link-entity name="lead" from="leadid" to="leadid" alias="l"> <attribute name="subject" /> </link-entity> </link-entity>');
      expect(selected()).toBe(link);
      finish();
    }));

    it('keeps the nodes of a link to another entity under the target, like a change of the entity', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'contactid', to: 'primarycontactid' });
      nodeTree.addNode(QueryNodeData.Attribute.NodeName, link).setAttribute(AttributeData.Attribute.Name, 'fullname');
      select(link).pickRelation(toLead);
      settle();

      expect(flat()).toContain('<link-entity name="lead" from="leadid" to="leadid"> <attribute name="fullname" /> </link-entity>');
      finish();
    }));

    it('keeps the type outer on both links', fakeAsync(() => {
      pickLead({ 'link-type': 'outer' });

      expect(flat()).toContain('<link-entity name="accountleads" from="accountid" to="accountid" link-type="outer" intersect="true">'
        + ' <link-entity name="lead" from="leadid" to="leadid" link-type="outer" />');
      finish();
    }));

    it('moves another link type to the intersect link only', fakeAsync(() => {
      pickLead({ 'link-type': 'exists' });

      expect(flat()).toContain('<link-entity name="accountleads" from="accountid" to="accountid" link-type="exists" intersect="true">'
        + ' <link-entity name="lead" from="leadid" to="leadid" />');
      finish();
    }));

    it('puts the type of a link in a filter on the intersect link, and says so on the link under it (PER-70)', fakeAsync(() => {
      const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, filter);
      select(link).pickRelation(toLead);
      settle();
      const target = link;
      const note = () => (fixture.nativeElement.querySelector('#link-type-note') as HTMLElement | null)?.textContent?.trim();

      expect(flat()).toContain('<link-entity name="accountleads" from="accountid" to="accountid" link-type="any" intersect="true">'
        + ' <link-entity name="lead" from="leadid" to="leadid" /> </link-entity>');
      expect(value(target, 'link-type')).toBeUndefined();
      expect(note()).toBe('Returns no columns of this table, only filters the parent rows. Link type of this N:N pair: any, set on accountleads');

      nodeTree.selectedNode = target.parent!;
      settle();
      expect(note()).toBe('Returns no columns of this table, only filters the parent rows');
      expect(fixture.nativeElement.querySelector('#error-link-type')).toBeNull();
      finish();
    }));

    it('moves a ticked Intersect to the intersect link and keeps it off the target', fakeAsync(() => {
      pickLead({ intersect: 'true' });

      expect(flat()).toContain(leadPair);
      expect(flat().match(/intersect=/g)!.length).toBe(1);
      finish();
    }));

    it('reads the pair back from its XML, and the cards of both links know it', fakeAsync(() => {
      pickLead();
      const built = xmlText();
      const view = new EditorView({ state: EditorState.create({ extensions: [xml()], doc: built }) });
      TestBed.inject(XmlParseService).parseXmlManually(view);
      tick(50);

      expect(queryText()).toBe(built);
      const intersect = nodeTree.root.next!.next;
      const target = intersect!.next;
      expect(value(intersect!, 'name')).toBe('accountleads');
      expect(value(target!, 'name')).toBe('lead');

      expect(card(select(intersect!)).text).toBe('accountleads_association · N:N · intersect table of account and lead');
      expect(card(select(target!)).text).toBe('accountleads_association · N:N via accountleads');
      view.destroy();
      finish();
    }));

    it('knows a pair that was typed in the editor without Intersect', fakeAsync(() => {
      const typed = '<fetch top="10">\n  <entity name="account">\n    <link-entity name="accountleads" from="accountid" to="accountid">\n'
        + '      <link-entity name="lead" from="leadid" to="leadid" />\n    </link-entity>\n  </entity>\n</fetch>';
      const view = new EditorView({ state: EditorState.create({ extensions: [xml()], doc: typed }) });
      TestBed.inject(XmlParseService).parseXmlManually(view);
      tick(50);

      const intersect = nodeTree.root.next!.next;
      expect(card(select(intersect!)).text).toBe('accountleads_association · N:N · intersect table of account and lead');
      expect(card(select(intersect!.next!)).text).toBe('accountleads_association · N:N via accountleads');
      view.destroy();
      finish();
    }));

    it('offers the target link the other half of the pair, filling only its own node', fakeAsync(() => {
      const { link, linkForm, intersect } = pickLead();
      link.setAttribute(AttributeData.Link.Entity, 'contact');
      link.setAttribute(AttributeData.Link.From, '');
      link.setAttribute(AttributeData.Link.To, '');
      settle();
      let relations!: FilteredRelations;
      linkForm.filteredRelations$.subscribe(result => relations = result);
      linkForm.entityNameFormControl.setValue('');
      tick(100);
      const before = xmlText().split('<link-entity').length;

      expect(relations.groups.map(group => group.kind)).toContain('N:N half');
      const half = relations.secondHalves[0];
      expect(half.entity).toBe('lead');
      expect(linkForm.groupLabel({ kind: 'N:N half', options: [half] }, 'accountleads')).toBe('N:N · entities linked to account through accountleads');

      linkForm.pickRelation(half);
      settle();

      expect(flat()).toContain(leadPair);
      expect(xmlText().split('<link-entity').length).toBe(before);
      expect(link.parent).toBe(intersect);
      finish();
    }));

    it('offers the other half only to the link under the right intersect link', fakeAsync(() => {
      const { link } = pickLead();
      link.parent!.setAttribute(AttributeData.Link.From, 'leadid');
      settle();
      let relations!: FilteredRelations;
      form().filteredRelations$.subscribe(result => relations = result);
      form().entityNameFormControl.setValue('');
      tick(100);

      expect(relations.secondHalves).toEqual([]);
      finish();
    }));

    describe('changing the pair on the intersect link', () => {
      it('turns it into another pair: the link under it follows and keeps its nodes and alias, and gets the selection', fakeAsync(() => {
        const { link, intersect } = pickLead({ alias: 'l' });
        nodeTree.addNode(QueryNodeData.Attribute.NodeName, link).setAttribute(AttributeData.Attribute.Name, 'subject');
        const outerForm = select(intersect!);

        outerForm.pickRelation(toContact);
        settle();

        expect(flat()).toContain('<link-entity name="accountcontacts" from="accountid" to="accountid" intersect="true">'
          + ' <link-entity name="contact" from="contactid" to="contactid" alias="l"> <attribute name="subject" /> </link-entity> </link-entity>');
        expect(selected()).toBe(link);
        expect(card(form()).text).toBe('accountcontacts_association · N:N via accountcontacts');
        finish();
      }));

      it('adds the link to the target when there is none', fakeAsync(() => {
        const { link, intersect } = pickLead();
        nodeTree.removeNode(link);
        select(intersect!).pickRelation(toContact);
        settle();

        expect(flat()).toContain('<link-entity name="accountcontacts" from="accountid" to="accountid" intersect="true"> <link-entity name="contact" from="contactid" to="contactid" /> </link-entity>');
        finish();
      }));

      it('does not change a pair that is picked again', fakeAsync(() => {
        const { intersect } = pickLead();
        const before = xmlText();
        select(intersect!).pickRelation(toLead);
        settle();

        expect(xmlText()).toBe(before);
        finish();
      }));

      it('shows the intersect entity in the Entity field', fakeAsync(() => {
        const { intersect } = pickLead();
        const outerForm = select(intersect!);

        expect(outerForm.entityNameFormControl.value).toBe('accountleads');
        expect(outerForm.itemToString(toContact)).toBe('accountcontacts');
        expect(outerForm.isChosen(toLead)).toBe(true);
        expect(outerForm.isChosen(toContact)).toBe(false);
        expect(outerForm.intersectFormControl.value).toBe(true);
        finish();
      }));
    });

    describe('leaving the pair on the intersect link', () => {
      it('clears Intersect and removes the empty link under it when the entity is cleared', fakeAsync(() => {
        const { intersect } = pickLead();
        const outerForm = select(intersect!);

        outerForm.clearEntity();
        settle();

        expect(flat()).not.toContain('intersect');
        expect(flat()).not.toContain('name="lead"');
        expect(card(outerForm).text).toBe('Entity cleared, so From, To and Intersect were cleared too. Alias, link type and the nodes under this link are kept. The empty link to lead was removed.');
        finish();
      }));

      it('keeps a link that holds something and says so', fakeAsync(() => {
        const { link, intersect } = pickLead({ alias: 'l' });
        const outerForm = select(intersect!);

        outerForm.entityNameFormControl.setValue('contact');
        outerForm.onEntityBlur();
        settle();

        expect(flat()).not.toContain('intersect');
        expect(flat()).toContain('<link-entity name="contact"> <link-entity name="lead" from="leadid" to="leadid" alias="l" /> </link-entity>');
        expect(link.parent).toBe(intersect);
        expect(card(outerForm).text).toBe('Entity changed, so From, To and Intersect were cleared. The link to lead under it is kept.');
        finish();
      }));

      it('never removes a link with nodes under it', fakeAsync(() => {
        const { link, intersect } = pickLead();
        nodeTree.addNode(QueryNodeData.Attribute.NodeName, link).setAttribute(AttributeData.Attribute.Name, 'subject');

        select(intersect!).clearEntity();
        settle();

        expect(flat()).toContain('<attribute name="subject" />');
        finish();
      }));

      it('does the same when a 1:N relationship is picked, and says so', fakeAsync(() => {
        const { intersect } = pickLead();
        const outerForm = select(intersect!);

        outerForm.pickRelation(options.oneToMany[0]);
        settle();

        expect(flat()).toContain('<link-entity name="contact" from="parentcustomerid" to="accountid" />');
        expect(flat()).not.toContain('intersect');
        expect(card(outerForm).text).toBe('contact_customer_accounts · 1:N · filled From and To, removed the empty link to lead');
        finish();
      }));

      it('does not offer Restore for the pair once the intersect link was cleared and entered again', fakeAsync(() => {
        const { intersect } = pickLead();
        const outerForm = select(intersect!);

        outerForm.clearEntity();
        settle();
        outerForm.pickEntity('accountleads');
        settle();

        expect(card(outerForm).restore).toBeNull();
        expect(TestBed.inject(LinkRelationMemory).get(intersect!.id)).toBeNull();
        expect(flat()).not.toContain('intersect');
        expect(flat()).not.toContain('name="lead"');
        finish();
      }));

      it('leaves a link alone that was not a pair', fakeAsync(() => {
        const link = addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid', intersect: 'true' });
        select(link).clearEntity();
        settle();

        expect(xmlText()).toContain('intersect="true"');
        finish();
      }));
    });

    describe('Add', () => {
      it('puts the link to the target back under the intersect link and selects it', fakeAsync(() => {
        const { link, intersect } = pickLead({ 'link-type': 'outer' });
        nodeTree.removeNode(link);
        const outerForm = select(intersect!);

        expect(card(outerForm).text).toBe('accountleads_association · N:N · no link to lead under this table');
        expect(card(outerForm).tone).toBe('muted');
        outerForm.addTargetLink(card(outerForm).add!.option);
        settle();

        expect(flat()).toContain('<link-entity name="accountleads" from="accountid" to="accountid" link-type="outer" intersect="true">'
          + ' <link-entity name="lead" from="leadid" to="leadid" link-type="outer" /> </link-entity>');
        expect(selected().parent).toBe(intersect);
        expect(card(form()).text).toBe('accountleads_association · N:N via accountleads');
        finish();
      }));

      it('is offered again when the link under the intersect link changes away from the target', fakeAsync(() => {
        const { link, intersect } = pickLead();
        link.setAttribute(AttributeData.Link.Entity, 'contact');
        const outerForm = select(intersect!);

        expect(card(outerForm).add!.option.entity).toBe('lead');
        finish();
      }));
    });

    describe('Restore', () => {
      it('puts From and To of the target link back, and only its own', fakeAsync(() => {
        const { link, linkForm } = pickLead();
        linkForm.toAttributeFormControl.setValue('subject');
        settle();
        expect(card(linkForm).restore!.tooltip).toBe('Back to lead.leadid = accountleads.leadid');

        linkForm.restoreRelation(card(linkForm).restore!.option);
        settle();

        expect(flat()).toContain(leadPair);
        expect(card(linkForm).text).toBe('accountleads_association · N:N via accountleads · restored From and To');
        expect(link.parent!.value('intersect')).toBe('true');
        finish();
      }));

      it('puts From and To of the intersect link back, and keeps Intersect and the link under it', fakeAsync(() => {
        const { intersect } = pickLead();
        const outerForm = select(intersect!);
        outerForm.fromAttributeFormControl.setValue('leadid');
        settle();
        expect(card(outerForm).tone).toBe('warning');
        expect(card(outerForm).restore!.tooltip).toBe('Back to accountleads.accountid = account.accountid');

        outerForm.restoreRelation(card(outerForm).restore!.option);
        settle();

        expect(flat()).toContain(leadPair);
        finish();
      }));
    });

    describe('on the query store (PER-251)', () => {
      const element = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
      const input = () => element('#link-entity-name') as HTMLInputElement;
      const memory = (node: TestNode) => TestBed.inject(LinkRelationMemory).get(node.id)?.relation.SchemaName;

      function search(text: string): void {
        input().focus();
        input().value = text;
        input().dispatchEvent(new Event('input'));
        settle();
      }

      /** The editor gets text that is not the tree; the question about it is answered by the test. */
      function editInEditor(): FakeDialogService {
        const dialog = new FakeDialogService();
        vi.spyOn(TestBed.inject(HlmDialogService), 'open').mockImplementation(
          ((component: unknown, options: { context: { reason: string } }) => dialog.open(component, options)) as never);
        const editorText = TestBed.inject(EditorTextService);
        editorText.giveTreeText(queryText());
        registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText);
        editorText.publish('<fetch top="99" />');
        return dialog;
      }

      function answer(dialog: FakeDialogService, choice: 'cancel' | 'discard'): void {
        dialog.answer(choice);
        flushMicrotasks();
        settle();
      }

      it('shows the entity and the message again when the relationship of the link is picked after a search', fakeAsync(() => {
        TestBed.inject(SessionStore).setEnvironment({ url: 'https://store.example.test', apiUrl: 'https://store.example.test', friendlyName: 'Test', urlName: 'store' });
        const linkForm = select(addLink({ name: 'contact', from: 'parentcustomerid', to: 'accountid' }));
        const before = xmlText();
        search('customer_acc');

        linkForm.pickRelation(options.oneToMany[0]);
        settle();

        expect(input().value).toBe('contact');
        expect(card(linkForm).text).toBe('contact_customer_accounts · 1:N · filled From and To');
        expect(xmlText()).toBe(before);
        finish();
      }));

      const actions: [string, (form: LinkEntityFormComponent) => void][] = [
        ['another entity', form => form.commitEntityName('contact')],
        ['a 1:N relationship', form => form.pickRelation(options.oneToMany[0])],
        ['another pair', form => form.pickRelation(toContact)]
      ];

      for (const [name, action] of actions) {
        it(`keeps the memory, the card and the field after Cancel of ${name}`, fakeAsync(() => {
          const { intersect } = pickLead();
          const outerForm = select(intersect!);
          const before = xmlText();
          const cardBefore = card(outerForm);
          const dialog = editInEditor();

          action(outerForm);
          answer(dialog, 'cancel');

          expect(dialog.questions).toEqual([{ reason: 'change' }]);
          expect(xmlText()).toBe(before);
          expect(memory(intersect!)).toBe('accountleads_association');
          expect(card(outerForm)).toEqual(cardBefore);
          expect(outerForm.entityNameFormControl.value).toBe('accountleads');
          finish();
        }));
      }

      it('forgets the pair and says what happened once Discard edits lets another entity through', fakeAsync(() => {
        const { intersect } = pickLead();
        const outerForm = select(intersect!);
        const dialog = editInEditor();

        outerForm.commitEntityName('contact');
        expect(memory(intersect!)).toBe('accountleads_association');
        answer(dialog, 'discard');

        expect(memory(intersect!)).toBeUndefined();
        expect(card(outerForm).text).toBe('Entity changed, so From, To and Intersect were cleared. The empty link to lead was removed.');
        finish();
      }));

      it('gives To and the card the intersect link once it is put above the node', fakeAsync(() => {
        const linkForm = select(addLink());
        let toColumns: string[] = [];
        linkForm.filteredToAttributes$.subscribe(list => toColumns = list.map(item => item.logicalName));
        settle();
        expect(toColumns).toEqual(['accountid', 'name', 'primarycontactid']);

        linkForm.pickRelation(toLead);
        settle();

        expect(toColumns).toEqual(['accountid', 'leadid']);
        expect(vi.mocked(TestBed.inject(LinkEntityService).getLinkEntities).mock.calls.map(call => call[0])).toContain('accountleads');
        expect(card(linkForm).join!.right).toEqual({ entity: 'accountleads', column: 'leadid' });
        expect(element('#link-to-attribute').closest('app-float-field')!.textContent).toContain('accountleads');
        finish();
      }));

      it('asks for the focus on the first empty field only when the change of the pair adds the link', fakeAsync(() => {
        const focus = vi.spyOn(TestBed.inject(BuilderUiEventsService), 'requestFormFocus');
        const { link, intersect } = pickLead();
        select(intersect!).pickRelation(toContact);
        settle();
        expect(focus).not.toHaveBeenCalled();

        nodeTree.removeNode(link);
        select(intersect!).pickRelation(toLead);
        settle();

        expect(focus.mock.calls).toEqual([['first-empty']]);
        finish();
      }));
    });

    it('follows the new parent: the target link is no longer judged against the entity it had', fakeAsync(() => {
      const link = addLink({ name: 'lead', from: 'leadid', to: 'accountid' });
      const linkForm = select(link);
      const parentNames: string[] = [];
      linkForm.parentName$.subscribe(name => parentNames.push(name));

      linkForm.pickRelation(toLead);
      settle();

      expect(parentNames).toEqual(['account', 'accountleads']);
      finish();
    }));
  });

  describe('the note about columns (PER-143)', () => {
    const element = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
    const note = () => element('#entity-columns-note')?.textContent?.replace(/\s+/g, ' ').trim();
    const describedBy = () => element('#link-entity-name').getAttribute('aria-describedby')?.split(' ');

    function addChild(link: TestNode, column: string): void {
      nodeTree.addNode(QueryNodeData.Attribute.NodeName, link).setAttribute(AttributeData.Attribute.Name, column);
    }

    function settleNote(): void {
      fixture.detectChanges();
      tick(300);
      fixture.detectChanges();
    }

    it('says how many nodes under the link use columns the linked entity does not have', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'contactid', to: 'primarycontactid' });
      addChild(link, 'revenue');
      addChild(link, 'fullname');
      select(link);
      settleNote();

      expect(note()).toBe('1 node uses a column that contact does not have. It is marked as an error in the tree.');
      finish();
    }));

    it('says it in the plural for several nodes', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'contactid', to: 'primarycontactid' });
      addChild(link, 'revenue');
      addChild(link, 'accountid');
      select(link);
      settleNote();

      expect(note()).toBe('2 nodes use columns that contact does not have. They are marked as errors in the tree.');
      finish();
    }));

    it('says nothing when the columns are there', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'contactid', to: 'primarycontactid' });
      addChild(link, 'fullname');
      select(link);
      settleNote();

      expect(note()).toBeUndefined();
      finish();
    }));

    it('stands between the field and the card of the link, and the field points to both', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'contactid', to: 'primarycontactid' });
      addChild(link, 'revenue');
      select(link);
      settleNote();

      expect(element('#link-join-status')).not.toBeNull();
      expect(describedBy()).toEqual(['entity-columns-note', 'link-join-status']);
      expect(element('#entity-columns-note').compareDocumentPosition(element('#link-join-status')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(element('#link-entity-name').hasAttribute('aria-invalid')).toBe(false);
      finish();
    }));

    it('leaves the note out of aria-describedby when it is gone', fakeAsync(() => {
      const link = addLink({ name: 'contact', from: 'contactid', to: 'primarycontactid' });
      addChild(link, 'fullname');
      select(link);
      settleNote();

      expect(describedBy()).not.toContain('entity-columns-note');
      finish();
    }));

    it('counts a link put under a filter for the entity above the filter', fakeAsync(() => {
      const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, filter);
      link.setAttribute(AttributeData.Link.Entity, 'contact');
      link.setAttribute(AttributeData.Link.From, 'contactid');
      link.setAttribute(AttributeData.Link.To, 'nope');
      nodeTree.selectedNode = entity;
      settleNote();

      expect(link.parent!.parent).toBe(entity);
      expect(fixture.nativeElement.querySelector('app-entity-form')).not.toBeNull();
      expect(note()).toBe('1 node uses a column that account does not have. It is marked as an error in the tree.');
      finish();
    }));
  });
});

import type { Mock } from 'vitest';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { SessionStore } from 'src/app/services/session-store';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { ControlPanelComponent } from '../../control-panel.component';
import { highlightedOption, resolveEntityName } from '../helpers/entity-name';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

const entities: EntityModel[] = [
  { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts', primaryIdAttribute: 'accountid' },
  { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts', primaryIdAttribute: 'contactid' },
];

describe('resolveEntityName', () => {
  it('cuts the spaces around the text', () => {
    expect(resolveEntityName('  account  ', entities)).toBe('account');
  });

  it('gives the exact name of the list when only the case differs', () => {
    expect(resolveEntityName('ACCount', entities)).toBe('account');
  });

  it('keeps a text that is not in the list, trimmed', () => {
    expect(resolveEntityName(' accountleads ', entities)).toBe('accountleads');
  });

  it('reads an empty text and a missing text as empty', () => {
    expect(resolveEntityName(null, entities)).toBe('');
    expect(resolveEntityName('   ', entities)).toBe('');
  });
});

describe('highlightedOption', () => {
  it('reads the highlighted option of the list the input controls', () => {
    const list = document.createElement('div');
    list.id = 'test-list';
    list.innerHTML = '<span data-opt="a"></span><span data-opt="b" data-highlighted></span>';
    document.body.appendChild(list);
    const input = document.createElement('input');
    input.setAttribute('aria-controls', 'test-list');

    expect(highlightedOption(input, 'data-opt')).toBe('b');

    list.remove();
  });

  it('is null when the input controls no list', () => {
    expect(highlightedOption(document.createElement('input'), 'data-opt')).toBeNull();
  });
});

describe('Entity form (the name field)', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;
  let getEntities: Mock;

  // The key manager of the list reads keyCode
  const keyCodes: { [name: string]: number } = { ArrowDown: 40, Enter: 13 };
  const key = (target: HTMLElement, name: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, keyCode: keyCodes[name], bubbles: true, cancelable: true }));
  const element = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
  const input = () => element('#entity-name') as HTMLInputElement;
  const name = () => entity.value('name');

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    TestBed.inject(SessionStore).setEnvironment({ url: 'https://example.test', apiUrl: 'https://example.test', friendlyName: 'Test', urlName: 'test' });
    getEntities = vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(entities));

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

  function open(): void {
    nodeTree.selectedNode = entity;
    settle();
  }

  function type(text: string): void {
    input().value = text;
    input().dispatchEvent(new Event('input'));
    settle();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  it('shows the entity of the node', fakeAsync(() => {
    open();

    expect(input().value).toBe('account');
    finish();
  }));

  it('does not write the node while typing', fakeAsync(() => {
    open();

    type('accountleads');
    tick(200);

    expect(name()).toBe('account');
    expect(input().value).toBe('accountleads');
    finish();
  }));

  it('writes the typed name on Enter', fakeAsync(() => {
    open();

    type('contact');
    key(input(), 'Enter');
    settle();

    expect(name()).toBe('contact');
    finish();
  }));

  it('writes the typed name when the field is left', fakeAsync(() => {
    open();

    input().focus();
    type('contact');
    input().blur();
    settle();

    expect(name()).toBe('contact');
    finish();
  }));

  it('writes the option that is picked with a click', fakeAsync(() => {
    open();
    input().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    type('con');

    (document.querySelector('hlm-autocomplete-item[data-entity-option="contact"]') as HTMLElement).click();
    settle();

    expect(name()).toBe('contact');
    finish();
  }));

  it('writes the highlighted option on Enter, not the text that was typed', fakeAsync(() => {
    open();
    input().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    type('con');

    key(input(), 'ArrowDown');
    settle();
    key(input(), 'Enter');
    settle();

    expect(name()).toBe('contact');
    finish();
  }));

  describe('Enter on a typed name that another name contains', () => {
    const petContact: EntityModel =
      { logicalName: 'pet_contact', displayName: 'Pet', entitySetName: 'pet_contacts', primaryIdAttribute: 'pet_contactid' };

    const hover = (logicalName: string) => {
      document.querySelector(`hlm-autocomplete-item[data-entity-option="${logicalName}"]`)!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      settle();
    };

    beforeEach(() => getEntities.mockReturnValue(of([...entities, petContact])));

    /** The field is left after Enter: it must not hold another name than the node. */
    function expectKept(text: string): void {
      expect(name()).toBe(text);
      input().blur();
      settle();
      expect(name()).toBe(text);
      expect(input().value).toBe(text);
    }

    it('takes the typed name, not the option under the resting pointer', fakeAsync(() => {
      open();
      input().focus();
      type('contact');
      hover('pet_contact');

      key(input(), 'Enter');
      settle();

      expectKept('contact');
      finish();
    }));

    it('takes it also while the list is still the one before the typing', fakeAsync(() => {
      open();
      input().focus();
      settle();
      hover('account');

      input().value = 'contact';
      input().dispatchEvent(new Event('input'));
      key(input(), 'Enter');
      settle();

      expectKept('contact');
      finish();
    }));

    it('takes the option the keys moved to', fakeAsync(() => {
      open();
      input().focus();
      type('contact');

      key(input(), 'ArrowDown');
      key(input(), 'ArrowDown');
      settle();
      key(input(), 'Enter');
      settle();

      expectKept('pet_contact');
      finish();
    }));
  });

  it('cuts the spaces around the name', fakeAsync(() => {
    open();

    type('  contact  ');
    key(input(), 'Enter');
    settle();

    expect(name()).toBe('contact');
    finish();
  }));

  it('writes the exact name of the list when only the case differs', fakeAsync(() => {
    open();

    type('CONTACT');
    key(input(), 'Enter');
    settle();

    expect(name()).toBe('contact');
    finish();
  }));

  it('shows the entity again when the name is the same but for spaces', fakeAsync(() => {
    open();

    type(' account ');
    key(input(), 'Enter');
    settle();

    expect(name()).toBe('account');
    expect(input().value).toBe('account');
    finish();
  }));

  it('takes a name that is not in the list as typed', fakeAsync(() => {
    open();

    type('accountleads');
    key(input(), 'Enter');
    settle();

    expect(name()).toBe('accountleads');
    finish();
  }));

  describe('the clear button', () => {
    const clearButton = () => element('button[aria-label="Clear entity"]');

    it('clears the name at once and keeps the focus in the field', fakeAsync(() => {
      open();

      input().focus();
      clearButton().focus();
      clearButton().click();
      settle();

      expect(name()).toBe('');
      expect(input().value).toBe('');
      expect(document.activeElement?.id).toBe('entity-name');
      finish();
    }));

    it('does not show the error of the empty name before the field is left', fakeAsync(() => {
      open();

      input().focus();
      clearButton().focus();
      clearButton().click();
      settle();

      expect(element('#error-name')?.textContent ?? '').not.toContain('required');
      input().blur();
      settle();
      expect(element('#error-name')?.textContent).toContain('Entity name is required');
      finish();
    }));

    it('clears the name when the text is deleted by hand', fakeAsync(() => {
      open();

      type('');

      expect(name()).toBe('');
      finish();
    }));
  });

  describe('the list when it has nothing to show', () => {
    const empty = () => document.querySelector('[data-testid="entity-empty"]')?.textContent?.replace(/\s+/g, ' ').trim();

    function show(text: string): void {
      open();
      input().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      type(text);
    }

    it('says that no entity matches the text', fakeAsync(() => {
      show('acount');

      expect(empty()).toBe('No entity matches "acount".');
      finish();
    }));

    it('says that the entities are loading', fakeAsync(() => {
      getEntities.mockImplementation((loading: Subject<boolean>) => {
        loading?.next(true);
        return new Subject();
      });
      show('acount');

      expect(empty()).toContain('Loading the entities…');
      finish();
    }));

    it('says that there is no environment', fakeAsync(() => {
      TestBed.inject(SessionStore).setEnvironment(null);
      show('acount');

      expect(empty()).toBe('Connect to an environment to load the entities.');
      finish();
    }));

    it('says that the load failed', fakeAsync(() => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      getEntities.mockReturnValue(throwError(() => new Error('offline')));
      show('acount');

      expect(empty()).toBe('Could not load the entities. Use Reload metadata in the menu of the tab to try again.');
      finish();
    }));
  });
});

describe('Entity form (the note about columns, PER-143)', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;

  const column = (logicalName: string) => ({ logicalName, displayName: '', attributeType: 'String' });
  const columns: { [entity: string]: ReturnType<typeof column>[] } = {
    account: [column('name'), column('revenue')],
    contact: [column('fullname'), column('name')],
  };
  const element = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
  const note = () => element('#entity-columns-note')?.textContent?.replace(/\s+/g, ' ').trim();

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    TestBed.inject(SessionStore).setEnvironment({ url: 'https://example.test', apiUrl: 'https://example.test', friendlyName: 'Test', urlName: 'test' });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(entities));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'getAttributes').mockImplementation((name: string) => of(columns[name] ?? []));
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getJoinAttributes').mockImplementation((name: string) => of(columns[name] ?? []));

    nodeTree = testQuery();
    entity = nodeTree.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

  function settle(): void {
    fixture.detectChanges();
    tick(300);
    fixture.detectChanges();
  }

  function addAttribute(column: string): void {
    nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity).setAttribute(AttributeData.Attribute.Name, column);
  }

  function open(): void {
    nodeTree.selectedNode = entity;
    settle();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  it('says nothing while every column is there', fakeAsync(() => {
    addAttribute('revenue');
    open();

    expect(note()).toBeUndefined();
    expect(element('#entity-name').getAttribute('aria-describedby')).toBeNull();
    finish();
  }));

  it('says one node after the entity is changed to one that lacks its column', fakeAsync(() => {
    addAttribute('revenue');
    open();

    entity.setAttribute(AttributeData.Entity.Name, 'contact');
    settle();

    expect(note()).toBe('1 node uses a column that contact does not have. It is marked as an error in the tree.');
    finish();
  }));

  it('says the number of the nodes when there are several', fakeAsync(() => {
    addAttribute('revenue');
    addAttribute('revenue');
    addAttribute('name');
    open();

    entity.setAttribute(AttributeData.Entity.Name, 'contact');
    settle();

    expect(note()).toBe('2 nodes use columns that contact does not have. They are marked as errors in the tree.');
    finish();
  }));

  it('is there when the form opens, and goes when the entity is changed back', fakeAsync(() => {
    addAttribute('fullname');
    open();

    expect(note()).toBe('1 node uses a column that account does not have. It is marked as an error in the tree.');

    entity.setAttribute(AttributeData.Entity.Name, 'contact');
    settle();

    expect(note()).toBeUndefined();
    finish();
  }));

  it('points the field to the note and does not mark the field as invalid', fakeAsync(() => {
    addAttribute('fullname');
    open();

    expect(element('#entity-name').getAttribute('aria-describedby')).toBe('entity-columns-note');
    expect(element('#entity-name').hasAttribute('aria-invalid')).toBe(false);
    expect(fixture.nativeElement.querySelector('.fl-invalid')).toBeNull();

    entity.setAttribute(AttributeData.Entity.Name, 'contact');
    settle();

    expect(element('#entity-name').getAttribute('aria-describedby')).toBeNull();
    finish();
  }));

  it('keeps the container in the DOM when there is no note, for the screen reader', fakeAsync(() => {
    open();

    expect(element('app-entity-columns-note').getAttribute('aria-live')).toBe('polite');
    expect(element('app-entity-columns-note').getAttribute('aria-atomic')).toBe('true');
    finish();
  }));
});

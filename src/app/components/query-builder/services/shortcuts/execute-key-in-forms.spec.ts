import type { Mock } from 'vitest';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { SessionStore } from 'src/app/services/session-store';
import { QueryTreeButtonBlockComponent } from '../../query-tree-button-block/query-tree-button-block.component';
import { ControlPanelComponent } from '../../control-panel/control-panel.component';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { AttributeEntityService } from '../entity-services/attribute-entity.service';
import { EntityEntityService } from '../entity-services/entity-entity.service';
import { LinkEntityService } from '../entity-services/link-entity.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';
import { SkipValidationService } from '../skip-validation.service';
import { XmlExecutorService } from '../xml-executor.service';
import { SHORTCUT_KEYS_STORAGE_KEY } from './shortcut-keys.service';
import { ShortcutDispatcherService } from './shortcut-dispatcher.service';
import { TestNode, TestQuery, testQuery } from '../query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

@Component({
  selector: 'app-execute-key-host',
  imports: [ControlPanelComponent, QueryTreeButtonBlockComponent],
  template: `
    <div data-pane="builder">
      <app-control-panel data-pane="builder" tabindex="-1" />
      <app-query-tree-button-block />
    </div>`
})
class HostComponent {}

describe('Execute with Ctrl+Enter from the fields of the form (PER-126)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;
  let execute: Mock;

  const accounts = [
    { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
    { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' },
    { logicalName: 'systemuser', displayName: 'User', entitySetName: 'systemusers' },
  ];
  const name: AttributeModel = { logicalName: 'name', displayName: 'Name', attributeType: 'String' };
  // The key manager of the autocomplete reads keyCode
  function press(target: HTMLElement, key: string, modifiers: KeyboardEventInit = { ctrlKey: true }): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, keyCode: key === 'Enter' ? 13 : 0, bubbles: true, cancelable: true, ...modifiers });
    target.dispatchEvent(event);
    return event;
  }

  const element = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
  const input = (id: string) => element(`#${id}`) as HTMLInputElement;
  const sent = () => execute.mock.calls.map(call => call[0] as string);

  beforeEach(() => {
    localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
    TestBed.configureTestingModule({ imports: [HostComponent], providers: [...provideQueryBuilderTesting()] });
    TestBed.inject(SessionStore).setEnvironment({ url: 'https://example.test', apiUrl: 'https://example.test', friendlyName: 'Test', urlName: 'test' });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of(accounts));
    const attributes = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributes, 'getAttributes').mockReturnValue(of([name]));
    vi.spyOn(attributes, 'getColumns').mockImplementation(columnsFromAttributes(attributes));
    vi.spyOn(attributes, 'getJoinAttributes').mockReturnValue(of([name]));
    vi.spyOn(attributes, 'getJoinColumns').mockReturnValue(of({ usable: [name], unsupported: [] }));
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [] }));
    execute = vi.spyOn(TestBed.inject(XmlExecutorService), 'execute').mockReturnValue(undefined) as unknown as Mock;
    TestBed.inject(SkipValidationService).set(true);
    TestBed.inject(ShortcutDispatcherService);

    nodeTree = testQuery();
    entity = nodeTree.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    fixture = TestBed.createComponent(HostComponent);
  });

  afterEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function open(node: TestNode): void {
    nodeTree.selectedNode = node;
    settle();
  }

  function type(field: HTMLInputElement, text: string): void {
    field.focus();
    field.value = text;
    field.dispatchEvent(new Event('input'));
    settle();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  /** The key. No time passes: the query has to run with the text of the field at once. */
  function ctrlEnter(field: HTMLElement): void {
    press(field, 'Enter');
    fixture.detectChanges();
  }

  it('runs the query with the entity that is typed in the name field, as a click on Execute does', fakeAsync(() => {
    open(entity);

    type(input('entity-name'), 'contact');
    ctrlEnter(input('entity-name'));

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toContain('name="contact"');
    expect(entity.value('name')).toBe('contact');
    finish();
  }));

  it('applies the highlighted option of the list, then runs with it', fakeAsync(() => {
    open(entity);
    const field = input('entity-name');
    type(field, 'con');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true, cancelable: true }));
    settle();

    ctrlEnter(field);

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toContain('name="contact"');
    finish();
  }));

  it('runs the query once, with no second run from the Enter handler of the field', fakeAsync(() => {
    open(entity);
    type(input('entity-name'), 'contact');

    ctrlEnter(input('entity-name'));
    tick(500);

    expect(execute).toHaveBeenCalledTimes(1);
    finish();
  }));

  it('runs the query with the entity that is typed in the name field of a link', fakeAsync(() => {
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
    open(link);

    type(input('link-entity-name'), 'systemuser');
    ctrlEnter(input('link-entity-name'));

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toContain('<link-entity name="systemuser"');
    finish();
  }));

  it('runs the query with the column that is highlighted in the list of an attribute', fakeAsync(() => {
    const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
    open(attribute);
    const field = input('attribute-name');
    type(field, 'na');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true, cancelable: true }));
    settle();

    ctrlEnter(field);

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toContain('<attribute name="name"');
    finish();
  }));

  it('runs the query with the alias that is typed in a column', fakeAsync(() => {
    const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
    attribute.setAttribute(AttributeData.Attribute.Name, 'name');
    open(attribute);

    type(input('attribute-alias'), 'title');
    ctrlEnter(input('attribute-alias'));

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toContain('alias="title"');
    finish();
  }));

  it('runs the query with the values that are typed in the list of a condition', fakeAsync(() => {
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, 'name');
    condition.setAttribute(AttributeData.Condition.Operator, 'in');
    open(condition);

    type(input('multi-values'), 'one');
    ctrlEnter(input('multi-values'));

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toContain('<value>one</value>');
    finish();
  }));

  it('does not run on Enter alone: that key still only applies the field', fakeAsync(() => {
    open(entity);
    type(input('entity-name'), 'contact');

    press(input('entity-name'), 'Enter', {});
    tick(500);

    expect(execute).not.toHaveBeenCalled();
    expect(entity.value('name')).toBe('contact');
    finish();
  }));
});

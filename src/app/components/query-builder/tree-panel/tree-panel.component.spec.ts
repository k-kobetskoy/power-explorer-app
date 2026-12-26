import { Subject } from 'rxjs';
import { TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { QueryChecks, QueryChecksService } from '../services/query-checks.service';
import { TreePanelComponent } from './tree-panel.component';
import { SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { TestNode, testQuery } from '../services/query-testing';
import { treeRowsOf } from './tree-rows';

describe('Tree panel: the keys of the row menu and of Delete (PER-126)', () => {
  beforeEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));

  function create() {
    TestBed.configureTestingModule({ imports: [TreePanelComponent], providers: [...provideQueryBuilderTesting()] });
    const component = TestBed.createComponent(TreePanelComponent).componentInstance;
    const deleteTips: string[] = [];
    component.deleteTooltip$.subscribe(text => deleteTips.push(text));
    return { component, deleteTips, keys: TestBed.inject(ShortcutKeysService) };
  }

  it('shows the first key of a command, as the table has it', () => {
    const { component } = create();

    expect(component.keyHint('duplicate')).toMatch(/^(Ctrl|Cmd)\+D$/);
    expect(component.keyHint('move-up')).toBe('Alt+Up');
    expect(component.keyHint('delete-node')).toBe('Del');
  });

  it('follows the keys of Settings, and shows nothing for a command with no key', () => {
    const { component, deleteTips, keys } = create();

    keys.assign('duplicate', 0, 'Mod+K');
    keys.remove('toggle-off', 'Mod+/');
    keys.assign('delete-node', 0, 'F2');

    expect(component.keyHint('duplicate')).toMatch(/^(Ctrl|Cmd)\+K$/);
    expect(component.keyHint('toggle-off')).toBe('');
    expect(deleteTips.at(-1)).toBe('Delete node (F2)');
  });
});

describe('Tree panel: Add another on the fetch (PER-267)', () => {
  it('is offered neither by the row of the fetch nor by that of the entity', () => {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting()] });

    const rows = treeRowsOf(testQuery().state);

    expect(rows.map(row => [row.node.tag, row.canAddAnother])).toEqual([['fetch', false], ['entity', false]]);
  });
});

describe('Tree panel: Add another on a value node', () => {
  function addAnotherButtons(root: HTMLElement): number {
    return root.querySelectorAll('.add-sibling-button[aria-label="Add another value"]').length;
  }

  it('is offered under a multi-value operator only', fakeAsync(() => {
    TestBed.configureTestingModule({ imports: [TreePanelComponent], providers: [...provideQueryBuilderTesting()] });
    const nodeTree = testQuery();
    const entity = nodeTree.root.next;
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, 'name');
    condition.setAttribute(AttributeData.Condition.Operator, 'eq');
    nodeTree.addNode(QueryNodeData.Value.NodeName, condition);

    const fixture = TestBed.createComponent(TreePanelComponent);
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
    expect(addAnotherButtons(fixture.nativeElement)).toBe(0);

    condition.setAttribute(AttributeData.Condition.Operator, 'in');
    tick(100);
    fixture.detectChanges();
    expect(addAnotherButtons(fixture.nativeElement)).toBe(1);

    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));
});

describe('Tree panel: the marks of a node', () => {
  const rowMarks = (root: HTMLElement, selector: string) => root.querySelectorAll(`.tree-row ${selector}`).length;

  function setup() {
    TestBed.configureTestingModule({ imports: [TreePanelComponent], providers: [...provideQueryBuilderTesting()] });
    const nodeTree = testQuery();
    const entity = nodeTree.root.next;
    const results$ = new Subject<QueryChecks>();
    Object.defineProperty(TestBed.inject(QueryChecksService), 'checks$', { value: results$ });
    const fixture = TestBed.createComponent(TreePanelComponent);
    const render = () => { fixture.detectChanges(); tick(100); fixture.detectChanges(); };
    /** The same answer for each of the nodes. */
    const answer = (nodes: TestNode[], errors: string[], waiting = false) => results$.next({
      byNode: new Map(nodes.map(node => [node.id, { problems: [], errors, checkingFields: new Set(waiting ? ['name'] : []) }]))
    } as unknown as QueryChecks);
    return { nodeTree, entity: entity!, answer, fixture, render };
  }

  it('shows no error icon until the checks answer', fakeAsync(() => {
    const { entity, answer, fixture, render } = setup();
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(0);

    answer([entity], ['Entity is not valid']);
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(1);

    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('shows no error icon for an answer without a text, and shows it when the text comes', fakeAsync(() => {
    const { entity, answer, fixture, render } = setup();
    render();

    answer([entity], [], true);
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(0);
    expect(rowMarks(fixture.nativeElement, '.warning-icon')).toBe(0);

    answer([entity], ["Entity 'x' not found."]);
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(1);

    answer([entity], []);
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(0);

    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('shows a warning icon only after the checks answered that the node is valid', fakeAsync(() => {
    const { nodeTree, entity, answer, fixture, render } = setup();
    const attributes = [0, 1].map(() => {
      const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      attribute.setAttribute(AttributeData.Attribute.Name, 'name');
      return attribute;
    });
    render();
    expect(rowMarks(fixture.nativeElement, '.warning-icon')).toBe(0);

    answer(attributes, []);
    render();
    expect(rowMarks(fixture.nativeElement, '.warning-icon')).toBe(2);

    answer(attributes, [], true);
    render();
    expect(rowMarks(fixture.nativeElement, '.warning-icon')).toBe(0);

    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));
});

describe('Tree panel: a click on the eye (PER-336)', () => {
  it('turns the node off and leaves the focus on the tree', fakeAsync(() => {
    TestBed.configureTestingModule({ imports: [TreePanelComponent], providers: [...provideQueryBuilderTesting()] });
    const nodeTree = testQuery();
    const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, nodeTree.root.next);
    const fixture = TestBed.createComponent(TreePanelComponent);
    const render = () => { fixture.detectChanges(); tick(100); fixture.detectChanges(); };
    render();
    const eye: HTMLButtonElement = fixture.nativeElement.querySelector(`#tree-node-${attribute.id} .turn-off-button`);

    eye.focus();
    eye.click();
    render();

    expect(eye.getAttribute('aria-label')).toBe('Turn on');
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('[data-tree]'));
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));
});

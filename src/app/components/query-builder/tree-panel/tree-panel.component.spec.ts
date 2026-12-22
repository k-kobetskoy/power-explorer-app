import { Subject } from 'rxjs';
import { TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { ValidationResult } from '../models/validation-result';
import { TreePanelComponent } from './tree-panel.component';
import { SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';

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

describe('Tree panel: Add another on a value node', () => {
  function addAnotherButtons(root: HTMLElement): number {
    return root.querySelectorAll('.add-sibling-button[aria-label="Add another value"]').length;
  }

  it('is offered under a multi-value operator only', fakeAsync(() => {
    TestBed.configureTestingModule({ imports: [TreePanelComponent], providers: [...provideQueryBuilderTesting()] });
    const nodeTree = TestBed.inject(NodeTreeService);
    const entity = nodeTree.getNodeTree().value.root.next;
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
    const nodeTree = TestBed.inject(NodeTreeService);
    const entity = nodeTree.getNodeTree().value.root.next;
    const checks = new Subject<ValidationResult>();
    entity!.validationResult$ = checks;
    const fixture = TestBed.createComponent(TreePanelComponent);
    const render = () => { fixture.detectChanges(); tick(100); fixture.detectChanges(); };
    return { nodeTree, entity, checks, fixture, render };
  }

  it('shows no error icon until the checks answer', fakeAsync(() => {
    const { fixture, render, checks } = setup();
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(0);

    checks.next({ isValid: false, errors: ['Entity is not valid'] });
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(1);

    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('shows no error icon for an answer without a text, and shows it when the text comes', fakeAsync(() => {
    const { fixture, render, checks } = setup();
    render();

    checks.next({ isValid: false, errors: [] });
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(0);
    expect(rowMarks(fixture.nativeElement, '.warning-icon')).toBe(0);

    checks.next({ isValid: false, errors: ["Entity 'x' not found."] });
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(1);

    checks.next({ isValid: true, errors: [] });
    render();
    expect(rowMarks(fixture.nativeElement, '.error-icon')).toBe(0);

    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));

  it('shows a warning icon only after the checks answered that the node is valid', fakeAsync(() => {
    const { nodeTree, entity, checks, fixture, render } = setup();
    for (let i = 0; i < 2; i++) {
      const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      attribute.setAttribute(AttributeData.Attribute.Name, 'name');
      attribute.validationResult$ = checks;
    }
    render();
    expect(rowMarks(fixture.nativeElement, '.warning-icon')).toBe(0);

    checks.next({ isValid: true, errors: [] });
    render();
    expect(rowMarks(fixture.nativeElement, '.warning-icon')).toBe(2);

    checks.next({ isValid: false, errors: [] });
    render();
    expect(rowMarks(fixture.nativeElement, '.warning-icon')).toBe(0);

    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }));
});

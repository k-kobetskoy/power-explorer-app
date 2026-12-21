import { Subject } from 'rxjs';
import { TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { ValidationResult } from '../models/validation-result';
import { TreePanelComponent } from './tree-panel.component';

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

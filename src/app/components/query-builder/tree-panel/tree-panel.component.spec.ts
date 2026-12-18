import { TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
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

import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { QueryNode } from '../../../models/query-node';
import { NodeTreeService } from '../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { QuickActionsComponent } from './quick-actions.component';

describe('Quick actions', () => {
  let fixture: ComponentFixture<QuickActionsComponent>;
  let nodeTree: NodeTreeService;
  let entity: QueryNode;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [QuickActionsComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    nodeTree = TestBed.inject(NodeTreeService);
    entity = nodeTree.getNodeTree().value.root.next!;
    fixture = TestBed.createComponent(QuickActionsComponent);
  });

  function actionsOf(node: QueryNode): string[] {
    fixture.componentRef.setInput('selectedNode', node);
    fixture.detectChanges();
    return fixture.debugElement.queryAll(By.css('.quick-actions button')).map(button => button.nativeElement.textContent.trim());
  }

  it('offers Attribute, Filter, Order and Link on an entity, and no All Attributes', fakeAsync(() => {
    expect(actionsOf(entity)).toEqual(['Attribute', 'Filter', 'Order', 'Link']);
    expect(fixture.componentInstance.getNodeActions()).not.toContain(QueryNodeData.AllAttributes.NodeName);
    fixture.destroy();
    flush();
  }));

  it('offers Attribute, Filter, Order and Link on a link-entity, and no All Attributes', fakeAsync(() => {
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
    expect(actionsOf(link)).toEqual(['Attribute', 'Filter', 'Order', 'Link']);
    fixture.destroy();
    flush();
  }));

  it('offers only Filter and Link on a link that filters the parent rows', fakeAsync(() => {
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, filter);
    expect(actionsOf(link)).toEqual(['Filter', 'Link']);
    fixture.destroy();
    flush();
  }));

  it('keeps All Attributes in the actions of the node, which the XML editor and Parse use', fakeAsync(() => {
    expect(entity.actions).toContain(QueryNodeData.AllAttributes.NodeName);
    fixture.destroy();
    flush();
  }));
});

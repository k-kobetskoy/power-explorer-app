import { ComponentFixture, TestBed, fakeAsync, flush, flushMicrotasks } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { QuickActionsComponent } from './quick-actions.component';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';

describe('Quick actions', () => {
  let fixture: ComponentFixture<QuickActionsComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [QuickActionsComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    nodeTree = testQuery();
    entity = nodeTree.root.next!;
    fixture = TestBed.createComponent(QuickActionsComponent);
  });

  function actionsOf(node: TestNode): string[] {
    fixture.componentRef.setInput('nodeId', node.id);
    // The store reads a change of the old tree in a microtask
    flushMicrotasks();
    fixture.detectChanges();
    return fixture.debugElement.queryAll(By.css('.quick-actions button')).map(button => button.nativeElement.textContent.trim());
  }

  it('offers Attribute, Filter, Order and Link on an entity, and no All Attributes', fakeAsync(() => {
    expect(actionsOf(entity)).toEqual(['Attribute', 'Filter', 'Order', 'Link']);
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

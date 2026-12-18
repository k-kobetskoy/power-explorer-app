import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { conditionEntityMetadata$ } from './entity-metadata';

describe('conditionEntityMetadata$', () => {
  function setUp() {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting()] });
    spyOn(TestBed.inject(EntityEntityService), 'getEntities').and.returnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' }
    ]));
    const nodeTree = TestBed.inject(NodeTreeService);
    const entity = nodeTree.getNodeTree().value.root.next;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
    link.setAttribute(AttributeData.Link.Entity, 'contact');
    link.setAttribute(AttributeData.Link.Alias, 'c');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    tick(100);
    return condition;
  }

  function loadedFor(condition: ReturnType<typeof setUp>): string[] {
    const loaded: string[] = [];
    const shown: string[] = [];
    conditionEntityMetadata$(condition, {
      load: (name: string) => { loaded.push(name); return of(name); },
      empty: '',
      retryOn$: of()
    }).subscribe(value => shown.push(value));
    tick(100);
    return shown;
  }

  it('loads the parent entity for a condition without entityname', fakeAsync(() => {
    expect(loadedFor(setUp())).toEqual(['account']);
  }));

  it('loads the link-entity found by alias', fakeAsync(() => {
    const condition = setUp();
    condition.setAttribute(AttributeData.Condition.Entity, 'c');
    expect(loadedFor(condition)).toEqual(['contact']);
  }));

  it('loads the link-entity found by name when it has no alias', fakeAsync(() => {
    const condition = setUp();
    condition.getRootNode().next.next.setAttribute(AttributeData.Link.Alias, '');
    condition.setAttribute(AttributeData.Condition.Entity, 'contact');
    expect(loadedFor(condition)).toEqual(['contact']);
  }));

  it('is empty when no link-entity matches', fakeAsync(() => {
    const condition = setUp();
    condition.setAttribute(AttributeData.Condition.Entity, 'missing');
    expect(loadedFor(condition)).toEqual(['']);
  }));
});

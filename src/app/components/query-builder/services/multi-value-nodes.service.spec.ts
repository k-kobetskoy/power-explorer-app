import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { MultiValueNodesService } from './multi-value-nodes.service';
import { NodeTreeService } from './node-tree.service';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { provideQueryBuilderTesting } from './query-builder-test-providers';

describe('MultiValueNodesService', () => {
  let service: MultiValueNodesService;
  let tree: NodeTreeService;
  let parent: QueryNode;

  const values = () => service.getValueNodes(parent).map(n => n.findAttribute('valuenodeinnertext').value$.value);

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    service = TestBed.inject(MultiValueNodesService);
    tree = TestBed.inject(NodeTreeService);
    const entity = tree.getNodeTree().value.root.next;
    parent = tree.addNode(QueryNodeData.Filter.NodeName, entity).next;
  });

  it('drops duplicates inside one batch', fakeAsync(() => {
    service.processMultiValues(parent, '1, 2, 1');
    expect(values()).toEqual(['1', '2']);
    flush();
  }));

  it('drops values the condition already has, ignoring case, across batches', fakeAsync(() => {
    service.processMultiValues(parent, 'a, 2');
    service.processMultiValues(parent, 'A, 3');
    expect(values()).toEqual(['a', '2', '3']);
    flush();
  }));
});

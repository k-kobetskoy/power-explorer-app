import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { MultiValueNodesService } from './multi-value-nodes.service';
import { NodeTreeService } from './node-tree.service';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { provideQueryBuilderTesting } from './query-builder-test-providers';

import { isPastedList, splitPastedList } from './multi-value-nodes.service';

describe('MultiValueNodesService', () => {
  let service: MultiValueNodesService;
  let tree: NodeTreeService;
  let parent: QueryNode;

  const values = () => service.getValueNodes(parent).map(n => n.findAttribute('valuenodeinnertext')!.value$.value);

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    service = TestBed.inject(MultiValueNodesService);
    tree = TestBed.inject(NodeTreeService);
    const entity = tree.getNodeTree().value.root.next;
    parent = tree.addNode(QueryNodeData.Filter.NodeName, entity).next!;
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

  it('tells how many values were added and how many were already there', fakeAsync(() => {
    expect(service.processMultiValues(parent, 'a, b, a')).toEqual({ added: 2, duplicates: 1 });
    expect(service.processMultiValues(parent, 'B, c')).toEqual({ added: 1, duplicates: 1 });
    expect(service.processMultiValues(parent, ' , ')).toEqual({ added: 0, duplicates: 0 });
    flush();
  }));

  it('adds a pasted list one value per line and keeps the commas inside a value', fakeAsync(() => {
    const result = service.processPastedList(parent, 'Smith, John\r\n  Doe, Jane  \n\n\nSmith, John\n');

    expect(values()).toEqual(['Smith, John', 'Doe, Jane']);
    expect(result).toEqual({ added: 2, duplicates: 1 });
    flush();
  }));

  it('adds a pasted list in one change of the tree', fakeAsync(() => {
    let emissions = 0;
    tree.getNodeTree().subscribe(() => emissions++);
    emissions = 0;

    service.processPastedList(parent, 'a\nb\nc\nd');

    expect(emissions).toBe(1);
    flush();
  }));

  describe('pasted text', () => {
    it('is a list when it has a line break or a tab', () => {
      expect(isPastedList('a\nb')).toBe(true);
      expect(isPastedList('a\r\nb')).toBe(true);
      expect(isPastedList('a\tb')).toBe(true);
      expect(isPastedList('Smith, John\n')).toBe(true);
    });

    it('is not a list without them', () => {
      expect(isPastedList('a, b')).toBe(false);
      expect(isPastedList('')).toBe(false);
      expect(isPastedList(undefined!)).toBe(false);
    });

    it('splits on lines and tabs, not on commas', () => {
      expect(splitPastedList('a\tb\r\nc\rd\n,\n')).toEqual(['a', 'b', 'c', 'd', ',']);
    });
  });
});

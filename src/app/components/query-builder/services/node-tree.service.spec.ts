import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { NodeTreeService } from './node-tree.service';
import { QueryNodeData } from '../models/constants/query-node-data';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNode } from '../models/query-node';
import { AttributeFactoryService } from './attribute-services/attribute-factory.service';
import { DefaultTopService } from 'src/app/services/default-top.service';
import { AttributeNames } from '../models/constants/attribute-names';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { queryText } from './query-model-testing';
import { readOldTree } from '../store/old-tree-reader';
import { QueryStore } from '../store/query-store';
import { errorsOfNode } from './query-checks-testing';

describe('NodeTreeService', () => {
  let nodeTreeService: NodeTreeService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTreeService = TestBed.inject(NodeTreeService);
  });

  describe('initial top', () => {
    afterEach(() => localStorage.removeItem('power-explorer.default-top'));

    // The tree is built when the service is created, so the setting has to be in place before that
    const freshService = () => {
      const top = TestBed.inject(DefaultTopService).top;
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
      expect(TestBed.inject(DefaultTopService).top).toBe(top);
      return TestBed.inject(NodeTreeService);
    };
    const topOf = () => nodeTreeService.getNodeTree().value.root.attributes$.value.find(a => a.editorName === AttributeNames.rootTop)?.value$.value;

    it('is 10 by default', () => {
      expect(topOf()).toBe('10');
    });

    it('uses the default top setting', () => {
      TestBed.inject(DefaultTopService).setTop(250);
      nodeTreeService = freshService();
      expect(topOf()).toBe('250');
    });

    it('has no top when the setting is empty', () => {
      TestBed.inject(DefaultTopService).setTop(null);
      nodeTreeService = freshService();
      expect(topOf()).toBeUndefined();
    });
  });

  it('removing a node disposes its whole subtree, not only the first chain of children', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
    const firstCondition = filter.next;
    const secondCondition = nodeTreeService.addNode(QueryNodeData.Condition.NodeName, filter);
    const valueNode = nodeTreeService.addValueNode(secondCondition, '1');

    const disposed = new Set<string>();
    const watch = { filter, firstCondition, secondCondition, valueNode };
    for (const [name, node] of Object.entries(watch)) {
      node!.destroyed$.subscribe({ complete: () => disposed.add(name) });
    }

    nodeTreeService.removeNode(filter);

    expect([...disposed].sort()).toEqual(['filter', 'firstCondition', 'secondCondition', 'valueNode']);
    expect(entity!.next).toBeNull();
    flush();
  }));

  describe('comments (PER-123)', () => {
    const tidy = (text: string) => text.replace(/\n\s*/g, '');

    it('go with a removed node and its subtree, and a parent with comments inside stays open', fakeAsync(() => {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
      const kept = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
      filter.comments = { before: [' filter '], after: [' after filter '], inside: [] };
      filter.next!.comments = { before: [' condition '], after: [], inside: [] };
      kept.comments = { before: [' kept '], after: [], inside: [] };
      entity!.comments = { before: [], after: [], inside: [' in entity '] };

      nodeTreeService.removeNode(filter);

      const text = queryText(nodeTreeService.getNodeTree().value.root);
      expect(text).not.toContain('filter');
      expect(text).not.toContain('condition');
      expect(tidy(text)).toBe('<fetch top="10"><entity><!-- kept --><attribute /><!-- in entity --></entity></fetch>');
      flush();
    }));

    it('keep a parent open when its last child is removed', fakeAsync(() => {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const attribute = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
      entity!.comments = { before: [], after: [], inside: [' note '] };

      nodeTreeService.removeNode(attribute);

      expect(tidy(queryText(nodeTreeService.getNodeTree().value.root))).toBe('<fetch top="10"><entity><!-- note --></entity></fetch>');
      flush();
    }));

    it('are not on a node that was added', () => {
      const entity = nodeTreeService.getNodeTree().value.root.next;

      expect(nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity).comments).toBeUndefined();
    });
  });

  it('emits treeChanged$ for structure and attribute value changes', fakeAsync(() => {
    let changes = 0;
    const sub = nodeTreeService.treeChanged$.subscribe(() => changes++);
    const entity = nodeTreeService.getNodeTree().value.root.next;

    const attributeNode = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
    expect(changes).toBe(1);

    attributeNode.setAttribute(AttributeData.Attribute.Name, 'name');
    const afterSet = changes;
    expect(afterSet).toBeGreaterThan(1);

    // Setting the same value again is not a change
    attributeNode.setAttribute(AttributeData.Attribute.Name, 'name');
    expect(changes).toBe(afterSet);

    attributeNode.removeAttribute(AttributeData.Attribute.Name.EditorName);
    expect(changes).toBe(afterSet + 1);

    nodeTreeService.removeNode(attributeNode);
    expect(changes).toBe(afterSet + 2);
    sub.unsubscribe();
    flush();
  }));

  it('moves the selection to the previous node when the selected node or its ancestor is removed', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    const first = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
    const second = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
    let selected!: QueryNode;
    const sub = nodeTreeService.selectedNode$.subscribe(node => selected = node);

    nodeTreeService.removeNode(second);
    expect(selected).toBe(first);

    const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
    expect(selected).toBe(filter.next);

    nodeTreeService.removeNode(filter);
    expect(selected).toBe(first);
    sub.unsubscribe();
    flush();
  }));

  it('does not select a hidden node when the node below a collapsed link-entity is removed', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    const link = nodeTreeService.addNode(QueryNodeData.Link.NodeName, entity);
    const inner = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, link);
    const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
    nodeTreeService.toggleNode(link);
    expect(inner.visible).toBe(false);
    nodeTreeService.selectedNode$ = filter;
    let selected!: QueryNode;
    const sub = nodeTreeService.selectedNode$.subscribe(node => selected = node);

    nodeTreeService.removeNode(filter);

    expect(selected).toBe(link);
    expect(selected.visible).toBe(true);
    sub.unsubscribe();
    flush();
  }));

  it('keeps the selection when another node is removed', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    const first = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
    const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
    const second = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
    let selected!: QueryNode;
    const sub = nodeTreeService.selectedNode$.subscribe(node => selected = node);

    nodeTreeService.removeNode(first);
    expect(selected).toBe(second);

    nodeTreeService.removeNode(filter);
    expect(selected).toBe(second);
    sub.unsubscribe();
    flush();
  }));

  it('creates attributes the registry does not know without errors instead of failing', () => {
    const node = nodeTreeService.getNodeTree().value.root;
    const attribute = TestBed.inject(AttributeFactoryService).createAttribute('custom', node, 'x');

    expect(attribute.value$.value).toBe('x');
    node.addAttribute(attribute);
    TestBed.inject(QueryStore).replaceTree(readOldTree(node).tree);
    expect(errorsOfNode(node)).toEqual([]);
  });

  describe('batches', () => {
    function condition(): QueryNode {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
      return filter.next!;
    }

    function countEmissions(): { count: () => number, stop: () => void } {
      let count = 0;
      const subscription = nodeTreeService.getNodeTree().subscribe(() => count++);
      count = 0;
      return { count: () => count, stop: () => subscription.unsubscribe() };
    }

    it('adds several value nodes with one nodeTree$ emission, in order, under the condition', fakeAsync(() => {
      const parent = condition();
      const emissions = countEmissions();

      const valueNodes = nodeTreeService.addValueNodes(parent, ['a', 'b', 'c']);

      expect(emissions.count()).toBe(1);
      expect(valueNodes.map(node => node.findAttribute('valuenodeinnertext')!.value$.value)).toEqual(['a', 'b', 'c']);
      expect([...nodeTreeService.getNodeTree().value].filter(node => node.tagName === 'value')).toEqual(valueNodes);
      expect(valueNodes.every(node => node.parent === parent && node.level === parent.level + 1)).toBe(true);
      emissions.stop();
      flush();
    }));

    it('adds nothing, and does not emit, for an empty batch', fakeAsync(() => {
      const parent = condition();
      const emissions = countEmissions();

      expect(nodeTreeService.addValueNodes(parent, [])).toEqual([]);
      expect(emissions.count()).toBe(0);
      emissions.stop();
      flush();
    }));

    it('removes several nodes with one nodeTree$ emission and disposes them', fakeAsync(() => {
      const parent = condition();
      const valueNodes = nodeTreeService.addValueNodes(parent, ['a', 'b', 'c']);
      const disposed: boolean[] = [];
      valueNodes.forEach(node => node.destroyed$.subscribe({ complete: () => disposed.push(true) }));
      const emissions = countEmissions();

      nodeTreeService.removeNodes(valueNodes);

      expect(emissions.count()).toBe(1);
      expect(disposed.length).toBe(3);
      expect([...nodeTreeService.getNodeTree().value].some(node => node.tagName === 'value')).toBe(false);
      expect(parent.next).toBeNull();
      expect(parent.expandable).toBe(false);
      emissions.stop();
      flush();
    }));

    it('removes a node that is under another node of the batch together with that node', fakeAsync(() => {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
      const inner = filter.next;
      const emissions = countEmissions();

      nodeTreeService.removeNodes([inner!, filter]);

      expect(emissions.count()).toBe(1);
      expect(entity!.next).toBeNull();
      emissions.stop();
      flush();
    }));
  });

  describe('insertLinkAbove (PER-88)', () => {
    function link(parent: QueryNode, name: string): QueryNode {
      const node = nodeTreeService.addNode(QueryNodeData.Link.NodeName, parent);
      node.setAttribute(AttributeData.Link.Entity, name);
      return node;
    }

    function levels(): number[] {
      const result: number[] = [];
      for (let node = nodeTreeService.getNodeTree().value.root; node; node = node.next!) {
        result.push(node.level);
      }
      return result;
    }

    it('puts the new link between the link and its parent and moves the whole subtree one level down', fakeAsync(() => {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const first = link(entity!, 'contact');
      const target = link(entity!, 'lead');
      const attribute = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, target);
      const nested = nodeTreeService.addNode(QueryNodeData.Link.NodeName, target);
      const last = link(entity!, 'task');

      const intersect = nodeTreeService.insertLinkAbove(target, [[AttributeData.Link.Entity, 'accountleads']]);

      expect(first.next).toBe(intersect);
      expect(intersect.next).toBe(target);
      expect(target.next).toBe(attribute);
      expect(nested.next).toBe(last);
      expect(intersect.parent).toBe(entity);
      expect(target.parent).toBe(intersect);
      expect(attribute.parent).toBe(target);
      expect(levels()).toEqual([0, 1, 2, 2, 3, 4, 4, 2]);
      expect(intersect.expandable).toBe(true);
      expect(intersect.attributes$.value.map(a => a.value$.value)).toEqual(['accountleads']);
      flush();
    }));

    it('emits the tree once and tells that the query changed, like addNode', fakeAsync(() => {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const target = link(entity!, 'lead');
      let emissions = 0;
      let changes = 0;
      const trees = nodeTreeService.getNodeTree().subscribe(() => emissions++);
      const treeChanges = nodeTreeService.treeChanged$.subscribe(() => changes++);
      emissions = 0;

      nodeTreeService.insertLinkAbove(target, [[AttributeData.Link.Entity, 'accountleads'], [AttributeData.Link.Intersect, 'true']]);

      expect(emissions).toBe(1);
      // One for each attribute of the new link and one for the insert itself
      expect(changes).toBeGreaterThanOrEqual(1);
      trees.unsubscribe();
      treeChanges.unsubscribe();
      flush();
    }));

    it('keeps the selection on the link and tells whoever follows its parent entity', fakeAsync(() => {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const target = link(entity!, 'lead');
      nodeTreeService.selectedNode$ = target;
      let selected!: QueryNode;
      const selection = nodeTreeService.selectedNode$.subscribe(node => selected = node);
      const parents: QueryNode[] = [];
      const parentSubscription = target.parentEntity$().subscribe(parent => parents.push(parent!));

      const intersect = nodeTreeService.insertLinkAbove(target, [[AttributeData.Link.Entity, 'accountleads']]);

      expect(selected).toBe(target);
      expect(parents).toEqual([entity, intersect]);
      selection.unsubscribe();
      parentSubscription.unsubscribe();
      flush();
    }));

    it('renders the pair with the children under the link they belonged to', fakeAsync(() => {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const target = link(entity!, 'lead');
      nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, target).setAttribute(AttributeData.Attribute.Name, 'subject');

      nodeTreeService.insertLinkAbove(target, [[AttributeData.Link.Entity, 'accountleads'], [AttributeData.Link.Intersect, 'true']]);

      const xml = queryText(nodeTreeService.getNodeTree().value.root).replace(/\s+/g, ' ');
      expect(xml).toContain('<link-entity name="accountleads" intersect="true"> <link-entity name="lead"> <attribute name="subject" /> </link-entity> </link-entity>');
      flush();
    }));

    it('works for a link under a filter, which takes the intersect link in its place', fakeAsync(() => {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
      const target = link(filter, 'lead');

      const intersect = nodeTreeService.insertLinkAbove(target, [[AttributeData.Link.Entity, 'accountleads']]);

      expect(intersect.parent).toBe(filter);
      expect(target.parent).toBe(intersect);
      expect(target.getParentEntity()).toBe(intersect);
      expect(filter.next!.next).toBe(intersect);
      flush();
    }));
  });

  describe('a filter under a filter (PER-140)', () => {
    function entityWithFilter(): { entity: QueryNode, filter: QueryNode } {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
      return { entity: entity!, filter };
    }

    it('offers exactly Condition, Filter and Link as the "add" actions of a filter (PER-70)', () => {
      const { filter } = entityWithFilter();

      expect(filter.actions).toEqual(['Condition', 'Filter', 'Link']);
    });

    it('adds the nested filter with the right parent and level, an empty condition, and selects that condition', fakeAsync(() => {
      const { filter } = entityWithFilter();

      const nested = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, filter);

      expect(nested.parent).toBe(filter);
      expect(nested.level).toBe(filter.level + 1);
      expect(nested.findAttribute('type')).toBeFalsy();
      const nestedCondition = nested.next;
      expect(nestedCondition!.tagName).toBe('condition');
      expect(nestedCondition!.parent).toBe(nested);
      expect(nestedCondition!.level).toBe(nested.level + 1);
      let selected!: QueryNode;
      nodeTreeService.selectedNode$.subscribe(node => selected = node).unsubscribe();
      expect(selected).toBe(nestedCondition);
      flush();
    }));

    it('puts the nested filter after the conditions of the parent, and a condition added later before it', fakeAsync(() => {
      const { filter } = entityWithFilter();
      const first = filter.next;
      const nested = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, filter);

      const later = nodeTreeService.addNode(QueryNodeData.Condition.NodeName, filter);

      const order = [...nodeTreeService.getNodeTree().value];
      expect(order.indexOf(first!)).toBeLessThan(order.indexOf(later));
      expect(order.indexOf(later)).toBeLessThan(order.indexOf(nested));
      expect(later.parent).toBe(filter);
      expect(later.level).toBe(first!.level);
      expect(nested.parent).toBe(filter);
      flush();
    }));
  });
});

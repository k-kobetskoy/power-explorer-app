import { TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { NodeTreeService } from './node-tree.service';
import { HISTORY_LIMIT, HISTORY_SETTLE_MS, QueryHistoryService } from './query-history.service';
import { QueryRenderService, renderFetchXml } from './query-render.service';
import { QueryTreeBuilderService } from './query-tree-builder.service';
import { snapshotOf } from './query-snapshot-reader';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { QueryNodeData } from '../models/constants/query-node-data';
import { AttributeAttriubuteData, ConditionAttributeData, LinkAttributeData } from '../models/constants/attribute-data';
import { QueryNode } from '../models/query-node';
import { sameQuery } from '../models/query-snapshot';

describe('QueryHistoryService', () => {
  let tree: NodeTreeService;
  let history: QueryHistoryService;

  const root = () => tree.getNodeTree().value.root;
  const entity = () => root().next;
  const xml = () => renderFetchXml(root());
  const settle = () => flushMicrotasks();

  function configure(settleMs = 0) {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting(), { provide: HISTORY_SETTLE_MS, useValue: settleMs }] });
    tree = TestBed.inject(NodeTreeService);
    TestBed.inject(QueryRenderService);
    history = TestBed.inject(QueryHistoryService);
  }

  describe('steps', () => {
    beforeEach(() => configure());

    it('starts with nothing to undo or redo', () => {
      expect(history.canUndo).toBe(false);
      expect(history.canRedo).toBe(false);
    });

    it('undoes and redoes an added node, which keeps its id', fakeAsync(() => {
      const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      const id = attribute.id;
      settle();
      expect(history.canUndo).toBe(true);

      history.undo();
      expect(entity()!.next).toBeNull();
      expect(history.canRedo).toBe(true);

      history.redo();
      expect(entity()!.next!.id).toBe(id);
      expect(history.canRedo).toBe(false);
      flush();
    }));

    it('replaces the tree: the nodes after an undo are new objects with the old ids', fakeAsync(() => {
      const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      attribute.setAttribute(AttributeAttriubuteData.Name, 'name');
      settle();
      const before = xml();

      tree.removeNode(attribute);
      settle();
      expect(xml()).not.toBe(before);

      history.undo();
      expect(xml()).toBe(before);
      expect(entity()!.next).not.toBe(attribute);
      expect(entity()!.next!.id).toBe(attribute.id);
      flush();
    }));

    it('makes one step of a filter with its first condition', fakeAsync(() => {
      tree.addNode(QueryNodeData.Filter.NodeName, entity());
      settle();

      history.undo();

      expect(entity()!.next).toBeNull();
      expect(history.canUndo).toBe(false);
      flush();
    }));

    it('makes one step of several attributes written in one action', fakeAsync(() => {
      const link = tree.addNode(QueryNodeData.Link.NodeName, entity());
      settle();
      link.setAttribute(LinkAttributeData.Entity, 'contact');
      link.setAttribute(LinkAttributeData.From, 'parentcustomerid');
      link.setAttribute(LinkAttributeData.To, 'accountid');
      settle();

      history.undo();

      expect(entity()!.next!.attributes$.value.length).toBe(0);
      expect(xml()).toContain('<link-entity />');
      history.undo();
      expect(entity()!.next).toBeNull();
      flush();
    }));

    it('groups what runs inside a transaction, also when it is nested', fakeAsync(() => {
      history.transaction(() => {
        tree.addNode(QueryNodeData.Attribute.NodeName, entity());
        history.transaction(() => tree.addNode(QueryNodeData.Attribute.NodeName, entity()));
      });

      history.undo();

      expect(entity()!.next).toBeNull();
      flush();
    }));

    it('clears redo when something new is done', fakeAsync(() => {
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();
      history.undo();
      expect(history.canRedo).toBe(true);

      tree.addNode(QueryNodeData.Order.NodeName, entity());
      settle();

      expect(history.canRedo).toBe(false);
      flush();
    }));

    it('does not count a change that leaves the query as it was', fakeAsync(() => {
      const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      attribute.setAttribute(AttributeAttriubuteData.Name, 'name');
      settle();
      history.undo();
      history.redo();
      const steps = history.canUndo;

      attribute.setAttribute(AttributeAttriubuteData.Name, 'name');
      settle();

      expect(history.canUndo).toBe(steps);
      expect(history.canRedo).toBe(false);
      flush();
    }));

    it('keeps at most HISTORY_LIMIT steps', fakeAsync(() => {
      for (let step = 0; step < HISTORY_LIMIT + 5; step++) {
        tree.addNode(QueryNodeData.Attribute.NodeName, entity());
        settle();
      }

      let undone = 0;
      while (history.undo()) {
        undone++;
      }

      expect(undone).toBe(HISTORY_LIMIT);
      flush();
    }));

    it('renders the editor text again after an undo', fakeAsync(() => {
      let text = '';
      tree.xmlRequest$.subscribe(value => text = value);
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      tick(50);
      expect(text).toContain('<attribute');

      history.undo();

      expect(text).not.toContain('<attribute');
      flush();
    }));
  });

  describe('typing', () => {
    let input: HTMLInputElement;

    beforeEach(() => {
      configure();
      input = document.createElement('input');
      document.body.appendChild(input);
    });

    afterEach(() => input.remove());

    it('is one step for a word while the field keeps the focus', fakeAsync(() => {
      const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();
      input.focus();

      for (const text of ['n', 'na', 'nam', 'name']) {
        attribute.setAttribute(AttributeAttriubuteData.Name, text);
        settle();
      }

      history.undo();

      expect(attribute.id).toBe(entity()!.next!.id);
      expect(entity()!.next!.attributes$.value.length).toBe(0);
      history.undo();
      expect(entity()!.next).toBeNull();
      flush();
    }));

    it('is a new step once the field lost the focus', fakeAsync(() => {
      const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();
      input.focus();
      attribute.setAttribute(AttributeAttriubuteData.Name, 'a');
      settle();
      input.blur();
      input.focus();
      attribute.setAttribute(AttributeAttriubuteData.Name, 'ab');
      settle();

      history.undo();

      expect(entity()!.next!.attributes$.value.find(a => a.editorName === 'name')!.value$.value).toBe('a');
      flush();
    }));

    it('is a step per change when nothing has the focus', fakeAsync(() => {
      const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();
      attribute.setAttribute(AttributeAttriubuteData.Name, 'a');
      settle();
      attribute.setAttribute(AttributeAttriubuteData.Name, 'ab');
      settle();

      history.undo();

      expect(entity()!.next!.attributes$.value.find(a => a.editorName === 'name')!.value$.value).toBe('a');
      flush();
    }));
  });

  describe('selection', () => {
    beforeEach(() => configure());

    it('goes to the node that came back', fakeAsync(() => {
      const first = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      const second = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      tree.selectedNode$ = first;
      settle();
      tree.removeNode(second);
      settle();

      history.undo();

      expect(tree.selectedNode.id).toBe(second.id);
      flush();
    }));

    it('goes to the node that changed', fakeAsync(() => {
      const first = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();
      first.setAttribute(AttributeAttriubuteData.Name, 'name');
      settle();
      tree.selectedNode$ = entity()!;

      history.undo();

      expect(tree.selectedNode.id).toBe(first.id);
      flush();
    }));

    it('goes to what was beside a node that is gone', fakeAsync(() => {
      const first = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();

      history.undo();

      expect(tree.selectedNode.id).toBe(first.id);
      flush();
    }));

    it('keeps the nodes open or closed as the user left them', fakeAsync(() => {
      const filter = tree.addNode(QueryNodeData.Filter.NodeName, entity());
      settle();
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();
      tree.toggleNode(filter);
      expect(filter.isExpanded).toBe(false);

      history.undo();

      const same = entity()!.next;
      expect(same!.id).toBe(filter.id);
      expect(same!.isExpanded).toBe(false);
      expect(same!.next!.visible).toBe(false);
      flush();
    }));
  });

  describe('reset', () => {
    beforeEach(() => configure());

    it('returns the query to a fetch with an empty entity, and can be undone', fakeAsync(() => {
      const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      attribute.setAttribute(AttributeAttriubuteData.Name, 'name');
      tree.addNode(QueryNodeData.Filter.NodeName, entity());
      settle();
      const built = xml();

      expect(history.reset()).toBe(true);
      expect(xml()).toBe('<fetch top="10">\n  <entity />\n</fetch>');
      expect(tree.selectedNode.tagName).toBe('entity');
      expect(tree.isNewNode(tree.selectedNode)).toBe(true);

      history.undo();
      expect(xml()).toBe(built);
      flush();
    }));

    it('is not a step when the query is the initial one', fakeAsync(() => {
      expect(history.reset()).toBe(false);
      expect(history.canUndo).toBe(false);
      flush();
    }));
  });

  describe('forms that write when they open', () => {
    beforeEach(() => configure(300));

    it('does not use up the redo steps', fakeAsync(() => {
      const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      settle();
      attribute.setAttribute(AttributeAttriubuteData.Name, 'name');
      settle();
      history.undo();
      expect(history.canRedo).toBe(true);

      // The form of the restored node fills in a default
      entity()!.next!.setAttribute(AttributeAttriubuteData.Alias, 'alias');
      settle();

      expect(history.canRedo).toBe(true);
      flush();
    }));
  });

  describe('a restored tree', () => {
    beforeEach(() => configure());

    it('reads back as the same query', fakeAsync(() => {
      const filter = tree.addNode(QueryNodeData.Filter.NodeName, entity());
      const condition: QueryNode = filter.next!;
      condition.setAttribute(ConditionAttributeData.Attribute, 'name');
      condition.comments = { before: [' a '], after: [], inside: [' b '] };
      tree.addValueNode(condition, 'x');
      settle();
      const before = snapshotOf(root(), tree.selectedNode);

      const rebuilt = TestBed.inject(QueryTreeBuilderService).build(before.root);

      expect(sameQuery(snapshotOf(rebuilt.root, null).root, before.root)).toBe(true);
      expect(snapshotOf(rebuilt.root, null).root.children[0].children[0].id).toBe(filter.id);
      flush();
    }));
  });
});

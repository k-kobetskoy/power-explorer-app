import { TestBed, fakeAsync, flush, flushMicrotasks } from '@angular/core/testing';
import { NodeTreeService } from './node-tree.service';
import { HISTORY_SETTLE_MS, QueryHistoryService } from './query-history.service';
import { QueryRenderService, renderFetchXml } from './query-render.service';
import { BuilderCommandsService } from './builder-commands.service';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { QueryNodeData } from '../models/constants/query-node-data';
import { AttributeAttriubuteData, ConditionAttributeData, LinkAttributeData } from '../models/constants/attribute-data';
import { QueryNode } from '../models/query-node';
import { childrenOf } from './selection-path';
import { QueryStore } from '../store/query-store';
import { treeRowsOf } from '../tree-panel/tree-rows';

describe('Duplicate and Move', () => {
  let tree: NodeTreeService;
  let commands: BuilderCommandsService;

  const root = () => tree.getNodeTree().value.root;
  const entity = () => root().next;
  const xml = () => renderFetchXml(root());
  const names = (parent: QueryNode) => childrenOf(parent).filter(node => node.tagName === 'attribute').map(node => node.attributes$.value[0]?.value$.value);

  function attribute(name: string, alias?: string): QueryNode {
    const node = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    node.setAttribute(AttributeAttriubuteData.Name, name);
    if (alias) node.setAttribute(AttributeAttriubuteData.Alias, alias);
    return node;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting(), { provide: HISTORY_SETTLE_MS, useValue: 0 }] });
    tree = TestBed.inject(NodeTreeService);
    TestBed.inject(QueryRenderService);
    TestBed.inject(QueryHistoryService);
    commands = TestBed.inject(BuilderCommandsService);
  });

  describe('Duplicate', () => {
    it('puts the copy right under the original, with the alias, and selects it', () => {
      const first = attribute('name', 'n');
      attribute('city');

      const copy = tree.duplicateNode(first);

      expect(names(entity()!)).toEqual(['name', 'name', 'city']);
      expect(entity()!.next).toBe(first);
      expect(first.next).toBe(copy);
      expect(copy!.id).not.toBe(first.id);
      expect(copy!.attributes$.value.find(a => a.editorName === AttributeAttriubuteData.Alias.EditorName)?.value$.value).toBe('n');
      expect(tree.selectedNode).toBe(copy);
    });

    it('copies the subtree: a link with a filter and its condition', () => {
      const link = tree.addNode(QueryNodeData.Link.NodeName, entity());
      link.setAttribute(LinkAttributeData.Entity, 'contact');
      const filter = tree.addNode(QueryNodeData.Filter.NodeName, link);
      const condition = childrenOf(filter)[0];
      condition.setAttribute(ConditionAttributeData.Attribute, 'statecode');
      condition.setAttribute(ConditionAttributeData.Value, '0');

      const copy = tree.duplicateNode(link);

      expect(childrenOf(entity()!).filter(node => node.tagName === 'link-entity').length).toBe(2);
      const copiedFilter = childrenOf(copy!)[0];
      expect(copiedFilter).not.toBe(filter);
      expect(childrenOf(copiedFilter).length).toBe(1);
      expect(copy!.level).toBe(link.level);
      expect(copiedFilter.level).toBe(filter.level);
      expect(copiedFilter.parent).toBe(copy);
    });

    it('keeps the comments and the turned-off state of the original', () => {
      const original = attribute('name');
      original.comments = { before: ['kept'], after: [], inside: [] };
      tree.setDisabled(original, true);

      const copy = tree.duplicateNode(original);

      expect(copy!.comments!.before).toEqual(['kept']);
      expect(copy!.comments).not.toBe(original.comments);
      expect(copy!.disabled).toBe(true);
    });

    it('does not copy the fetch, the entity or a value', () => {
      expect(tree.canDuplicate(root())).toBe(false);
      expect(tree.canDuplicate(entity()!)).toBe(false);
      expect(commands.duplicate(entity()!.id)).toBe(false);
    });

    it('is one step of the history', fakeAsync(() => {
      const original = attribute('name');
      flushMicrotasks();
      const before = xml();

      commands.duplicate(original.id);
      flushMicrotasks();
      expect(xml()).not.toBe(before);

      TestBed.inject(QueryHistoryService).undo();

      expect(xml()).toBe(before);
      flush();
    }));
  });

  describe('Move', () => {
    it('swaps an attribute with the one above, and the columns follow', () => {
      attribute('a');
      attribute('b');
      const third = attribute('c');

      expect(tree.moveNode(third, -1)).toBe(true);

      expect(names(entity()!)).toEqual(['a', 'c', 'b']);
      expect(xml().indexOf('name="c"')).toBeLessThan(xml().indexOf('name="b"'));
    });

    it('swaps with the one below', () => {
      const first = attribute('a');
      attribute('b');

      expect(tree.moveNode(first, 1)).toBe(true);

      expect(names(entity()!)).toEqual(['b', 'a']);
    });

    it('does nothing at the end of the list', () => {
      const first = attribute('a');
      const last = attribute('b');

      expect(tree.moveNode(first, -1)).toBe(false);
      expect(tree.moveNode(last, 1)).toBe(false);
      expect(commands.move(first.id, -1)).toBe(false);
      expect(names(entity()!)).toEqual(['a', 'b']);
    });

    it('takes the subtree of a link with it', () => {
      const first = tree.addNode(QueryNodeData.Link.NodeName, entity());
      first.setAttribute(LinkAttributeData.Entity, 'contact');
      const inner = tree.addNode(QueryNodeData.Attribute.NodeName, first);
      inner.setAttribute(AttributeAttriubuteData.Name, 'fullname');
      const second = tree.addNode(QueryNodeData.Link.NodeName, entity());
      second.setAttribute(LinkAttributeData.Entity, 'account');

      tree.moveNode(second, -1);

      const links = childrenOf(entity()!).filter(node => node.tagName === 'link-entity');
      expect(links).toEqual([second, first]);
      expect(childrenOf(first)).toEqual([inner]);
      expect(inner.level).toBe(first.level + 1);
      expect(xml().indexOf('account')).toBeLessThan(xml().indexOf('contact'));
    });

    it('does not move across types', () => {
      const link = tree.addNode(QueryNodeData.Link.NodeName, entity());
      const attr = attribute('a');

      expect(tree.moveTarget(attr, 1)).toBeNull();
      expect(tree.moveTarget(link, -1)).toBeNull();
    });

    it('keeps the selection on the moved node and is one step of the history', fakeAsync(() => {
      attribute('a');
      const second = attribute('b');
      flushMicrotasks();
      tree.selectedNode$ = second;
      const before = xml();

      commands.move(second.id, -1);
      flushMicrotasks();
      expect(tree.selectedNode).toBe(second);
      expect(xml()).not.toBe(before);

      TestBed.inject(QueryHistoryService).undo();

      expect(xml()).toBe(before);
      flush();
    }));
  });

  describe('Delete from the keyboard', () => {
    it('selects the next sibling, then the previous one, then the parent', () => {
      attribute('a');
      const middle = attribute('b');
      const last = attribute('c');
      tree.selectedNode$ = middle;

      commands.remove(middle.id, 'next');
      expect(tree.selectedNode).toBe(last);

      commands.remove(last.id, 'next');
      expect(names(entity()!)).toEqual(['a']);
      expect(tree.selectedNode.attributes$.value[0].value$.value).toBe('a');

      commands.remove(tree.selectedNode.id, 'next');
      expect(tree.selectedNode).toBe(entity());
    });
  });

  describe('Tree keys', () => {
    it('move the selection through what is shown', () => {
      const a = attribute('a');
      const b = attribute('b');
      tree.selectedNode$ = entity()!;

      commands.navigate('next');
      expect(tree.selectedNode).toBe(a);
      commands.navigate('last');
      expect(tree.selectedNode).toBe(b);
      commands.navigate('next');
      expect(tree.selectedNode).toBe(b);
      commands.navigate('previous');
      expect(tree.selectedNode).toBe(a);
      commands.navigate('first');
      expect(tree.selectedNode).toBe(root());
    });

    it('collapse and expand with the left and right arrows, then step to the parent or the first child', () => {
      const a = attribute('a');
      tree.selectedNode$ = entity()!;

      commands.navigate('left');
      expect(entity()!.isExpanded).toBe(false);
      expect(a.visible).toBe(false);

      commands.navigate('right');
      expect(entity()!.isExpanded).toBe(true);
      expect(tree.selectedNode).toBe(entity());

      commands.navigate('right');
      expect(tree.selectedNode).toBe(a);

      commands.navigate('left');
      expect(tree.selectedNode).toBe(entity());
    });
  });

  describe('Expand all and Collapse all', () => {
    function build() {
      const link = tree.addNode(QueryNodeData.Link.NodeName, entity());
      const filter = tree.addNode(QueryNodeData.Filter.NodeName, link);
      const condition = childrenOf(filter)[0];
      return { link, filter, condition };
    }

    it('closes everything but the fetch and the entity, and selects the nearest node that is still shown', () => {
      const { link, filter, condition } = build();
      tree.selectedNode$ = condition;

      tree.collapseAll();

      expect(root().isExpanded).toBe(true);
      expect(entity()!.isExpanded).toBe(true);
      expect(link.isExpanded).toBe(false);
      expect(filter.visible).toBe(false);
      expect(condition.visible).toBe(false);
      expect(link.visible).toBe(true);
      expect(tree.selectedNode).toBe(link);
    });

    it('opens everything again', () => {
      const { filter, condition } = build();
      tree.collapseAll();

      tree.expandAll();

      expect(filter.visible).toBe(true);
      expect(condition.visible).toBe(true);
      expect(treeRowsOf(TestBed.inject(QueryStore).state).filter(row => row.visible).length).toBe(5);
    });

    it('is not a step of the history', fakeAsync(() => {
      build();
      flushMicrotasks();
      const history = TestBed.inject(QueryHistoryService);
      history.undo();
      flushMicrotasks();
      expect(history.canUndo).toBe(false);

      commands.collapseAll();
      commands.expandAll();
      flushMicrotasks();

      expect(history.canUndo).toBe(false);
      flush();
    }));
  });
});

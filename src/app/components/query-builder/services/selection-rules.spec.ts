import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { XmlParseService } from './xml-parsing-services/xml-parse.service';
import { QueryNodeData } from '../models/constants/query-node-data';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { nodeByPath, selectionPathIn } from './selection-path';
import { TestNode, TestQuery, testQuery } from './query-testing';

describe('Where the selection goes (PER-151)', () => {
  let nodeTree: TestQuery;
  let selected: TestNode;
  let view: EditorView;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = testQuery();
    nodeTree.selectedNode$.subscribe(node => selected = node);
  });

  afterEach(() => view?.destroy());

  const root = () => nodeTree.root;
  const entity = () => root().next;
  const attributeValue = (node: TestNode, name: string) => node.value(name);
  const select = (node: TestNode) => nodeTree.selectedNode = node;

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(TestBed.inject(XmlParseService).parseXmlManually(view).success).toBe(true);
    tick(50);
  }

  describe('after a node is removed', () => {
    /** entity: attribute a1, attribute a2, link-entity (attribute inner), filter (condition c1, condition c2) */
    function build() {
      const a1 = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
      const a2 = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity());
      const inner = nodeTree.addNode(QueryNodeData.Attribute.NodeName, link);
      const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity());
      const c1 = filter.next;
      const c2 = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
      return { a1, a2, link, inner, filter, c1, c2 };
    }

    it('selects the previous sibling, not the last child of the neighbour above', fakeAsync(() => {
      const { link, filter } = build();
      select(filter);

      nodeTree.removeNode(filter);

      expect(selected).toBe(link);
      flush();
    }));

    it('selects a collapsed link-entity, not a node hidden in it, when the node below it is removed', fakeAsync(() => {
      const { link, inner, filter } = build();
      nodeTree.toggleNode(link);
      select(filter);

      nodeTree.removeNode(filter);

      expect(selected).toBe(link);
      expect(inner.visible).toBe(false);
      flush();
    }));

    it('selects the parent when the removed node is the first child', fakeAsync(() => {
      const { a1 } = build();
      select(a1);

      nodeTree.removeNode(a1);

      expect(selected).toBe(entity());
      flush();
    }));

    it('selects the previous sibling of the removed ancestor of the selected node', fakeAsync(() => {
      const { link, filter, c2 } = build();
      select(c2);

      nodeTree.removeNode(filter);

      expect(selected).toBe(link);
      flush();
    }));

    it('selects the previous sibling of the removed selected node among nodes of its own tag', fakeAsync(() => {
      const { c1, c2 } = build();
      select(c2);

      nodeTree.removeNode(c2);

      expect(selected).toBe(c1);
      flush();
    }));

    it('leaves the selection alone when another node is removed', fakeAsync(() => {
      const { a1, a2, filter } = build();
      select(a2);

      nodeTree.removeNode(a1);
      expect(selected).toBe(a2);

      nodeTree.removeNode(filter);
      expect(selected).toBe(a2);
      flush();
    }));

    it('ends on a live node when a batch removes the ancestor of the selected node and a node above it', fakeAsync(() => {
      const { a2, link, filter, c2 } = build();
      select(c2);

      nodeTree.removeNodes([filter, link]);

      expect(selected).toBe(a2);
      expect(nodeTree.nodes()).toContain(selected);
      flush();
    }));

    it('ends on a live node when a batch removes the previous sibling and the selected node in either order', fakeAsync(() => {
      for (const reversed of [false, true]) {
        const first = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
        const second = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
        select(second);

        nodeTree.removeNodes(reversed ? [second, first] : [first, second]);

        expect(nodeTree.nodes()).toContain(selected);
        expect(selected).toBe(entity());
      }
      flush();
    }));
  });

  describe('after Parse', () => {
    const query = [
      '<fetch>',
      '  <entity name="account">',
      '    <attribute name="name" />',
      '    <attribute name="accountnumber" />',
      '    <link-entity name="contact" from="parentcustomerid" to="accountid">',
      '      <attribute name="fullname" />',
      '    </link-entity>',
      '    <filter>',
      '      <condition attribute="statecode" operator="eq" value="0" />',
      '      <condition attribute="name" operator="not-null" />',
      '    </filter>',
      '  </entity>',
      '</fetch>',
    ].join('\n');

    function nodesOf(tagName: string): TestNode[] {
      return nodeTree.nodes().filter(node => node.tagName === tagName);
    }

    it('selects the node at the same path in the new tree', fakeAsync(() => {
      parse(query);
      select(nodesOf('attribute')[1]);
      const before = selected;

      parse(query);

      expect(selected).not.toBe(before);
      expect(selected).toBe(nodesOf('attribute')[1]);
      expect(attributeValue(selected, 'name')).toBe('accountnumber');
      flush();
    }));

    it('keeps the second of two identical tags', fakeAsync(() => {
      parse(query);
      select(nodesOf('condition')[1]);

      parse(query);

      expect(selected).toBe(nodesOf('condition')[1]);
      expect(attributeValue(selected, 'operator')).toBe('not-null');
      flush();
    }));

    it('selects the root again when the root was selected', fakeAsync(() => {
      parse(query);
      select(root());

      parse(query);

      expect(selected).toBe(root());
      flush();
    }));

    it('selects the nearest ancestor when the path breaks off', fakeAsync(() => {
      parse(query);
      select(nodesOf('condition')[1]);

      parse(query.replace('<condition attribute="name" operator="not-null" />', ''));

      expect(selected).toBe(nodesOf('filter')[0]);
      flush();
    }));

    it('selects the entity when the whole link-entity is gone', fakeAsync(() => {
      parse(query);
      select(nodesOf('attribute')[2]);
      expect(selected.parent!.tagName).toBe('link-entity');

      parse(query.replace(/<link-entity[\s\S]*<\/link-entity>/, ''));

      expect(selected).toBe(entity());
      flush();
    }));
  });

  describe('when a node is collapsed', () => {
    function build() {
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity());
      const inner = nodeTree.addNode(QueryNodeData.Attribute.NodeName, link);
      const other = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
      return { link, inner, other };
    }

    it('selects the collapsed node when the selected node is inside it', fakeAsync(() => {
      const { link, inner } = build();
      select(inner);

      nodeTree.toggleNode(link);

      expect(inner.visible).toBe(false);
      expect(selected).toBe(link);
      flush();
    }));

    it('selects the collapsed node when the selected node is deeper than its children', fakeAsync(() => {
      const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity());
      select(filter.next!);

      nodeTree.toggleNode(entity()!);

      expect(selected).toBe(entity());
      flush();
    }));

    it('keeps the selection when another branch is collapsed', fakeAsync(() => {
      const { link, other } = build();
      select(other);

      nodeTree.toggleNode(link);

      expect(selected).toBe(other);
      flush();
    }));

    it('keeps the selection when the selected node itself is collapsed', fakeAsync(() => {
      const { link } = build();
      select(link);

      nodeTree.toggleNode(link);

      expect(selected).toBe(link);
      flush();
    }));

    it('keeps the selection when a branch is expanded again', fakeAsync(() => {
      const { link, inner } = build();
      select(inner);
      nodeTree.toggleNode(link);

      nodeTree.toggleNode(link);

      expect(selected).toBe(link);
      flush();
    }));
  });

  describe('the path of a node', () => {
    const tree = () => nodeTree.state.tree;
    const pathOf = (node: TestNode) => selectionPathIn(tree(), node.id);

    it('is empty for the root and counts the siblings that share the tag', fakeAsync(() => {
      const a1 = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
      const a2 = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
      const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity());
      const c2 = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);

      expect(pathOf(root())).toEqual([]);
      expect(pathOf(a1)).toEqual([{ tagName: 'entity', index: 0 }, { tagName: 'attribute', index: 0 }]);
      expect(pathOf(a2)).toEqual([{ tagName: 'entity', index: 0 }, { tagName: 'attribute', index: 1 }]);
      expect(pathOf(c2)).toEqual([
        { tagName: 'entity', index: 0 }, { tagName: 'filter', index: 0 }, { tagName: 'condition', index: 1 }
      ]);
      flush();
    }));

    it('finds the node, and the last node found when the path breaks off', fakeAsync(() => {
      const a2 = (nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity()), nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity()));

      expect(nodeByPath(tree(), pathOf(a2))).toBe(a2.model);
      expect(nodeByPath(tree(), [])).toBe(tree());
      expect(nodeByPath(tree(), [{ tagName: 'entity', index: 0 }, { tagName: 'attribute', index: 5 }])).toBe(entity()!.model);
      expect(nodeByPath(tree(), [{ tagName: 'entity', index: 0 }, { tagName: 'filter', index: 0 }, { tagName: 'condition', index: 0 }])).toBe(entity()!.model);
      expect(nodeByPath(tree(), [{ tagName: 'entity', index: 1 }])).toBe(tree());
      flush();
    }));
  });
});

import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { NodeTreeService } from '../services/node-tree.service';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { modelOf, queryText } from '../services/query-model-testing';
import { render } from './render';

describe('render', () => {
  let nodeTreeService: NodeTreeService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTreeService = TestBed.inject(NodeTreeService);
  });

  it('renders the default tree as fetch with a self-closing entity', fakeAsync(() => {
    expect(queryText()).toBe([
      '<fetch top="10">',
      '  <entity />',
      '</fetch>',
    ].join('\n'));
    flush();
  }));

  it('keeps top, count and page equal to 0', fakeAsync(() => {
    const root = nodeTreeService.getNodeTree().value.root;
    root.setAttribute(AttributeData.Root.Top, '0');
    root.setAttribute(AttributeData.Root.RecordsPerPage, '0');
    root.setAttribute(AttributeData.Root.Page, '0');

    const xml = queryText();
    expect(xml).toContain('top="0"');
    expect(xml).toContain('count="0"');
    expect(xml).toContain('page="0"');
    flush();
  }));

  it('renders attributes, nesting and self-closing tags, children sorted by node order', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'account');

    const attribute = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
    attribute.setAttribute(AttributeData.Attribute.Name, 'name');

    const order = nodeTreeService.addNode(QueryNodeData.Order.NodeName, entity);
    order.setAttribute(AttributeData.Order.Attribute, 'createdon');
    order.setAttribute(AttributeData.Order.Desc, 'true');

    expect(queryText()).toBe([
      '<fetch top="10">',
      '  <entity name="account">',
      // Order (node order 2) is placed before Attribute (node order 3) by NodeTreeService.
      '    <order attribute="createdon" descending="true" />',
      '    <attribute name="name" />',
      '  </entity>',
      '</fetch>',
    ].join('\n'));
    flush();
  }));

  it('omits attributes whose value is empty', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'contact');
    entity!.setAttribute(AttributeData.Entity.Alias, '');

    expect(queryText()).toContain('  <entity name="contact" />');
    flush();
  }));

  it('writes the value an attribute has now', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'account');
    expect(queryText()).toContain('<entity name="account" />');

    entity!.setAttribute(AttributeData.Entity.Name, 'contact');
    expect(queryText()).toContain('<entity name="contact" />');
    flush();
  }));

  it('shows text typed into an empty value node without a structural change', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'account');
    const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = filter.next;
    condition!.setAttribute(AttributeData.Condition.Attribute, 'industrycode');
    condition!.setAttribute(AttributeData.Condition.Operator, 'in');
    const valueNode = nodeTreeService.addValueNode(condition!);
    expect(queryText()).toContain('        <value />');

    valueNode.setAttribute(AttributeData.Value.InnerText, '42');
    expect(queryText()).toContain('        <value>42</value>');

    valueNode.setAttribute(AttributeData.Value.InnerText, '43');
    expect(queryText()).toContain('        <value>43</value>');
    flush();
  }));

  it('escapes &, <, > and " in attribute values and &, <, > in value text', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'account');
    const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = filter.next;
    condition!.setAttribute(AttributeData.Condition.Attribute, 'name');
    condition!.setAttribute(AttributeData.Condition.Operator, 'eq');
    condition!.setAttribute(AttributeData.Condition.Value, 'Smith & "Sons" <1>');
    nodeTreeService.addValueNode(condition!, 'a & "b" <c>');

    const xml = queryText();
    expect(xml).toContain('value="Smith &amp; &quot;Sons&quot; &lt;1&gt;"');
    expect(xml).toContain('<value>a &amp; "b" &lt;c&gt;</value>');
    flush();
  }));

  describe('comments (PER-123)', () => {
    function addAttribute(entity: QueryNode, name: string): QueryNode {
      const node = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
      node.setAttribute(AttributeData.Attribute.Name, name);
      return node;
    }

    function entityNode(): QueryNode {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      entity!.setAttribute(AttributeData.Entity.Name, 'account');
      return entity!;
    }

    it('writes comments before an element on lines of their own, and after it on its last line', fakeAsync(() => {
      const entity = entityNode();
      const attribute = addAttribute(entity, 'name');
      entity.comments = { before: [' before entity '], after: [' after entity '], inside: [] };
      attribute.comments = { before: [' one ', ' two '], after: [' x ', ' y '], inside: [] };

      expect(queryText()).toBe([
        '<fetch top="10">',
        '  <!-- before entity -->',
        '  <entity name="account">',
        '    <!-- one -->',
        '    <!-- two -->',
        '    <attribute name="name" /> <!-- x --> <!-- y -->',
        '  </entity> <!-- after entity -->',
        '</fetch>'
      ].join('\n'));
      flush();
    }));

    it('writes the comments around the root on lines of their own', fakeAsync(() => {
      const root = nodeTreeService.getNodeTree().value.root;
      root.comments = { before: [' top '], after: [' one ', ' two '], inside: [] };

      expect(queryText()).toBe([
        '<!-- top -->',
        '<fetch top="10">',
        '  <entity />',
        '</fetch>',
        '<!-- one -->',
        '<!-- two -->'
      ].join('\n'));
      flush();
    }));

    it('opens and closes an element that has comments inside and no children', fakeAsync(() => {
      const entity = entityNode();
      const attribute = addAttribute(entity, 'name');
      attribute.comments = { before: [], after: [], inside: [' a ', ' b '] };

      expect(queryText()).toBe([
        '<fetch top="10">',
        '  <entity name="account">',
        '    <attribute name="name">',
        '      <!-- a -->',
        '      <!-- b -->',
        '    </attribute>',
        '  </entity>',
        '</fetch>'
      ].join('\n'));
      flush();
    }));

    it('puts the comments inside an element after its last child', fakeAsync(() => {
      const entity = entityNode();
      addAttribute(entity, 'name');
      entity.comments = { before: [], after: [], inside: [' last '] };

      expect(queryText()).toContain('    <attribute name="name" />\n    <!-- last -->\n  </entity>');
      flush();
    }));

    it('is self-closing again when the comments inside are gone', fakeAsync(() => {
      const entity = entityNode();
      entity.comments = { before: [], after: [], inside: [' x '] };
      expect(queryText()).toContain('  <entity name="account">\n    <!-- x -->\n  </entity>');

      entity.comments = undefined;
      expect(queryText()).toContain('  <entity name="account" />');
      flush();
    }));

    it('writes the comments inside a value on its line, with its text', fakeAsync(() => {
      const entity = entityNode();
      const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
      const condition = filter.next;
      condition!.setAttribute(AttributeData.Condition.Attribute, 'a');
      condition!.setAttribute(AttributeData.Condition.Operator, 'in');
      const withText = nodeTreeService.addValueNode(condition!, '1');
      const empty = nodeTreeService.addValueNode(condition!);
      withText.comments = { before: [], after: [' after '], inside: [' in '] };
      empty.comments = { before: [], after: [], inside: [' only '] };

      const xml = queryText();
      expect(xml).toContain('        <value>1<!-- in --></value> <!-- after -->');
      expect(xml).toContain('        <value><!-- only --></value>');
      flush();
    }));

    it('does not indent the lines of a comment again', fakeAsync(() => {
      const entity = entityNode();
      entity.comments = { before: [' one\n  two\n\t three '], after: [], inside: [] };

      expect(queryText()).toContain('  <!-- one\n  two\n\t three -->\n  <entity name="account" />');
      flush();
    }));
  });

  describe('where the nodes sit in the text (PER-178)', () => {
    function entityNode(): QueryNode {
      const entity = nodeTreeService.getNodeTree().value.root.next;
      entity!.setAttribute(AttributeData.Entity.Name, 'account');
      return entity!;
    }

    function addAttribute(entity: QueryNode, name: string): QueryNode {
      const node = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
      node.setAttribute(AttributeData.Attribute.Name, name);
      return node;
    }

    /** The text of the block of the node, and of each of its tag lines. */
    function placed(node: QueryNode): { block: string; tags: string[] } {
      const rendered = render(modelOf());
      // The positions are those of the text in the editor, which has plain line breaks
      const text = rendered.text.replace(/\r\n?/g, '\n');
      const span = rendered.spans.get(node.id)!;
      return { block: text.slice(span.block.from, span.block.to), tags: span.tags.map(tag => text.slice(tag.from, tag.to)) };
    }

    it('gives a node on one line that line, from the indent to the end', fakeAsync(() => {
      const attribute = addAttribute(entityNode(), 'name');
      queryText();

      expect(placed(attribute)).toEqual({ block: '    <attribute name="name" />', tags: ['    <attribute name="name" />'] });
      flush();
    }));

    it('gives a node with children its two tag lines, and the lines between them as its block', fakeAsync(() => {
      const entity = entityNode();
      addAttribute(entity, 'name');
      queryText();

      expect(placed(entity)).toEqual({
        block: '  <entity name="account">\n    <attribute name="name" />\n  </entity>',
        tags: ['  <entity name="account">', '  </entity>']
      });
      flush();
    }));

    it('gives fetch and entity their own tag lines, and the block of fetch is the whole text', fakeAsync(() => {
      const root = nodeTreeService.getNodeTree().value.root;
      const entity = entityNode();
      addAttribute(entity, 'name');
      const text = queryText();

      expect(placed(root).tags).toEqual(['<fetch top="10">', '</fetch>']);
      expect(placed(root).block).toBe(text);
      expect(placed(entity).tags).toEqual(['  <entity name="account">', '  </entity>']);
      flush();
    }));

    it('leaves the comments before a node and after the root out of its block, and keeps the comments inside it', fakeAsync(() => {
      const root = nodeTreeService.getNodeTree().value.root;
      const entity = entityNode();
      root.comments = { before: [' top '], after: [' end '], inside: [] };
      entity.comments = { before: [' before '], after: [' after '], inside: [' last '] };
      addAttribute(entity, 'name');
      queryText();

      expect(placed(root).block).toBe([
        '<fetch top="10">',
        '  <!-- before -->',
        '  <entity name="account">',
        '    <attribute name="name" />',
        '    <!-- last -->',
        '  </entity> <!-- after -->',
        '</fetch>'
      ].join('\n'));
      expect(placed(entity).block).toBe('  <entity name="account">\n    <attribute name="name" />\n    <!-- last -->\n  </entity> <!-- after -->');
      expect(placed(entity).tags).toEqual(['  <entity name="account">', '  </entity> <!-- after -->']);
      flush();
    }));

    it('counts the lines of a comment in the positions that follow', fakeAsync(() => {
      const entity = entityNode();
      const attribute = addAttribute(entity, 'name');
      entity.comments = { before: [' one\n  two\r\n three '], after: [], inside: [] };
      queryText();

      expect(placed(attribute).block).toBe('    <attribute name="name" />');
      expect(placed(entity).tags[0]).toBe('  <entity name="account">');
      flush();
    }));

    it('keeps a value with a line break on one line, and a value with comments inside it', fakeAsync(() => {
      const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entityNode());
      const condition = filter.next;
      condition!.setAttribute(AttributeData.Condition.Attribute, 'a');
      condition!.setAttribute(AttributeData.Condition.Operator, 'in');
      const multiline = nodeTreeService.addValueNode(condition!, 'one\ntwo');
      const commented = nodeTreeService.addValueNode(condition!, '1');
      commented.comments = { before: [], after: [' after '], inside: [' in '] };
      queryText();

      expect(placed(multiline).block).toBe('        <value>one&#10;two</value>');
      expect(placed(commented).block).toBe('        <value>1<!-- in --></value> <!-- after -->');
      flush();
    }));

    it('places every node of the tree, each on a line that starts with its tag', fakeAsync(() => {
      const entity = entityNode();
      addAttribute(entity, 'name');
      nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
      const { spans } = render(modelOf());

      const nodes = [...nodeTreeService.getNodeTree().value];
      expect(spans.size).toBe(nodes.length);
      nodes.forEach(node => expect(placed(node).tags[0].trimStart()).toMatch(new RegExp(`^<${node.tagName}[ >/]`)));
      flush();
    }));
  });

  it('writes the tree as it is at the moment of the call', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'account');

    expect(queryText()).toBe('<fetch top="10">\n  <entity name="account" />\n</fetch>');
    flush();
  }));
});

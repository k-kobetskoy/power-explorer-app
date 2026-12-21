import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { QueryRenderService } from './query-render.service';
import { NodeTreeService } from './node-tree.service';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { provideQueryBuilderTesting } from './query-builder-test-providers';

describe('QueryRenderService', () => {
  let renderService: QueryRenderService;
  let nodeTreeService: NodeTreeService;

  // renderXmlRequest() debounces its output by 30 ms.
  function render(): string {
    renderService.renderXmlRequest();
    tick(50);
    return nodeTreeService.xmlRequest$.value;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    renderService = TestBed.inject(QueryRenderService);
    nodeTreeService = TestBed.inject(NodeTreeService);
  });

  it('renders the default tree as fetch with a self-closing entity', fakeAsync(() => {
    expect(render()).toBe([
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

    const xml = render();
    expect(xml).toContain('top="0"');
    expect(xml).toContain('count="0"');
    expect(xml).toContain('page="0"');
    flush();
  }));

  it('renders attributes, nesting and self-closing tags, children sorted by node order', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity.setAttribute(AttributeData.Entity.Name, 'account');

    const attribute = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
    attribute.setAttribute(AttributeData.Attribute.Name, 'name');

    const order = nodeTreeService.addNode(QueryNodeData.Order.NodeName, entity);
    order.setAttribute(AttributeData.Order.Attribute, 'createdon');
    order.setAttribute(AttributeData.Order.Desc, 'true');

    expect(render()).toBe([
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
    entity.setAttribute(AttributeData.Entity.Name, 'contact');
    entity.setAttribute(AttributeData.Entity.Alias, '');

    expect(render()).toContain('  <entity name="contact" />');
    flush();
  }));

  it('re-renders when an attribute value changes', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    expect(render()).toContain('<entity name="account" />');

    entity.setAttribute(AttributeData.Entity.Name, 'contact');
    tick(50);
    expect(nodeTreeService.xmlRequest$.value).toContain('<entity name="contact" />');
    flush();
  }));

  it('shows text typed into an empty value node without a structural change', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = filter.next;
    condition.setAttribute(AttributeData.Condition.Attribute, 'industrycode');
    condition.setAttribute(AttributeData.Condition.Operator, 'in');
    const valueNode = nodeTreeService.addValueNode(condition);
    expect(render()).toContain('        <value />');

    valueNode.setAttribute(AttributeData.Value.InnerText, '42');
    tick(50);
    expect(nodeTreeService.xmlRequest$.value).toContain('        <value>42</value>');

    valueNode.setAttribute(AttributeData.Value.InnerText, '43');
    tick(50);
    expect(nodeTreeService.xmlRequest$.value).toContain('        <value>43</value>');
    flush();
  }));

  it('renders a burst of changes once, and only when the XML changes', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    render();
    let emissions = 0;
    const sub = nodeTreeService.xmlRequest$.subscribe(() => emissions++);
    emissions = 0;

    entity.setAttribute(AttributeData.Entity.Name, 'a');
    entity.setAttribute(AttributeData.Entity.Name, 'ab');
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    tick(50);
    expect(emissions).toBe(1);

    // A change that does not alter the XML (an empty attribute is omitted) does not re-emit
    entity.setAttribute(AttributeData.Entity.Alias, '');
    tick(50);
    expect(emissions).toBe(1);
    sub.unsubscribe();
    flush();
  }));

  it('escapes &, <, > and " in attribute values and &, <, > in value text', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = filter.next;
    condition.setAttribute(AttributeData.Condition.Attribute, 'name');
    condition.setAttribute(AttributeData.Condition.Operator, 'eq');
    condition.setAttribute(AttributeData.Condition.Value, 'Smith & "Sons" <1>');
    nodeTreeService.addValueNode(condition, 'a & "b" <c>');

    const xml = render();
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
      entity.setAttribute(AttributeData.Entity.Name, 'account');
      return entity;
    }

    it('writes comments before an element on lines of their own, and after it on its last line', fakeAsync(() => {
      const entity = entityNode();
      const attribute = addAttribute(entity, 'name');
      entity.comments = { before: [' before entity '], after: [' after entity '], inside: [] };
      attribute.comments = { before: [' one ', ' two '], after: [' x ', ' y '], inside: [] };

      expect(render()).toBe([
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

      expect(render()).toBe([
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

      expect(render()).toBe([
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

      expect(render()).toContain('    <attribute name="name" />\n    <!-- last -->\n  </entity>');
      flush();
    }));

    it('is self-closing again when the comments inside are gone', fakeAsync(() => {
      const entity = entityNode();
      entity.comments = { before: [], after: [], inside: [' x '] };
      expect(render()).toContain('  <entity name="account">\n    <!-- x -->\n  </entity>');

      entity.comments = undefined;
      expect(render()).toContain('  <entity name="account" />');
      flush();
    }));

    it('writes the comments inside a value on its line, with its text', fakeAsync(() => {
      const entity = entityNode();
      const filter = nodeTreeService.addNode(QueryNodeData.Filter.NodeName, entity);
      const condition = filter.next;
      condition.setAttribute(AttributeData.Condition.Attribute, 'a');
      condition.setAttribute(AttributeData.Condition.Operator, 'in');
      const withText = nodeTreeService.addValueNode(condition, '1');
      const empty = nodeTreeService.addValueNode(condition);
      withText.comments = { before: [], after: [' after '], inside: [' in '] };
      empty.comments = { before: [], after: [], inside: [' only '] };

      const xml = render();
      expect(xml).toContain('        <value>1<!-- in --></value> <!-- after -->');
      expect(xml).toContain('        <value><!-- only --></value>');
      flush();
    }));

    it('does not indent the lines of a comment again', fakeAsync(() => {
      const entity = entityNode();
      entity.comments = { before: [' one\n  two\n\t three '], after: [], inside: [] };

      expect(render()).toContain('  <!-- one\n  two\n\t three -->\n  <entity name="account" />');
      flush();
    }));
  });

  it('renders synchronously from renderXmlRequest()', fakeAsync(() => {
    const entity = nodeTreeService.getNodeTree().value.root.next;
    entity.setAttribute(AttributeData.Entity.Name, 'account');

    expect(renderService.renderXmlRequest()).toBe('<fetch top="10">\n  <entity name="account" />\n</fetch>');
    expect(nodeTreeService.xmlRequest$.value).toBe('<fetch top="10">\n  <entity name="account" />\n</fetch>');
    tick(50);
    flush();
  }));
});

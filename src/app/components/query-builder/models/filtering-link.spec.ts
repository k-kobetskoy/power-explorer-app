import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { QueryNode } from './query-node';
import { LinkAttributeData } from './constants/attribute-data';
import { canAddAnotherOf } from '../core/add-another';
import { isFilteringLink, pairTypeOf } from '../core/link-place';
import { indexOf } from '../core/tree-index';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { currentChecks, errorDetailsOfNode, errorsOfNode } from '../services/query-checks-testing';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { QueryStore } from '../store/query-store';
import { treeRowsOf } from '../tree-panel/tree-rows';

describe('a link that only filters the parent rows (PER-70)', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;

  const link = (type: string, body = '', name = 'contact') =>
    `<link-entity name="${name}" from="parentcustomerid" to="accountid"${type ? ` link-type="${type}"` : ''}>${body}</link-entity>`;
  const filter = (body: string) => `<filter type="and">${body}</filter>`;
  const query = (body: string) => `<fetch><entity name="account"><attribute name="name" />${body}</entity></fetch>`;
  const attributeInLink = (type: string) => query(link(type, '<attribute name="fullname" />'));

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => view?.destroy());

  const root = () => nodeTree.getNodeTree().value.root;

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    tick(50);
  }

  const nodes = (tag: string) => {
    const result: QueryNode[] = [];
    for (let node = root().next; node; node = node.next) {
      if (node.tagName === tag) result.push(node);
    }
    return result;
  };
  const links = () => nodes('link-entity');
  const index = () => indexOf(TestBed.inject(QueryStore).state.tree);
  const isFiltering = (node: QueryNode) => isFilteringLink(index(), node.id);
  const pairType = (node: QueryNode) => pairTypeOf(index(), node.id);
  /** The error of the type at the place of the link, as the checks report it. */
  const linkTypeError = (node: QueryNode) => errorDetailsOfNode(node)
    .find(error => error.field === 'link-type' && error.message !== 'Invalid link type.')?.message ?? null;
  const columnInFilteringLinkError = (node: QueryNode) => errorsOfNode(node)
    .find(message => message.includes('is not allowed here')) ?? null;
  const canAddSiblingNode = (node: QueryNode) => canAddAnotherOf(indexOf(TestBed.inject(QueryStore).state.tree))(node.id);
  const typeMessage = (type: string) => `Link type '${type}' does not work under another link-entity. Pick another type, or add the link under a Filter.`;
  const insideFilterMessage = (type: string) => `Link type '${type}' does not work inside a filter. Use any, not any, all or not all.`;
  const NEEDS_TYPE = 'A link inside a filter needs a type: any, not any, all or not all.';

  describe('the rule', () => {
    it('is true for a link in a filter, whatever its type', fakeAsync(() => {
      parse(query(filter(link('any') + link('') + link('inner'))));
      expect(links().map(isFiltering)).toEqual([true, true, true]);
      flush();
    }));

    for (const type of ['any', 'not any', 'all', 'not all']) {
      it(`is true for a link of type "${type}" directly under the entity`, fakeAsync(() => {
        parse(query(link(type)));
        expect(isFiltering(links()[0])).toBe(true);
        flush();
      }));
    }

    for (const type of ['', 'inner', 'outer', 'exists', 'in', 'matchfirstrowusingcrossapply']) {
      it(`is false for a link of type "${type}" directly under the entity`, fakeAsync(() => {
        parse(query(link(type)));
        expect(isFiltering(links()[0])).toBe(false);
        flush();
      }));
    }

    it('is true for links nested in a filtering link, at any depth', fakeAsync(() => {
      parse(query(link('any', link('', link('') + filter(link('outer'))))));
      expect(links().map(isFiltering)).toEqual([true, true, true, true]);
      flush();
    }));

    it('is false for a link nested in an ordinary link, and for a filter type under that ordinary link', fakeAsync(() => {
      parse(query(link('outer', link('any'))));
      expect(links().map(isFiltering)).toEqual([false, false]);
      flush();
    }));

    it('is false for a link that is not a link-entity', fakeAsync(() => {
      parse(query(filter('<condition attribute="name" operator="eq" value="x" />')));
      expect(isFiltering(nodes('filter')[0])).toBe(false);
      expect(isFiltering(root())).toBe(false);
      flush();
    }));

    it('finds the intersect type of an N:N pair from the link under it', fakeAsync(() => {
      parse(query(`<link-entity name="accountleads" from="accountid" to="accountid" intersect="true" link-type="not any">${link('', '', 'lead')}</link-entity>`));
      expect(pairType(links()[1])).toEqual({ type: 'not any', entity: 'accountleads' });
      expect(pairType(links()[0])).toBeNull();
      flush();
    }));

    it('has no pair type when the link above is not an intersect link or has another type', fakeAsync(() => {
      parse(query(link('any', link('')) + `<link-entity name="accountleads" from="a" to="b" intersect="true" link-type="outer">${link('')}</link-entity>`));
      expect(pairType(links()[1])).toBeNull();
      expect(pairType(links()[3])).toBeNull();
      flush();
    }));
  });

  describe('the errors of a link type', () => {
    it('asks for a type when a link in a filter has none', fakeAsync(() => {
      parse(query(filter(link(''))));
      expect(linkTypeError(links()[0])).toBe(NEEDS_TYPE);
      flush();
    }));

    for (const type of ['inner', 'outer', 'exists', 'in', 'matchfirstrowusingcrossapply']) {
      it(`rejects "${type}" in a filter`, fakeAsync(() => {
        parse(query(filter(link(type))));
        expect(linkTypeError(links()[0])).toBe(insideFilterMessage(type));
        flush();
      }));
    }

    for (const type of ['any', 'not any', 'all', 'not all']) {
      it(`accepts "${type}" in a filter and under the entity, and rejects it under another link-entity`, fakeAsync(() => {
        parse(query(filter(link(type)) + link(type) + link('outer', link(type))));
        expect(links().map(linkTypeError)).toEqual([null, null, typeMessage(type), null]);
        flush();
      }));
    }

    it('has nothing to say about a type that is not a link type: that is "Invalid link type."', fakeAsync(() => {
      parse(query(filter(link('sideways')) + link('outer', link('sideways'))));
      expect(links().map(linkTypeError)).toEqual([null, null, null]);
      flush();
    }));

    it('is valid for a link under the entity or another link with no type or a join type', fakeAsync(() => {
      parse(query(link('') + link('inner', link('') + link('outer'))));
      expect(links().map(linkTypeError)).toEqual([null, null, null, null]);
      flush();
    }));
  });

  describe('the columns of a filtering link', () => {
    it('says the Attribute is not allowed and names the table of the link', fakeAsync(() => {
      parse(attributeInLink('any'));
      expect(columnInFilteringLinkError(nodes('attribute')[1]))
        .toBe(`Attribute is not allowed here: the link to 'contact' only filters the parent rows.`);
      expect(columnInFilteringLinkError(nodes('attribute')[0])).toBeNull();
      flush();
    }));

    it('says it for All Attributes and Order with their own names', fakeAsync(() => {
      parse(query(filter(link('all', '<all-attributes /><order attribute="fullname" />'))));
      expect(columnInFilteringLinkError(nodes('all-attributes')[0]))
        .toBe(`All Attributes is not allowed here: the link to 'contact' only filters the parent rows.`);
      expect(columnInFilteringLinkError(nodes('order')[0]))
        .toBe(`Order is not allowed here: the link to 'contact' only filters the parent rows.`);
      flush();
    }));

    it('does not name the table when the link has none', fakeAsync(() => {
      parse(query(`<filter><link-entity from="a" to="b" link-type="any"><attribute name="x" /></link-entity></filter>`));
      expect(columnInFilteringLinkError(nodes('attribute')[1])).toBe('Attribute is not allowed here: this link only filters the parent rows.');
      flush();
    }));

    it('does not mind a column in a link that returns columns', fakeAsync(() => {
      parse(query(link('outer', '<attribute name="fullname" />') + link('', '<all-attributes />')));
      expect(nodes('attribute').map(columnInFilteringLinkError)).toEqual([null, null]);
      expect(nodes('all-attributes').map(columnInFilteringLinkError)).toEqual([null]);
      flush();
    }));

    it('does not mind a column under a filter type that Dataverse rejects anyway under another link-entity', fakeAsync(() => {
      parse(query(link('outer', link('any', '<attribute name="fullname" />'))));
      expect(columnInFilteringLinkError(nodes('attribute')[1])).toBeNull();
      flush();
    }));

    it('takes away "Add another" from them, and keeps it for the other nodes of the link', fakeAsync(() => {
      parse(query(link('any', '<attribute name="a" /><all-attributes /><order attribute="a" />' + filter('<condition attribute="a" operator="eq" value="x" />'))));
      const inside = [...nodes('attribute').slice(1), ...nodes('all-attributes'), ...nodes('order')];
      expect(inside.map(canAddSiblingNode)).toEqual([false, false, false]);
      expect(canAddSiblingNode(nodes('attribute')[0])).toBe(true);
      expect(canAddSiblingNode(nodes('condition')[0])).toBe(true);
      expect(canAddSiblingNode(links()[0])).toBe(true);
      flush();
    }));

    it('offers "Add another" on the rows of the tree as on the forms (PER-247)', fakeAsync(() => {
      const columns = '<attribute name="a" /><all-attributes /><order attribute="a" />';
      const condition = '<condition attribute="a" operator="in"><value>x</value></condition>';
      parse(query(link('any', columns + filter(condition)) + filter(link('all', columns)) + link('outer', columns)));

      expect(treeRowsOf(TestBed.inject(QueryStore).state).map(row => row.canAddAnother))
        .toEqual([...nodeTree.getNodeTree().value].map(canAddSiblingNode));
      flush();
    }));
  });

  describe('the checks', () => {
    const queryErrors = () => currentChecks().problems.map(problem => problem.message);

    it('mark a link of the wrong type on its Link type field, and Execute stays off until it is fixed', fakeAsync(() => {
      parse(query(filter(link('inner'))));
      expect(errorDetailsOfNode(links()[0]).find(error => error.message === insideFilterMessage('inner'))?.field).toBe('link-type');
      expect(currentChecks().canExecute).toBe(false);

      links()[0].setAttribute(LinkAttributeData.Type, 'any');
      expect(errorsOfNode(links()[0])).not.toContain(insideFilterMessage('inner'));
      expect(queryErrors()).not.toContain(insideFilterMessage('inner'));
      flush();
    }));

    it('mark a link in a filter without a type, and clear it when a type is picked', fakeAsync(() => {
      parse(query(filter(link(''))));
      expect(errorsOfNode(links()[0])).toContain(NEEDS_TYPE);

      links()[0].setAttribute(LinkAttributeData.Type, 'not all');
      expect(errorsOfNode(links()[0])).not.toContain(NEEDS_TYPE);
      flush();
    }));

    it('mark a filter type under another link, and clear it when the link above gets another place', fakeAsync(() => {
      parse(query(link('outer', link('any'))));
      const inner = links()[1];
      expect(errorsOfNode(inner)).toContain(typeMessage('any'));

      inner.setAttribute(LinkAttributeData.Type, 'inner');
      expect(errorsOfNode(inner)).not.toContain(typeMessage('any'));
      flush();
    }));

    it('mark the Attribute of a link when its type becomes a filter type, and clear it when the type changes back', fakeAsync(() => {
      parse(attributeInLink('outer'));
      const attribute = nodes('attribute')[1];
      const message = `Attribute is not allowed here: the link to 'contact' only filters the parent rows.`;
      expect(errorsOfNode(attribute)).not.toContain(message);

      links()[0].setAttribute(LinkAttributeData.Type, 'any');
      expect(errorDetailsOfNode(attribute).find(error => error.message === message)?.field).toBe('');
      expect(currentChecks().canExecute).toBe(false);

      links()[0].setAttribute(LinkAttributeData.Type, 'outer');
      expect(errorsOfNode(attribute)).not.toContain(message);
      flush();
    }));

    it('mark an error of a link below when the type of the link above changes', fakeAsync(() => {
      parse(query(link('any', link(''))));
      const inner = links()[1];
      expect(errorsOfNode(inner)).toEqual([]);

      links()[0].setAttribute(LinkAttributeData.Type, 'outer');
      links()[1].setAttribute(LinkAttributeData.Type, 'all');
      expect(errorsOfNode(inner)).toContain(typeMessage('all'));
      flush();
    }));

    it('mark Order and All Attributes of a filtering link too', fakeAsync(() => {
      parse(query(link('not any', '<all-attributes /><order attribute="fullname" />')));
      expect(errorsOfNode(nodes('all-attributes')[0])).toContain(`All Attributes is not allowed here: the link to 'contact' only filters the parent rows.`);
      expect(errorsOfNode(nodes('order')[0])).toContain(`Order is not allowed here: the link to 'contact' only filters the parent rows.`);
      flush();
    }));
  });

  describe('a new node', () => {
    it('gets link-type "any" when its parent is a filter', fakeAsync(() => {
      parse(query(''));
      const entity = nodes('entity')[0];
      const added = nodeTree.addNode('Filter', entity);
      const linkNode = nodeTree.addNode('Link', added);

      expect(linkNode.findAttribute('link-type')!.value$.value).toBe('any');
      expect(isFiltering(linkNode)).toBe(true);
      flush();
    }));

    it('gets no type when its parent is the entity or a link-entity', fakeAsync(() => {
      parse(query(''));
      const entity = nodes('entity')[0];
      const first = nodeTree.addNode('Link', entity);
      const second = nodeTree.addNode('Link', first);

      expect(first.findAttribute('link-type')).toBeUndefined();
      expect(second.findAttribute('link-type')).toBeUndefined();
      flush();
    }));

    it('also gets it as "Add another link" of a link in a filter', fakeAsync(() => {
      parse(query(filter(link('not all'))));
      const existing = links()[0];
      const another = nodeTree.addNode(existing.nodeName, existing.parent);

      expect(another.parent).toBe(existing.parent);
      expect(another.findAttribute('link-type')!.value$.value).toBe('any');
      flush();
    }));

    it('is offered by a filter as its third action, in this order', fakeAsync(() => {
      parse(query(filter('')));
      expect(nodes('filter')[0].actions).toEqual(['Condition', 'Filter', 'Link']);
      flush();
    }));

    it('makes a filtering link of the link above an N:N pair: the inner link keeps no type of its own', fakeAsync(() => {
      parse(query(filter(link('any'))));
      const target = links()[0];
      target.removeAttribute('link-type');
      const intersect = nodeTree.insertLinkAbove(target, [[LinkAttributeData.Entity, 'accountleads'], [LinkAttributeData.Intersect, 'true'], [LinkAttributeData.Type, 'any']]);
      tick(50);

      expect(isFiltering(intersect)).toBe(true);
      expect(isFiltering(target)).toBe(true);
      expect(linkTypeError(target)).toBeNull();
      expect(pairType(target)).toEqual({ type: 'any', entity: 'accountleads' });
      flush();
    }));
  });
});

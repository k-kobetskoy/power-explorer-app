import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { QueryNode } from '../../../../models/query-node';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';
import { findEntityNamedBy } from './column-owner';

describe('findEntityNamedBy (PER-142)', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;

  const link = (attributes: string, body = '') => `<link-entity ${attributes} from="parentcustomerid" to="accountid">${body}</link-entity>`;
  const query = (body: string) =>
    `<fetch><entity name="account"><attribute name="name" />${body}<filter><condition attribute="name" operator="eq" value="x" /></filter></entity></fetch>`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => view?.destroy());

  function parse(text: string): QueryNode {
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    tick(50);
    let condition!: QueryNode;
    for (let node = nodeTree.getNodeTree().value.root.next; node; node = node.next) {
      if (node.tagName === 'condition') condition = node;
    }
    return condition;
  }

  const links = (condition: QueryNode): QueryNode[] => {
    const result: QueryNode[] = [];
    for (let node = condition.getRootNode().next; node; node = node.next) {
      if (node.tagName === 'link-entity') result.push(node);
    }
    return result;
  };

  it('finds the link-entity by its alias', fakeAsync(() => {
    const condition = parse(query(link('name="contact" alias="c"')));
    expect(findEntityNamedBy(condition, 'c')).toBe(links(condition)[0]);
    flush();
  }));

  it('finds a link-entity without an alias by its name', fakeAsync(() => {
    const condition = parse(query(link('name="contact"')));
    expect(findEntityNamedBy(condition, 'contact')).toBe(links(condition)[0]);
    flush();
  }));

  it('finds the main entity by its name', fakeAsync(() => {
    const condition = parse(query(link('name="contact" alias="c"')));
    expect(findEntityNamedBy(condition, 'account')).toBe(condition.getRootNode().next);
    flush();
  }));

  it('finds a link-entity that has an alias by its name, after the alias lookup', fakeAsync(() => {
    const condition = parse(query(link('name="contact" alias="c"')));
    expect(findEntityNamedBy(condition, 'contact')).toBe(links(condition)[0]);
    flush();
  }));

  it('prefers an alias to the name of another link-entity', fakeAsync(() => {
    const condition = parse(query(link('name="contact" alias="x"') + link('name="lead" alias="contact"')));
    expect(findEntityNamedBy(condition, 'contact')).toBe(links(condition)[1]);
    flush();
  }));

  it('takes the first of two link-entities that share a name', fakeAsync(() => {
    const condition = parse(query(link('name="contact"') + link('name="contact"')));
    expect(findEntityNamedBy(condition, 'contact')).toBe(links(condition)[0]);
    flush();
  }));

  it('does not find an unknown name', fakeAsync(() => {
    const condition = parse(query(link('name="contact" alias="c"')));
    expect(findEntityNamedBy(condition, 'zz')).toBeNull();
    flush();
  }));

  it('does not ignore the case: Dataverse reports "U" as not found when the alias is "u"', fakeAsync(() => {
    const condition = parse(query(link('name="contact" alias="c"')));
    expect(findEntityNamedBy(condition, 'C')).toBeNull();
    expect(findEntityNamedBy(condition, 'Account')).toBeNull();
    expect(findEntityNamedBy(condition, 'Contact')).toBeNull();
    flush();
  }));

  for (const type of ['any', 'not any', 'all', 'not all']) {
    it(`does not find a link of type "${type}" that only filters the parent rows`, fakeAsync(() => {
      const condition = parse(query(link(`name="contact" alias="c" link-type="${type}"`)));
      expect(findEntityNamedBy(condition, 'c')).toBeNull();
      expect(findEntityNamedBy(condition, 'contact')).toBeNull();
      flush();
    }));
  }

  it('does not find a link inside a filter', fakeAsync(() => {
    const condition = parse(query(`<filter>${link('name="contact" alias="c" link-type="any"')}</filter>`));
    expect(findEntityNamedBy(condition, 'c')).toBeNull();
    flush();
  }));

  for (const type of ['inner', 'outer', 'exists', 'in', 'matchfirstrowusingcrossapply', 'natural']) {
    it(`finds a link of type "${type}"`, fakeAsync(() => {
      const condition = parse(query(link(`name="contact" alias="c" link-type="${type}"`)));
      expect(findEntityNamedBy(condition, 'c')).toBe(links(condition)[0]);
      flush();
    }));
  }

  it('finds a link-entity nested in another one', fakeAsync(() => {
    const condition = parse(query(link('name="contact" alias="c"', link('name="lead" alias="l"'))));
    expect(findEntityNamedBy(condition, 'l')).toBe(links(condition)[1]);
    flush();
  }));
});

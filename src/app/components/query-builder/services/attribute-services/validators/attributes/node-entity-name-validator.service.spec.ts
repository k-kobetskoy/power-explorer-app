import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { QueryNode } from '../../../../models/query-node';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';

// PER-142: the entityname of a condition or an order is an error when Dataverse rejects it (checked in the sandbox)
describe('NodeEntityNameValidatorService', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;

  const link = (attributes: string, body = '') => `<link-entity ${attributes} from="parentcustomerid" to="accountid">${body}</link-entity>`;
  const condition = (entityname: string) => `<condition entityname="${entityname}" attribute="name" operator="eq" value="x" />`;
  const order = (entityname: string) => `<order entityname="${entityname}" attribute="name" />`;
  const query = (body: string, main = 'account') => `<fetch><entity name="${main}"><attribute name="name" />${body}</entity></fetch>`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => view?.destroy());

  function parse(text: string): void {
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBeTrue();
    tick(50);
  }

  /** The error of the entityname of the first node with the tag, or '' when there is none. */
  function errorOf(tag: 'condition' | 'order'): string {
    let node: QueryNode;
    for (let candidate = nodeTree.getNodeTree().value.root.next; candidate && !node; candidate = candidate.next) {
      if (candidate.tagName === tag) node = candidate;
    }
    let message = '';
    node.findAttribute('entityname').validationResult$.subscribe(result => message = result.errors.join(' | '));
    tick(50);
    return message;
  }

  const filtered = (entityname: string) => `<filter>${condition(entityname)}</filter>`;

  it('accepts an alias, a link name without an alias, the main entity and the name of a link that has an alias', fakeAsync(() => {
    parse(query(link('name="contact" alias="c"') + link('name="lead"') + filtered('c')));
    expect(errorOf('condition')).toBe('');
    for (const name of ['lead', 'account', 'contact']) {
      parse(query(link('name="contact" alias="c"') + link('name="lead"') + filtered(name)));
      expect(errorOf('condition')).withContext(name).toBe('');
    }
    flush();
  }));

  it('accepts an empty entityname', fakeAsync(() => {
    parse(query(link('name="contact" alias="c"') + filtered('')));
    expect(errorOf('condition')).toBe('');
    flush();
  }));

  it('rejects a name that no link has, and a name in another case', fakeAsync(() => {
    for (const name of ['zz', 'C', 'Account']) {
      parse(query(link('name="contact" alias="c"') + filtered(name)));
      expect(errorOf('condition')).withContext(name).toBe(`No link-entity with alias or name '${name}'.`);
    }
    flush();
  }));

  it('rejects a link that only filters the parent rows', fakeAsync(() => {
    parse(query(link('name="contact" alias="c" link-type="any"') + filtered('c')));
    expect(errorOf('condition')).toBe(`No link-entity with alias or name 'c'.`);
    parse(query(`<filter>${link('name="contact" alias="c" link-type="all"')}</filter>${filtered('c')}`));
    expect(errorOf('condition')).toBe(`No link-entity with alias or name 'c'.`);
    flush();
  }));

  it('rejects an order that names a link of a type it cannot sort by, and accepts the same link in a condition', fakeAsync(() => {
    for (const type of ['exists', 'in', 'matchfirstrowusingcrossapply']) {
      parse(query(link(`name="contact" alias="c" link-type="${type}"`) + order('c') + filtered('c')));
      expect(errorOf('order')).withContext(type).toBe(`No link-entity with alias or name 'c'.`);
      expect(errorOf('condition')).withContext(type).toBe('');
    }
    flush();
  }));

  describe('inside a link-entity', () => {
    it('rejects a condition with an entityname, whatever it names', fakeAsync(() => {
      for (const name of ['c', 'account', 'zz']) {
        parse(query(link('name="contact" alias="c"', `<filter>${condition(name)}</filter>`)));
        expect(errorOf('condition')).withContext(name).toBe('A condition inside a link-entity cannot use entityname. Clear Entity.');
      }
      flush();
    }));

    it('rejects a condition in a filter that is nested in the filter of a link', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"', `<filter><filter>${condition('c')}</filter></filter>`)));
      expect(errorOf('condition')).toBe('A condition inside a link-entity cannot use entityname. Clear Entity.');
      flush();
    }));

    it('rejects an order with an entityname', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"', order('c'))));
      expect(errorOf('order')).toBe('An order inside a link-entity cannot use entityname. Clear Entity.');
      flush();
    }));

    it('accepts them without an entityname', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"', `<filter>${condition('')}</filter>${order('')}`)));
      expect(errorOf('condition')).toBe('');
      expect(errorOf('order')).toBe('');
      flush();
    }));
  });

  describe('a name that Dataverse cannot tell apart', () => {
    it('rejects the name that two links have, with or without an alias', fakeAsync(() => {
      parse(query(link('name="contact"') + link('name="contact"') + filtered('contact')));
      expect(errorOf('condition')).toBe(`More than one link-entity is named 'contact'. Use the alias of one of them.`);
      parse(query(link('name="contact" alias="c"') + link('name="contact"') + filtered('contact')));
      expect(errorOf('condition')).toBe(`More than one link-entity is named 'contact'. Use the alias of one of them.`);
      flush();
    }));

    it('accepts the alias of one of two links to the same table', fakeAsync(() => {
      parse(query(link('name="contact" alias="c1"') + link('name="contact" alias="c2"') + filtered('c2')));
      expect(errorOf('condition')).toBe('');
      flush();
    }));

    it('rejects the name of the main entity when a link has it too, also when the link has an alias', fakeAsync(() => {
      const message = `'account' is the name of the main entity and of a link-entity. Clear Entity to use the main entity, or use the alias of the link-entity.`;
      parse(query(link('name="account"') + filtered('account')));
      expect(errorOf('condition')).toBe(message);
      parse(query(link('name="account" alias="a"') + filtered('account')));
      expect(errorOf('condition')).toBe(message);
      parse(query(link('name="account" alias="a"') + filtered('a')));
      expect(errorOf('condition')).toBe('');
      flush();
    }));
  });
});

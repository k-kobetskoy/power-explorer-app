import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { XmlParseService } from './xml-parse.service';
import { readFetchXml } from './fetch-xml-reader';
import { lintFetchXml } from './linter-provider.service';
import { SkipValidationService } from '../skip-validation.service';
import { NODE_TAGS, NODE_TYPES, NodeTag } from '../../models/node-types';
import { NotificationService } from 'src/app/services/notification.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';
import { errorsOfNode } from '../query-checks-testing';
import { queryText } from '../query-model-testing';
import { TestNode, TestQuery, testQuery } from '../query-testing';

/** A query with one element of the given type, with the attributes the test gives it. */
function queryWith(tag: NodeTag, attributes: string): string {
  const one = attributes ? ` ${attributes}` : '';
  const queries: Record<NodeTag, string> = {
    'fetch': `<fetch${one}>\n  <entity name="account" />\n</fetch>`,
    'entity': `<fetch>\n  <entity${attributes.startsWith('name=') ? '' : ' name="account"'}${one} />\n</fetch>`,
    'all-attributes': `<fetch>
  <entity name="account">
    <all-attributes${one} />
  </entity>
</fetch>`,
    'attribute': `<fetch>\n  <entity name="account">\n    <attribute${one} />\n  </entity>\n</fetch>`,
    'link-entity': `<fetch>\n  <entity name="account">\n    <link-entity${one} />\n  </entity>\n</fetch>`,
    'filter': `<fetch>\n  <entity name="account">\n    <filter${one} />\n  </entity>\n</fetch>`,
    'condition': `<fetch>\n  <entity name="account">\n    <filter>\n      <condition${one} />\n    </filter>\n  </entity>\n</fetch>`,
    'value': `<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="in">\n        <value${one}>1</value>\n      </condition>\n    </filter>\n  </entity>\n</fetch>`,
    'order': `<fetch>\n  <entity name="account">\n    <order${one} />\n  </entity>\n</fetch>`,
  };
  return queries[tag];
}

describe('Parse and the registry of node types', () => {
  let parseService: XmlParseService;
  let nodeTreeService: TestQuery;
  let skipValidation: SkipValidationService;
  let view: EditorView;

  function parse(text: string) {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    return parseService.parseXmlManually(view);
  }

  function nodes(): TestNode[] {
    return nodeTreeService.nodes();
  }

  function nodeOf(tag: NodeTag): TestNode {
    return nodes().find(node => node.tagName === tag)!;
  }

  function rendered(): string {
    tick(50);
    return queryText();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(),
        { provide: NotificationService, useValue: {
            showError: vi.fn().mockName('NotificationService.showError'),
            showSuccess: vi.fn().mockName('NotificationService.showSuccess'),
            showInfo: vi.fn().mockName('NotificationService.showInfo')
          } }]
    });
    parseService = TestBed.inject(XmlParseService);
    nodeTreeService = testQuery();
    skipValidation = TestBed.inject(SkipValidationService);
  });

  afterEach(() => view?.destroy());

  describe('every attribute of the registry', () => {
    for (const tag of NODE_TAGS) {
      for (const attribute of NODE_TYPES[tag].attributes.filter(a => !a.text)) {
        it(`survives a round trip on <${tag}>: ${attribute.name}`, fakeAsync(() => {
          const result = parse(queryWith(tag, `${attribute.name}="v1"`));

          expect(result.errors).toEqual([]);
          expect(nodeOf(tag).value(attribute.name)).toBe('v1');

          // Rendered unchanged, unless it is a UI flag that is not FetchXML
          if (attribute.render === false) {
            expect(rendered()).not.toContain(`${attribute.name}=`);
          } else {
            expect(rendered()).toContain(`${attribute.name}="v1"`);
          }
          flush();
        }));
      }
    }

    it('passes through attributes without a form field, in the order of the text', fakeAsync(() => {
      parse([
        '<fetch no-lock="true" version="1.0" mapping="logical" top="5">',
        '  <entity name="account">',
        '    <filter>',
        '      <condition attribute="a" operator="eq" value="1" uiname="x" uitype="account" />',
        '    </filter>',
        '  </entity>',
        '</fetch>',
      ].join('\n'));

      expect(rendered()).toBe([
        '<fetch top="5" no-lock="true" version="1.0" mapping="logical">',
        '  <entity name="account">',
        '    <filter>',
        '      <condition attribute="a" operator="eq" value="1" uiname="x" uitype="account" />',
        '    </filter>',
        '  </entity>',
        '</fetch>',
      ].join('\n'));
      flush();
    }));
  });

  describe('an unknown attribute', () => {
    for (const tag of NODE_TAGS) {
      it(`on <${tag}> is refused by Parse, which changes nothing`, fakeAsync(() => {
        parse(queryWith('fetch', 'top="3"'));
        const before = nodeTreeService.state.tree;

        const result = parse(queryWith(tag, 'foo="1"'));
        const line = queryWith(tag, 'foo="1"').split('\n').findIndex(text => text.includes('foo=')) + 1;

        expect(result.success).toBe(false);
        expect(result.errors).toEqual([`Line ${line}: unknown attribute foo on <${tag}>.`]);
        expect(nodeTreeService.state.tree).toBe(before);
        flush();
      }));

      it(`on <${tag}> is kept and rendered unchanged with "Skip validation" on`, fakeAsync(() => {
        skipValidation.set(true);

        const result = parse(queryWith(tag, 'foo="1"'));

        expect(result.errors).toEqual([]);
        expect(nodeOf(tag).value('foo')).toBe('1');
        expect(rendered()).toContain('foo="1"');
        flush();
      }));
    }

    it('gives no error to its node when it is kept', fakeAsync(() => {
      skipValidation.set(true);

      expect(parse(queryWith('fetch', 'custom="x"')).errors).toEqual([]);
      tick(50);

      expect(errorsOfNode(nodeOf('fetch'))).toEqual([]);
      flush();
    }));

    it('is found by case: names are case-sensitive', fakeAsync(() => {
      const result = parse(queryWith('entity', 'Alias="a"'));
      expect(result.errors).toEqual(['Line 2: unknown attribute Alias on <entity>.']);
      flush();
    }));

    it('refuses showonlylookups, which is in no source of FetchXML', fakeAsync(() => {
      const result = parse(queryWith('link-entity', 'showonlylookups="true"'));
      expect(result.success).toBe(false);
      flush();
    }));

    it('does not make "Skip validation" a way past a syntax error or an unknown tag', fakeAsync(() => {
      skipValidation.set(true);

      expect(parse('<fetch>\n  <entity name="account">\n</fetch>').success).toBe(false);
      expect(parse('<fetch>\n  <entty name="account" />\n</fetch>').errors).toEqual(['Line 2: unknown tag <entty>.']);
      flush();
    }));

    it('is refused again once "Skip validation" is off', fakeAsync(() => {
      skipValidation.set(true);
      skipValidation.set(false);

      expect(parse(queryWith('entity', 'foo="1"')).success).toBe(false);
      flush();
    }));
  });

  describe('the editor linter', () => {
    const texts: { [name: string]: string } = {
      'a valid query': queryWith('fetch', 'top="3"'),
      'an unknown attribute': queryWith('link-entity', 'foo="1"'),
      'an unknown attribute on every element': '<fetch a="1">\n  <entity b="1">\n    <attribute c="1" />\n  </entity>\n</fetch>',
      'an unknown tag': '<fetch>\n  <entty name="a" />\n</fetch>',
      'a missing closing tag': '<fetch>\n  <entity name="contact">\n</fetch>',
      'a mismatched closing tag': '<fetch>\n  <entity name="contact" />\n</fetc>',
      'an attribute without a value': '<fetch>\n  <entity name />\n</fetch>',
      'text outside the root': '<fetch />\njunk',
      'two roots': '<fetch />\n<fetch />',
      'an unknown entity': '<fetch>\n  <entity name="&nbsp;" />\n</fetch>',
    };

    for (const [name, text] of Object.entries(texts)) {
      it(`says what Parse says about ${name}`, fakeAsync(() => {
        const result = parse(text);
        const errors = lintFetchXml(view.state, false).filter(d => d.severity === 'error')
          .map(d => `Line ${view.state.doc.lineAt(d.from).number}: ${d.message}`);

        expect(errors).toEqual(result.errors);
        flush();
      }));
    }

    it('shows an unknown attribute as an error, on the name of the attribute', () => {
      const text = queryWith('link-entity', 'foo="1"');
      const state = EditorState.create({ doc: text, extensions: [xml()] });
      const diagnostics = lintFetchXml(state, false);

      expect(diagnostics.length).toBe(1);
      expect(diagnostics[0].severity).toBe('error');
      expect(text.slice(diagnostics[0].from, diagnostics[0].to)).toBe('foo');
    });

    it('shows an unknown attribute as a warning with "Skip validation" on, and everything else as before', () => {
      const text = queryWith('link-entity', 'foo="1"');
      const state = EditorState.create({ doc: text, extensions: [xml()] });

      expect(lintFetchXml(state, true).map(d => d.severity)).toEqual(['warning']);

      const broken = EditorState.create({ doc: '<fetch>\n  <entty foo="1" />\n</fetch>', extensions: [xml()] });
      expect(lintFetchXml(broken, true).map(d => d.severity)).toEqual(['error']);
    });

    it('warns about an XML declaration and keeps quiet about a comment (PER-123)', () => {
      const text = '<?xml version="1.0"?>\n<!-- c -->\n' + queryWith('fetch', '');
      const diagnostics = lintFetchXml(EditorState.create({ doc: text, extensions: [xml()] }), false);

      expect(diagnostics.map(d => d.severity)).toEqual(['warning']);
      expect(text.slice(diagnostics[0].from, diagnostics[0].to)).toBe('<?xml version="1.0"?>');
    });

    it('has nothing to say about an empty editor or a valid query', () => {
      expect(lintFetchXml(EditorState.create({ doc: '', extensions: [xml()] }), false).map(d => d.message)).toEqual([]);
      expect(lintFetchXml(EditorState.create({ doc: queryWith('fetch', ''), extensions: [xml()] }), false).map(d => d.message).join('|')).toBe('');
    });
  });

  describe('readFetchXml', () => {
    it('reads the query and its diagnostics without any service', () => {
      const state = EditorState.create({ doc: queryWith('entity', 'foo="1"'), extensions: [xml()] });
      const { root, diagnostics } = readFetchXml(state);

      expect(root).toBeNull();
      expect(diagnostics).toEqual([expect.objectContaining({ message: 'unknown attribute foo on <entity>.', severity: 'error' })]);
    });

    it('keeps the unknown attribute in the result when it is a warning', () => {
      const state = EditorState.create({ doc: queryWith('entity', 'foo="1"'), extensions: [xml()] });
      const { root, diagnostics } = readFetchXml(state, { unknownAttributes: 'warning' });

      expect(diagnostics.map(d => d.severity)).toEqual(['warning']);
      expect(root!.children[0].attributes).toEqual([{ name: 'name', value: 'account' }, { name: 'foo', value: '1' }]);
    });
  });

  describe('input that Dataverse would read differently', () => {
    const duplicate = '<fetch>\n  <entity name="account" name="contact" />\n</fetch>';
    const duplicateOnAttribute = '<fetch>\n  <entity name="account">\n    <attribute name="x" alias="p" alias="q" />\n  </entity>\n</fetch>';
    const badReferences = '<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="eq" value="&#0;&#xD800;&#x110000;" />\n    </filter>\n  </entity>\n</fetch>';
    const badReferenceInText = '<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="in">\n        <value>&#xD800;</value>\n      </condition>\n    </filter>\n  </entity>\n</fetch>';
    const textAsAttribute = '<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="in">\n        <value valuenodeinnertext="z">1</value>\n      </condition>\n    </filter>\n  </entity>\n</fetch>';

    function lintErrors(skip: boolean): string[] {
      return lintFetchXml(view.state, skip).filter(d => d.severity === 'error')
        .map(d => `Line ${view.state.doc.lineAt(d.from).number}: ${d.message}`);
    }

    const cases: [string, string, string[]][] = [
      ['a duplicate attribute', duplicate, ['Line 2: duplicate attribute name on <entity>.']],
      ['a duplicate attribute after others', duplicateOnAttribute, ['Line 3: duplicate attribute alias on <attribute>.']],
      ['invalid character references in an attribute', badReferences, [
        'Line 4: invalid character reference &#0;.', 'Line 4: invalid character reference &#xD800;.',
        'Line 4: invalid character reference &#x110000;.']],
      ['an invalid character reference in the text of a value', badReferenceInText, ['Line 5: invalid character reference &#xD800;.']],
    ];

    for (const [name, text, expected] of cases) {
      it(`${name} is refused by Parse and the linter alike`, fakeAsync(() => {
        const result = parse(text);

        expect(result.success).toBe(false);
        expect(result.errors).toEqual(expected);
        expect(lintErrors(false)).toEqual(expected);
        flush();
      }));
    }

    for (const skip of [false, true]) {
      it(`the text of a value written as an XML attribute is refused with "Skip validation" ${skip ? 'on' : 'off'}`, fakeAsync(() => {
        skipValidation.set(skip);
        const expected = ['Line 5: attribute valuenodeinnertext on <value> is not allowed: write the text inside the element.'];

        const result = parse(textAsAttribute);

        expect(result.success).toBe(false);
        expect(result.errors).toEqual(expected);
        expect(lintErrors(skip)).toEqual(expected);
        flush();
      }));
    }

    it('keeps a line break and a tab of an attribute value through render and Parse', fakeAsync(() => {
      const text = '<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="eq" value="x&#10;y&#9;z&#13;" />\n    </filter>\n  </entity>\n</fetch>';

      expect(parse(text).errors).toEqual([]);
      expect(nodeOf('condition').value('value')).toBe('x\ny\tz\r');
      const first = rendered();

      expect(first).toContain('value="x&#10;y&#9;z&#13;"');
      expect(parse(first).errors).toEqual([]);
      expect(nodeOf('condition').value('value')).toBe('x\ny\tz\r');
      expect(rendered()).toBe(first);
      flush();
    }));
  });
});

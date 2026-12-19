import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { XmlParseService } from './xml-parse.service';
import { lintFetchXml } from './linter-provider.service';
import { NodeTreeService } from '../node-tree.service';
import { QueryRenderService } from '../query-render.service';
import { SkipValidationService } from '../skip-validation.service';
import { NODE_TAGS, NODE_TYPES, NodeTag, allowedXmlChildren } from '../../models/node-types';
import { NotificationService } from 'src/app/services/notification.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';

/** Elements that FetchXML does not allow where they stand, with the line Parse reports and its message. */
const misplaced: { name: string, text: string, line: number, message: string }[] = [
  { name: 'a second <entity>', text: '<fetch>\n  <entity name="account" />\n  <entity name="contact" />\n</fetch>', line: 3, message: 'only one <entity> is allowed inside <fetch>.' },
  { name: '<condition> directly under <entity>', text: '<fetch>\n  <entity name="account">\n    <condition attribute="a" operator="eq" value="1" />\n  </entity>\n</fetch>', line: 3, message: '<condition> is not allowed inside <entity>.' },
  { name: '<condition> directly under <link-entity>', text: '<fetch>\n  <entity name="account">\n    <link-entity name="contact" from="a" to="b">\n      <condition attribute="a" operator="eq" value="1" />\n    </link-entity>\n  </entity>\n</fetch>', line: 4, message: '<condition> is not allowed inside <link-entity>.' },
  { name: '<attribute> inside <filter>', text: '<fetch>\n  <entity name="account">\n    <filter>\n      <attribute name="name" />\n    </filter>\n  </entity>\n</fetch>', line: 4, message: '<attribute> is not allowed inside <filter>.' },
  { name: '<order> inside <filter>', text: '<fetch>\n  <entity name="account">\n    <filter>\n      <order attribute="name" />\n    </filter>\n  </entity>\n</fetch>', line: 4, message: '<order> is not allowed inside <filter>.' },
  { name: '<all-attributes> inside <filter>', text: '<fetch>\n  <entity name="account">\n    <filter>\n      <all-attributes />\n    </filter>\n  </entity>\n</fetch>', line: 4, message: '<all-attributes> is not allowed inside <filter>.' },
  { name: '<all-attributes> directly under <fetch>', text: '<fetch>\n  <all-attributes />\n  <entity name="account" />\n</fetch>', line: 2, message: '<all-attributes> is not allowed inside <fetch>.' },
  { name: '<value> outside <condition>', text: '<fetch>\n  <entity name="account">\n    <filter>\n      <value>1</value>\n    </filter>\n  </entity>\n</fetch>', line: 4, message: '<value> is not allowed inside <filter>.' },
  { name: '<value> directly under <entity>', text: '<fetch>\n  <entity name="account">\n    <value>1</value>\n  </entity>\n</fetch>', line: 3, message: '<value> is not allowed inside <entity>.' },
  { name: '<condition> inside <condition>', text: '<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="eq">\n        <condition attribute="b" operator="eq" value="1" />\n      </condition>\n    </filter>\n  </entity>\n</fetch>', line: 5, message: '<condition> is not allowed inside <condition>.' },
  { name: 'a child of <attribute>', text: '<fetch>\n  <entity name="account">\n    <attribute name="a">\n      <attribute name="b" />\n    </attribute>\n  </entity>\n</fetch>', line: 4, message: '<attribute> is not allowed inside <attribute>.' },
  { name: 'a child of <order>', text: '<fetch>\n  <entity name="account">\n    <order attribute="a">\n      <filter />\n    </order>\n  </entity>\n</fetch>', line: 4, message: '<filter> is not allowed inside <order>.' },
  { name: 'a child of <value>', text: '<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="in">\n        <value><value>1</value></value>\n      </condition>\n    </filter>\n  </entity>\n</fetch>', line: 5, message: '<value> is not allowed inside <value>.' },
  { name: 'a child of <all-attributes>', text: '<fetch>\n  <entity name="account">\n    <all-attributes>\n      <attribute name="a" />\n    </all-attributes>\n  </entity>\n</fetch>', line: 4, message: '<attribute> is not allowed inside <all-attributes>.' },
  { name: '<entity> inside <entity>', text: '<fetch>\n  <entity name="account">\n    <entity name="contact" />\n  </entity>\n</fetch>', line: 3, message: '<entity> is not allowed inside <entity>.' },
  { name: '<entity> inside <filter>', text: '<fetch>\n  <entity name="account">\n    <filter>\n      <entity name="contact" />\n    </filter>\n  </entity>\n</fetch>', line: 4, message: '<entity> is not allowed inside <filter>.' },
  { name: '<fetch> inside <fetch>', text: '<fetch>\n  <fetch />\n  <entity name="account" />\n</fetch>', line: 2, message: '<fetch> is not allowed inside <fetch>.' },
  { name: '<fetch> inside <entity>', text: '<fetch>\n  <entity name="account">\n    <fetch />\n  </entity>\n</fetch>', line: 3, message: '<fetch> is not allowed inside <entity>.' },
  { name: '<order> directly under <fetch>', text: '<fetch>\n  <order attribute="a" />\n  <entity name="account" />\n</fetch>', line: 2, message: '<order> is not allowed inside <fetch>.' },
  { name: '<attribute> directly under <fetch>', text: '<fetch>\n  <attribute name="a" />\n  <entity name="account" />\n</fetch>', line: 2, message: '<attribute> is not allowed inside <fetch>.' },
  { name: 'an <entity> root', text: '<entity name="account" />', line: 1, message: 'the root element must be <fetch>, not <entity>.' },
  { name: 'a <value> root', text: '<value>1</value>', line: 1, message: 'the root element must be <fetch>, not <value>.' },
  { name: 'an <all-attributes> root', text: '<all-attributes />', line: 1, message: 'the root element must be <fetch>, not <all-attributes>.' },
];

describe('Parse: where an element may stand', () => {
  let parseService: XmlParseService;
  let nodeTreeService: NodeTreeService;
  let skipValidation: SkipValidationService;
  let view: EditorView;

  function parse(text: string) {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    return parseService.parseXmlManually(view);
  }

  function rendered(): string {
    tick(50);
    return nodeTreeService.xmlRequest$.value;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(),
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showError', 'showSuccess', 'showInfo']) }]
    });
    parseService = TestBed.inject(XmlParseService);
    nodeTreeService = TestBed.inject(NodeTreeService);
    skipValidation = TestBed.inject(SkipValidationService);
    TestBed.inject(QueryRenderService);
  });

  afterEach(() => view?.destroy());

  describe('an element that is not allowed there', () => {
    for (const { name, text, line, message } of misplaced) {
      it(`${name} is refused by Parse, which changes nothing`, fakeAsync(() => {
        parse('<fetch top="3">\n  <entity name="account" />\n</fetch>');
        const before = nodeTreeService.getNodeTree().value;

        const result = parse(text);

        expect(result.success).toBeFalse();
        expect(result.errors).toEqual([`Line ${line}: ${message}`]);
        expect(nodeTreeService.getNodeTree().value).toBe(before);
        flush();
      }));

      it(`${name} gets the same error in the linter, on the tag name`, fakeAsync(() => {
        parse(text);
        const errors = lintFetchXml(view.state, false).filter(d => d.severity === 'error');

        expect(errors.map(d => `Line ${view.state.doc.lineAt(d.from).number}: ${d.message}`)).toEqual([`Line ${line}: ${message}`]);
        expect(view.state.sliceDoc(errors[0].from, errors[0].to)).toMatch(/^[a-z-]+$/);
        flush();
      }));
    }

    it('stays an error with "Skip validation" on', fakeAsync(() => {
      skipValidation.set(true);

      const { text, line, message } = misplaced.find(m => m.name === '<condition> directly under <entity>');

      const result = parse(text);

      expect(result.success).toBeFalse();
      expect(result.errors).toEqual([`Line ${line}: ${message}`]);
      flush();
    }));

    it('is reported on every <entity> after the first', fakeAsync(() => {
      const result = parse('<fetch>\n  <entity name="a" />\n  <entity name="b" />\n  <entity name="c" />\n</fetch>');

      expect(result.errors).toEqual(['Line 3: only one <entity> is allowed inside <fetch>.', 'Line 4: only one <entity> is allowed inside <fetch>.']);
      flush();
    }));

    it('is not reported twice when it is the second <entity> with its own children', fakeAsync(() => {
      const result = parse('<fetch>\n  <entity name="a" />\n  <entity name="b">\n    <attribute name="x" />\n  </entity>\n</fetch>');

      expect(result.errors).toEqual(['Line 3: only one <entity> is allowed inside <fetch>.']);
      flush();
    }));

    it('is reported together with the other errors, each on its own line', fakeAsync(() => {
      const result = parse('<fetch>\n  <entity name="a">\n    <condition attribute="a" operator="eq" value="1" />\n    <foo />\n  </entity>\n</fetch>');

      expect(result.errors).toEqual(['Line 3: <condition> is not allowed inside <entity>.', 'Line 4: unknown tag <foo>.']);
      flush();
    }));

    it('leaves <fetch /> to the tree validator: an empty query can get its entity in the tree', fakeAsync(() => {
      const result = parse('<fetch />');

      expect(result.errors).not.toContain(jasmine.stringMatching(/not allowed|only one/));
      flush();
    }));
  });

  describe('an element that is allowed there', () => {
    it('<all-attributes /> under <entity> and <link-entity>', fakeAsync(() => {
      const result = parse('<fetch>\n  <entity name="account">\n    <all-attributes />\n    <link-entity name="contact" from="a" to="b">\n      <all-attributes />\n    </link-entity>\n  </entity>\n</fetch>');

      expect(result.errors).toEqual([]);
      flush();
    }));

    it('<link-entity> inside <link-entity>', fakeAsync(() => {
      const result = parse('<fetch>\n  <entity name="account">\n    <link-entity name="contact" from="a" to="b">\n      <link-entity name="task" from="c" to="d" />\n    </link-entity>\n  </entity>\n</fetch>');

      expect(result.errors).toEqual([]);
      flush();
    }));

    it('a nested <filter> keeps its place on the way tree, XML, Parse, XML', fakeAsync(() => {
      const text = [
        '<fetch>',
        '  <entity name="account">',
        '    <filter type="or">',
        '      <condition attribute="a" operator="eq" value="1" />',
        '      <filter>',
        '        <condition attribute="b" operator="eq" value="2" />',
        '        <condition attribute="c" operator="eq" value="3" />',
        '      </filter>',
        '    </filter>',
        '  </entity>',
        '</fetch>',
      ].join('\n');

      expect(parse(text).errors).toEqual([]);
      const first = rendered();
      expect(parse(first).errors).toEqual([]);

      expect(rendered()).toBe(first);
      expect(first).toContain('<filter>\n        <condition attribute="b"');
      flush();
    }));

    it('a <link-entity> inside a <filter> (any, not any, all, not all) keeps its place on the same round trip', fakeAsync(() => {
      const text = [
        '<fetch>',
        '  <entity name="account">',
        '    <filter>',
        '      <link-entity name="contact" from="parentcustomerid" to="accountid" link-type="any">',
        '        <filter>',
        '          <condition attribute="statecode" operator="eq" value="0" />',
        '        </filter>',
        '      </link-entity>',
        '    </filter>',
        '  </entity>',
        '</fetch>',
      ].join('\n');

      expect(parse(text).errors).toEqual([]);
      const first = rendered();
      expect(parse(first).errors).toEqual([]);

      expect(rendered()).toBe(first);
      expect(first).toContain('<filter>\n      <link-entity name="contact"');
      flush();
    }));
  });

  describe('the registry', () => {
    it('lets every "add" action of the tree stand in the XML too', () => {
      for (const tag of NODE_TAGS) {
        expect(allowedXmlChildren(tag)).toEqual(jasmine.arrayContaining(NODE_TYPES[tag].children));
      }
    });

    it('allows exactly a condition, a filter and a link-entity under a filter, and the "add" actions are a condition and a filter', () => {
      expect(allowedXmlChildren('filter')).toEqual(['condition', 'filter', 'link-entity']);
      expect(NODE_TYPES['filter'].children).toEqual(['condition', 'filter']);
    });

    it('allows no <fetch> under any element', () => {
      for (const tag of NODE_TAGS) {
        expect(allowedXmlChildren(tag) as NodeTag[]).not.toContain('fetch');
      }
    });
  });
});

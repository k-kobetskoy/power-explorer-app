import type { MockedObject } from 'vitest';
import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { XmlParseService } from './xml-parse.service';
import { lintFetchXml } from './linter-provider.service';
import { readFetchXml } from './fetch-xml-reader';
import { NodeTreeService } from '../node-tree.service';
import { QueryRenderService } from '../query-render.service';
import { SkipValidationService } from '../skip-validation.service';
import { NotificationService } from 'src/app/services/notification.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';

const inCondition = (inner: string): string =>
  `<fetch><entity name="account"><filter><condition attribute="a" operator="eq"${inner}</condition></filter></entity></fetch>`;

describe('Text inside an element that does not hold text', () => {
  let parseService: XmlParseService;
  let nodeTreeService: NodeTreeService;
  let skipValidation: SkipValidationService;
  let notifications: MockedObject<NotificationService>;
  let view: EditorView;

  const stateOf = (text: string) => EditorState.create({ doc: text, extensions: [xml()] });
  const warnings = (text: string, skip = false) => lintFetchXml(stateOf(text), skip).filter(d => d.severity === 'warning');

  function parse(text: string) {
    view?.destroy();
    view = new EditorView({ state: stateOf(text) });
    return parseService.parseXmlManually(view);
  }

  beforeEach(() => {
    notifications = {
      showError: vi.fn().mockName('NotificationService.showError'),
      showSuccess: vi.fn().mockName('NotificationService.showSuccess'),
      showInfo: vi.fn().mockName('NotificationService.showInfo'),
      showWarning: vi.fn().mockName('NotificationService.showWarning')
    };
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: NotificationService, useValue: notifications }]
    });
    parseService = TestBed.inject(XmlParseService);
    nodeTreeService = TestBed.inject(NodeTreeService);
    skipValidation = TestBed.inject(SkipValidationService);
    TestBed.inject(QueryRenderService);
  });

  afterEach(() => view?.destroy());

  describe('the reader', () => {
    it('warns about text in <condition>, on the text, and keeps the query', () => {
      const text = '<fetch><entity name="account"><filter><condition attribute="a" operator="eq">hello</condition></filter></entity></fetch>';
      const { root, diagnostics } = readFetchXml(stateOf(text));

      expect(root).not.toBeNull();
      expect(diagnostics.length).toBe(1);
      expect(diagnostics[0].severity).toBe('warning');
      expect(diagnostics[0].ignoredText).toBe(true);
      expect(diagnostics[0].message).toBe('"hello" inside <condition> is ignored: only <value> can hold text.');
      expect(text.slice(diagnostics[0].from, diagnostics[0].to)).toBe('hello');
    });

    it('warns about text next to a child node in <entity>', () => {
      const text = '<fetch><entity name="account">hello<attribute name="a"/></entity></fetch>';
      const { root, diagnostics } = readFetchXml(stateOf(text));

      expect(root!.children[0].children.length).toBe(1);
      expect(diagnostics.map(d => d.message)).toEqual(['"hello" inside <entity> is ignored: only <value> can hold text.']);
    });

    it('warns about CDATA, and shows the decoded text', () => {
      const [diagnostic] = readFetchXml(stateOf(inCondition('><![CDATA[a < b]]>'))).diagnostics;

      expect(diagnostic.message).toBe('"a < b" inside <condition> is ignored: only <value> can hold text.');
    });

    it('gives one warning for the pieces of one text', () => {
      const text = inCondition('>a &amp; b &#33;');
      const { diagnostics } = readFetchXml(stateOf(text));

      expect(diagnostics.map(d => d.message)).toEqual(['"a & b !" inside <condition> is ignored: only <value> can hold text.']);
      expect(text.slice(diagnostics[0].from, diagnostics[0].to)).toBe('a &amp; b &#33;');
    });

    it('gives one warning for each side of a child element', () => {
      const text = '<fetch><entity name="account">one<attribute name="a"/>two</entity></fetch>';
      const messages = readFetchXml(stateOf(text)).diagnostics.map(d => d.message);

      expect(messages).toEqual([
        '"one" inside <entity> is ignored: only <value> can hold text.',
        '"two" inside <entity> is ignored: only <value> can hold text.'
      ]);
    });

    it('does not count white space, line breaks, empty references or comments', () => {
      const formatted = '<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="eq">\n        <!-- note -->\n        <value>1</value>&#32;&#10;\n      </condition>\n    </filter>\n  </entity>\n</fetch>';

      expect(warnings(formatted)).toEqual([]);
      expect(warnings(inCondition('><![CDATA[ ]]>'))).toEqual([]);
    });

    it('does not warn about text in <value>', () => {
      expect(warnings(inCondition('><value>hello</value>'))).toEqual([]);
    });

    it('marks the range without the white space around the text', () => {
      const text = '<fetch><entity name="account"><filter><condition attribute="a" operator="eq">\n   hello  \n</condition></filter></entity></fetch>';
      const [diagnostic] = readFetchXml(stateOf(text)).diagnostics;

      expect(text.slice(diagnostic.from, diagnostic.to)).toBe('hello');
    });

    it('shortens a long text and puts it on one line', () => {
      const long = 'word '.repeat(20);
      const [diagnostic] = readFetchXml(stateOf(inCondition(`>${long.replace(' ', '\n')}`))).diagnostics;

      expect(diagnostic.message).toBe(`"word word word word word word word word..." inside <condition> is ignored: only <value> can hold text.`);
    });

    it('does not report text as ignored when the diagnostic is not about text', () => {
      const text = '<fetch><entity name="account" foo="1"/></fetch>';
      const { diagnostics } = readFetchXml(stateOf(text), { unknownAttributes: 'warning' });

      expect(diagnostics.map(d => d.ignoredText)).toEqual([undefined]);
    });
  });

  describe('the linter', () => {
    it('underlines the text as a warning, with Skip validation on and off', () => {
      const text = inCondition('>hello');

      for (const skip of [false, true]) {
        const found = warnings(text, skip);
        expect(found.length).toBe(1);
        expect(text.slice(found[0].from, found[0].to)).toBe('hello');
      }
    });
  });

  describe('Parse', () => {
    it('goes through as before and tells what was dropped in one warning', fakeAsync(() => {
      const result = parse(inCondition('>hello'));
      tick(50);

      expect(result).toEqual({ success: true, errors: [] });
      expect(nodeTreeService.xmlRequest$.value).not.toContain('hello');
      expect(notifications.showError).not.toHaveBeenCalled();
      expect(notifications.showWarning).toHaveBeenCalledExactlyOnceWith(
        'Parsed with a warning. "hello" inside <condition> is ignored: only <value> can hold text.');
      flush();
    }));

    it('counts the other dropped texts', fakeAsync(() => {
      parse('<fetch><entity name="account">one<attribute name="a"/>two<attribute name="b"/>three</entity></fetch>');

      expect(notifications.showWarning).toHaveBeenCalledExactlyOnceWith(
        'Parsed with a warning. "one" inside <entity> is ignored: only <value> can hold text. (and 2 more)');
      flush();
    }));

    it('says nothing about formatted XML or the text of <value>', fakeAsync(() => {
      parse('<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="in">\n        <value>1</value>\n      </condition>\n    </filter>\n  </entity>\n</fetch>');

      expect(notifications.showWarning).not.toHaveBeenCalled();
      flush();
    }));

    it('says nothing about an unknown attribute that Skip validation keeps', fakeAsync(() => {
      skipValidation.set(true);

      const result = parse('<fetch><entity name="account" foo="1"/></fetch>');

      expect(result.success).toBe(true);
      expect(notifications.showWarning).not.toHaveBeenCalled();
      expect(notifications.showError).not.toHaveBeenCalled();
      flush();
    }));

    it('with an error shows only "Parse cancelled", and the warning is not counted', fakeAsync(() => {
      const result = parse('<fetch><entity name="account">hello<foo/></entity></fetch>');

      expect(result.success).toBe(false);
      expect(result.errors).toEqual(['Line 1: unknown tag <foo>.']);
      expect(notifications.showError).toHaveBeenCalledExactlyOnceWith('Parse cancelled. Line 1: unknown tag <foo>.');
      expect(notifications.showWarning).not.toHaveBeenCalled();
      flush();
    }));
  });
});

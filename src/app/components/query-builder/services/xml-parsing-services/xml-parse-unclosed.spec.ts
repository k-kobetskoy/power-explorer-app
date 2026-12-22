import type { MockedObject } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { XmlParseService } from './xml-parse.service';
import { lintFetchXml } from './linter-provider.service';
import { readFetchXml } from './fetch-xml-reader';
import { QueryRenderService } from '../query-render.service';
import { NotificationService } from 'src/app/services/notification.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';

describe('Errors for a tag that is not closed or has a lost quote (PER-124)', () => {
  let parseService: XmlParseService;
  let notifications: MockedObject<NotificationService>;
  let view: EditorView;

  const stateOf = (text: string) => EditorState.create({ doc: text, extensions: [xml()] });

  const errors = (text: string): string[] => {
    const state = stateOf(text);

    return readFetchXml(state).diagnostics
      .filter(d => d.severity === 'error')
      .map(d => `Line ${state.doc.lineAt(d.from).number}: ${d.message}`);
  };

  const parse = (text: string) => {
    view?.destroy();
    view = new EditorView({ state: stateOf(text) });
    return parseService.parseXmlManually(view);
  };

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
    TestBed.inject(QueryRenderService);
  });

  afterEach(() => view?.destroy());

  describe('an element that is not closed', () => {
    const unclosedAttribute = '<fetch>\n  <entity name="a">\n    <attribute name="b">\n</fetch>';

    it('names the element and its line, innermost first, once each', () => {
      expect(errors(unclosedAttribute)).toEqual([
        'Line 3: <attribute> is not closed.',
        'Line 2: <entity> is not closed.'
      ]);
    });

    it('tells Parse the line and the name in the notification', () => {
      expect(parse(unclosedAttribute).success).toBe(false);
      expect(notifications.showError).toHaveBeenCalledExactlyOnceWith('Parse cancelled. Line 3: <attribute> is not closed. (and 1 more)');
    });

    it('marks the open tag in the editor', () => {
      const text = unclosedAttribute;
      const [first] = lintFetchXml(stateOf(text), false);

      expect(text.slice(first.from, first.to)).toBe('<attribute name="b">');
      expect(first.severity).toBe('error');
    });

    it('names each element when the text stops after a complete tag', () => {
      expect(errors('<fetch>\n  <entity name="a">\n    <attribute name="b"/>')).toEqual([
        'Line 2: <entity> is not closed.',
        'Line 1: <fetch> is not closed.'
      ]);
    });

    it('names the elements around a tag that stops in the middle', () => {
      expect(errors('<fetch>\n  <entity name="a">\n    <attribute name="b" ')).toEqual([
        'Line 3: syntax error.',
        'Line 2: <entity> is not closed.',
        'Line 1: <fetch> is not closed.'
      ]);
    });

    it('reports two elements that are not closed in different branches', () => {
      const text = [
        '<fetch>',
        '  <entity name="a">',
        '    <filter>',
        '      <condition attribute="x" operator="eq">',
        '    </filter>',
        '    <link-entity name="b" from="f" to="t">',
        '      <attribute name="c">',
        '    </link-entity>',
        '  </entity>',
        '</fetch>'
      ].join('\n');

      expect(errors(text)).toEqual([
        'Line 4: <condition> is not closed.',
        'Line 7: <attribute> is not closed.'
      ]);
    });

    it('gives one error for a closing tag that does not match, and none for the element it should close', () => {
      expect(errors('<fetch>\n  <entity name="a">\n  </entty>\n</fetch>')).toEqual([
        'Line 3: closing tag </entty> does not match the open tag.'
      ]);
    });

    it('does not accept the text, as before', () => {
      for (const text of [unclosedAttribute, '<fetch>\n  <entity name="a">', '<fetch><entity name="a"></entty></fetch>']) {
        expect(readFetchXml(stateOf(text)).root).toBeNull();
      }
    });
  });

  describe('a quote that is lost', () => {
    const lostQuote = (rest: string) => `<fetch>\n  <entity name="a>\n    <attribute name="b"/>\n${rest}`;

    it('is the only syntax error, on its own line, when no other quote follows', () => {
      const [first, ...others] = errors(lostQuote('  </entity>\n</fetch>'));

      expect(first).toBe('Line 2: attribute name on <entity> has a missing quote.');
      expect(others).not.toContain(expect.stringMatching(/not closed|syntax error/));
    });

    it('is still the first error when other quotes follow it', () => {
      const text = lostQuote('    <attribute name="c"/>\n    <order attribute="d"/>\n  </entity>\n</fetch>');

      expect(errors(text)[0]).toBe('Line 2: attribute name on <entity> has a missing quote.');
    });

    it('is the first error when the text ends before the elements are closed', () => {
      const [first, ...others] = errors(lostQuote(''));

      expect(first).toBe('Line 2: attribute name on <entity> has a missing quote.');
      expect(others).not.toContain(expect.stringMatching(/is not closed/));
    });

    it('marks the value in the editor', () => {
      const text = lostQuote('  </entity>\n</fetch>');
      const [first] = lintFetchXml(stateOf(text), false);

      expect(first.message).toBe('attribute name on <entity> has a missing quote.');
      expect(text.slice(first.from, first.from + 3)).toBe('"a>');
    });

    it('tells Parse the line and the attribute in the notification', () => {
      parse(lostQuote('  </entity>\n</fetch>'));

      expect(notifications.showError).toHaveBeenCalledWith(
        expect.stringMatching(/^Parse cancelled\. Line 2: attribute name on <entity> has a missing quote\./));
    });

    it('does not hide a syntax error that comes before it', () => {
      const text = '<fetch>\n  <entity name="a">\n    <attribute name="b" &foo; \n    <order attribute="d>\n  </entity>\n</fetch>';

      expect(errors(text)[0]).toMatch(/^Line [23]: /);
      expect(errors(text)).toContain('Line 4: attribute attribute on <order> has a missing quote.');
    });

    it('does not accept the text, as before', () => {
      expect(readFetchXml(stateOf(lostQuote('  </entity>\n</fetch>'))).root).toBeNull();
    });
  });

  describe('a value that holds a tag between whole quotes', () => {
    const text = '<fetch><entity name="a"><filter><condition attribute="x" operator="like" value="<b>"/></filter></entity></fetch>';

    it('is accepted', () => {
      expect(errors(text)).toEqual([]);
      expect(readFetchXml(stateOf(text)).root).not.toBeNull();
    });
  });
});

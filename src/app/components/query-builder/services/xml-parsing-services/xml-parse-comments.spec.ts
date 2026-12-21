import type { MockedObject } from 'vitest';
import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { XmlParseService } from './xml-parse.service';
import { ParsedElement, readFetchXml } from './fetch-xml-reader';
import { lintFetchXml } from './linter-provider.service';
import { NodeTreeService } from '../node-tree.service';
import { QueryRenderService } from '../query-render.service';
import { QueryNode } from '../../models/query-node';
import { NotificationService } from 'src/app/services/notification.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';

const stateOf = (text: string) => EditorState.create({ doc: text, extensions: [xml()] });

/** The element at the end of a path of tag names, for example `entity/filter`: the first child with that tag at each step. */
function elementAt(root: ParsedElement, path = ''): ParsedElement {
  return path.split('/').filter(Boolean).reduce((element, tag) => element.children.find(child => child.tagName === tag), root)!;
}

function read(text: string): ParsedElement {
  const { root, diagnostics } = readFetchXml(stateOf(text));
  expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return root!;
}

describe('Comments in the query (PER-123)', () => {
  describe('the reader', () => {
    it('gives the comments around <fetch> to the root', () => {
      const root = read('<!-- one -->\n<?xml version="1.0"?>\n<!-- two -->\n<fetch>\n  <entity name="account" />\n</fetch>\n<!-- three -->\n<!-- four -->\n');

      expect(root.comments).toEqual({ before: [' one ', ' two '], after: [' three ', ' four '], inside: [] });
    });

    it('gives a comment on the line where an element ends to that element', () => {
      const root = read('<fetch>\n  <entity name="account"> <!-- opens -->\n    <attribute name="a" /> <!-- a -->\n    <attribute name="b" /><!-- b1 --> <!-- b2 -->\n  </entity> <!-- entity -->\n</fetch>');

      expect(elementAt(root, 'entity').comments).toEqual({ before: [], after: [' entity '], inside: [] });
      expect(elementAt(root, 'entity').children[0].comments).toEqual({ before: [' opens '], after: [' a '], inside: [] });
      expect(elementAt(root, 'entity').children[1].comments).toEqual({ before: [], after: [' b1 ', ' b2 '], inside: [] });
    });

    it('gives a comment on a line of its own to the element below it', () => {
      const root = read('<fetch>\n  <entity name="account">\n    <attribute name="a" />\n    <!-- about b -->\n    <!-- more about b -->\n    <attribute name="b" />\n  </entity>\n</fetch>');
      const [a, b] = elementAt(root, 'entity').children;

      expect(a.comments).toBeUndefined();
      expect(b.comments).toEqual({ before: [' about b ', ' more about b '], after: [], inside: [] });
    });

    it('gives a comment after the last child to the parent, inside', () => {
      const root = read('<fetch>\n  <entity name="account">\n    <attribute name="a" />\n    <!-- last -->\n  </entity>\n</fetch>');

      expect(elementAt(root, 'entity').comments).toEqual({ before: [], after: [], inside: [' last '] });
      expect(elementAt(root, 'entity/attribute').comments).toBeUndefined();
    });

    it('gives a comment in an element without children to that element, inside', () => {
      const root = read('<fetch>\n  <entity name="account">\n    <filter><!-- nothing yet --></filter>\n  </entity>\n</fetch>');

      expect(elementAt(root, 'entity/filter').comments).toEqual({ before: [], after: [], inside: [' nothing yet '] });
    });

    it('keeps a comment in <value> next to the text of the value', () => {
      const root = read('<fetch><entity name="account"><filter><condition attribute="a" operator="in"><value>x<!-- one --></value><value><!-- two -->y</value><value><!-- three --></value></condition></filter></entity></fetch>');
      const values = elementAt(root, 'entity/filter/condition').children;

      expect(values.map(value => value.text)).toEqual(['x', 'y', '']);
      expect(values.map(value => value.comments!.inside)).toEqual([[' one '], [' two '], [' three ']]);
    });

    it('does not let a comment between two texts change the text', () => {
      const root = read('<fetch><entity name="account"><filter><condition attribute="a" operator="eq"><value>a<!-- c -->b</value></condition></filter></entity></fetch>');

      expect(elementAt(root, 'entity/filter/condition/value').text).toBe('ab');
    });

    it('keeps the text of a comment exactly as written, with its line breaks, and does not read it', () => {
      const text = ' <entity name="x" />\n      and "quotes" & &amp; <![CDATA[ ]]>\n   ';
      const root = read(`<fetch>\n  <entity name="account">\n    <!--${text}-->\n    <attribute name="a" />\n  </entity>\n</fetch>`);

      expect(elementAt(root, 'entity/attribute').comments!.before).toEqual([text]);
      expect(elementAt(root, 'entity').children.length).toBe(1);
    });

    it('keeps an empty comment', () => {
      expect(read('<fetch><!----><entity name="account" /></fetch>').children[0].comments!.before).toEqual(['']);
    });

    it('has no comments on elements without any', () => {
      const root = read('<fetch><entity name="account" /></fetch>');

      expect(root.comments).toBeUndefined();
      expect(elementAt(root, 'entity').comments).toBeUndefined();
    });

    it('does not warn about a comment', () => {
      const text = '<!-- a -->\n<fetch>\n  <!-- b -->\n  <entity name="account" /> <!-- c -->\n  <!-- d -->\n</fetch>\n<!-- e -->';

      expect(readFetchXml(stateOf(text)).diagnostics).toEqual([]);
      expect(lintFetchXml(stateOf(text), false)).toEqual([]);
    });

    it('still refuses a comment between the attributes', () => {
      const { root, diagnostics } = readFetchXml(stateOf('<fetch><entity name="account" <!-- c --> /></fetch>'));

      expect(root).toBeNull();
      expect(diagnostics.some(d => d.severity === 'error')).toBe(true);
    });

    it('still refuses text next to the root, comments or not', () => {
      const { root, diagnostics } = readFetchXml(stateOf('<fetch><entity name="account" /></fetch> text <!-- c -->'));

      expect(root).toBeNull();
      expect(diagnostics.map(d => d.message)).toEqual(['text outside the root element.']);
    });
  });

  describe('what is removed', () => {
    const query = '<fetch><entity name="account" /></fetch>';

    const cases: [string, string, string][] = [
      ['an XML declaration', '<?xml version="1.0" encoding="utf-8"?>', 'The XML declaration "<?xml version="1.0" encoding="utf-8"?>" is removed: only comments are kept.'],
      ['a document type declaration', '<!DOCTYPE fetch>', 'The document type declaration "<!DOCTYPE fetch>" is removed: only comments are kept.'],
      ['a processing instruction', '<?pi data?>', 'The processing instruction "<?pi data?>" is removed: only comments are kept.']
    ];

    for (const [name, text, message] of cases) {
      it(`is told for ${name}, on its place in the text`, () => {
        const source = `${text}\n${query}`;
        const { root, diagnostics } = readFetchXml(stateOf(source));

        expect(root).not.toBeNull();
        expect(diagnostics.length).toBe(1);
        expect(diagnostics[0]).toEqual(expect.objectContaining({ message, severity: 'warning', ignoredText: true }));
        expect(source.slice(diagnostics[0].from, diagnostics[0].to)).toBe(text);
      });
    }

    it('is told for a processing instruction inside the query, not for the comment next to it', () => {
      const source = '<fetch>\n  <!-- c -->\n  <?pi?>\n  <entity name="account" />\n</fetch>';
      const { diagnostics } = readFetchXml(stateOf(source));

      expect(diagnostics.map(d => d.message)).toEqual(['The processing instruction "<?pi?>" is removed: only comments are kept.']);
    });

    it('is a warning in the linter, with Skip validation on and off', () => {
      for (const skip of [false, true]) {
        const found = lintFetchXml(stateOf(`<?xml version="1.0"?>\n${query}`), skip);

        expect(found.length).toBe(1);
        expect(found[0].severity).toBe('warning');
      }
    });
  });

  describe('Parse and the render', () => {
    let parseService: XmlParseService;
    let nodeTreeService: NodeTreeService;
    let notifications: MockedObject<NotificationService>;
    let view: EditorView;

    function parse(text: string) {
      view?.destroy();
      view = new EditorView({ state: stateOf(text) });
      return parseService.parseXmlManually(view);
    }

    function rendered(): string {
      tick(50);
      return nodeTreeService.xmlRequest$.value;
    }

    function nodeAt(...tags: string[]): QueryNode {
      return tags.reduce<QueryNode>((found, tag) => {
        for (let node = found.next; node; node = node.next) {
          if (node.parent === found && node.tagName === tag) {
            return node;
          }
        }
        throw new Error(`Node <${tag}> not found`);
      }, nodeTreeService.getNodeTree().value.root);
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
      TestBed.inject(QueryRenderService);
    });

    afterEach(() => view?.destroy());

    const everywhere = [
      '<!-- top -->',
      '<fetch>',
      '  <!-- about the entity -->',
      '  <entity name="account">',
      '    <attribute name="name" /> <!-- same line -->',
      '    <link-entity name="contact" from="x" to="y">',
      '      <!-- empty link -->',
      '    </link-entity>',
      '    <!-- about the filter -->',
      '    <filter>',
      '      <condition attribute="a" operator="in">',
      '        <value>1<!-- in a value --></value>',
      '        <value>2</value> <!-- after a value -->',
      '      </condition>',
      '      <!-- last in the filter -->',
      '    </filter> <!-- after the filter -->',
      '    <!-- last in the entity -->',
      '  </entity>',
      '</fetch>',
      '<!-- after fetch -->',
      '<!-- the end -->'
    ].join('\n');

    it('keeps every comment where it was, and the render of the render is the same text', fakeAsync(() => {
      expect(parse(everywhere).success).toBe(true);
      const first = rendered();

      expect(first).toBe(everywhere);
      expect(notifications.showWarning).not.toHaveBeenCalled();

      parse(first);
      expect(rendered()).toBe(first);
      flush();
    }));

    it('renders an element that has comments inside with an opening and a closing tag', fakeAsync(() => {
      parse('<fetch>\n  <entity name="account">\n    <filter><!-- empty --></filter>\n    <order attribute="name"><!-- by name --></order>\n  </entity>\n</fetch>');

      expect(rendered()).toBe([
        '<fetch>',
        '  <entity name="account">',
        '    <order attribute="name">',
        '      <!-- by name -->',
        '    </order>',
        '    <filter>',
        '      <!-- empty -->',
        '    </filter>',
        '  </entity>',
        '</fetch>'
      ].join('\n'));
      flush();
    }));

    it('does not indent the lines of a comment again', fakeAsync(() => {
      const text = '<fetch>\n  <entity name="account">\n    <!-- one\n  two\n\t\tthree -->\n    <attribute name="a" /> <!-- four\n   five -->\n  </entity>\n</fetch>';
      parse(text);

      expect(rendered()).toBe(text);
      flush();
    }));

    it('writes the comments of unformatted text in the layout of the tree', fakeAsync(() => {
      parse('<fetch>\n<entity name="account">\n<!-- c --><attribute name="a"/>\n</entity>\n</fetch>');

      expect(rendered()).toBe('<fetch>\n  <entity name="account">\n    <!-- c -->\n    <attribute name="a" />\n  </entity>\n</fetch>');
      flush();
    }));

    it('moves the comments with their element when the children are sorted (order, attribute, link-entity, filter)', fakeAsync(() => {
      parse([
        '<fetch>',
        '  <entity name="account">',
        '    <order attribute="name" /> <!-- order after -->',
        '    <!-- order before -->',
        '    <filter />',
        '    <!-- attribute before -->',
        '    <attribute name="a" />',
        '  </entity>',
        '</fetch>'
      ].join('\n'));

      expect(rendered()).toBe([
        '<fetch>',
        '  <entity name="account">',
        '    <order attribute="name" /> <!-- order after -->',
        '    <!-- attribute before -->',
        '    <attribute name="a" />',
        '    <!-- order before -->',
        '    <filter />',
        '  </entity>',
        '</fetch>'
      ].join('\n'));
      flush();
    }));

    it('keeps the comments of a node on the node', fakeAsync(() => {
      parse(everywhere);

      expect(nodeAt('entity').comments).toEqual({ before: [' about the entity '], after: [], inside: [' last in the entity '] });
      expect(nodeAt('entity', 'attribute').comments!.after).toEqual([' same line ']);
      expect(nodeTreeService.getNodeTree().value.root.comments).toEqual({ before: [' top '], after: [' after fetch ', ' the end '], inside: [] });
      flush();
    }));

    it('tells that a declaration was removed, once', fakeAsync(() => {
      const result = parse('<?xml version="1.0"?>\n<!-- kept -->\n<fetch><entity name="account" /></fetch>');

      expect(result.success).toBe(true);
      expect(rendered()).toBe('<!-- kept -->\n<fetch>\n  <entity name="account" />\n</fetch>');
      expect(notifications.showWarning).toHaveBeenCalledExactlyOnceWith(
        'Parsed with a warning. The XML declaration "<?xml version="1.0"?>" is removed: only comments are kept.');
      flush();
    }));

    it('replaces the comments of the old query with the comments of the new one', fakeAsync(() => {
      parse('<fetch><!-- old --><entity name="account" /></fetch>');
      parse('<fetch><entity name="account" /></fetch>');

      expect(rendered()).toBe('<fetch>\n  <entity name="account" />\n</fetch>');
      flush();
    }));
  });
});

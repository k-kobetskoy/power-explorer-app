import { TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { XmlParseService } from './xml-parse.service';
import { ParsedElement, readFetchXml } from './fetch-xml-reader';
import { escapeCommentText, unescapeCommentText } from './turned-off-comment';
import { NodeTreeService } from '../node-tree.service';
import { QueryRenderService } from '../query-render.service';
import { QueryHistoryService, HISTORY_SETTLE_MS } from '../query-history.service';
import { buildColumnPlan } from '../result-table/column-plan';
import { findNodeWarnings } from '../query-warnings';
import { sanitizeForTransmission } from '../fetch-xml-request';
import { entityNameProblem } from '../attribute-services/validators/attributes/column-owner';
import { activeNodes } from '../../models/active-nodes';
import { LinkAttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { QueryNode } from '../../models/query-node';
import { NotificationService } from 'src/app/services/notification.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';

const stateOf = (text: string) => EditorState.create({ doc: text, extensions: [xml()] });

function elementAt(root: ParsedElement, path = ''): ParsedElement {
  return path.split('/').filter(Boolean).reduce((element, tag) => element.children.find(child => child.tagName === tag), root)!;
}

describe('Turned-off nodes (PER-177)', () => {
  describe('the escape of a comment', () => {
    it('writes -- so that a comment can hold it, and reads it back', () => {
      for (const text of ['a--b', '---', '----x', '<!-- note -->', 'a-&#45;b', '&#45;', '&amp;#45;', '&amp;amp;#45;--']) {
        const escaped = escapeCommentText(text);

        expect(escaped).not.toContain('--');
        expect(unescapeCommentText(escaped)).toBe(text);
      }
    });

    it('undoes one level at a time', () => {
      const inner = escapeCommentText('<value>a--b</value>');
      const outer = escapeCommentText(`<!-- off: ${inner} -->`);

      expect(outer).not.toContain('--');
      expect(unescapeCommentText(outer)).toBe(`<!-- off: ${inner} -->`);
    });
  });

  describe('the reader', () => {
    function read(text: string) {
      return readFetchXml(stateOf(text));
    }

    it('reads an off comment with one element as that element, turned off', () => {
      const { root, diagnostics } = read('<fetch>\n  <entity name="account">\n    <!-- off: <attribute name="revenue" /> -->\n    <attribute name="name" />\n  </entity>\n</fetch>');

      expect(diagnostics).toEqual([]);
      const [revenue, name] = elementAt(root!, 'entity').children;
      expect(revenue.disabled).toBe(true);
      expect(revenue.attributes).toEqual([{ name: 'name', value: 'revenue' }]);
      expect(name.disabled).toBeUndefined();
    });

    it('reads the marker after any white space, and a body on several lines', () => {
      const { root } = read('<fetch>\n  <entity name="account">\n    <!--off:\n      <filter type="or">\n        <condition attribute="a" operator="eq" value="1" />\n      </filter>\n    -->\n  </entity>\n</fetch>');
      const filter = elementAt(root!, 'entity/filter');

      expect(filter.disabled).toBe(true);
      expect(filter.children.length).toBe(1);
      expect(filter.children[0].disabled).toBeUndefined();
    });

    it('keeps the comments around a turned-off element as its own', () => {
      const { root } = read('<fetch>\n  <entity name="account">\n    <!-- before -->\n    <!-- off: <attribute name="a" /> --> <!-- after -->\n  </entity>\n</fetch>');

      expect(elementAt(root!, 'entity/attribute').comments).toEqual({ before: [' before '], after: [' after '], inside: [] });
    });

    it('reads a turned-off element inside a turned-off element', () => {
      const body = escapeCommentText('<filter>\n  <!-- off: <condition attribute="a" operator="eq" value="1--2" /> -->\n</filter>');
      const { root, diagnostics } = read(`<fetch>\n  <entity name="account">\n    <!-- off:\n${body}\n    -->\n  </entity>\n</fetch>`);

      expect(diagnostics).toEqual([]);
      const filter = elementAt(root!, 'entity/filter');
      expect(filter.disabled).toBe(true);
      expect(filter.children[0].disabled).toBe(true);
      expect(filter.children[0].attributes.find(attribute => attribute.name === 'value')!.value).toBe('1--2');
    });

    it('leaves a comment that only starts with the marker as a plain comment', () => {
      const texts = [
        '<!-- off: this is slow -->',
        '<!-- off: <attribute name="a" /> <attribute name="b" /> -->',
        '<!-- off: <attribute name="a" -->',
        '<!-- off: <nothing /> -->',
        '<!-- off: -->',
        '<!-- off: <attribute name="a" /> and text -->'
      ];

      for (const text of texts) {
        const { root, diagnostics } = read(`<fetch>\n  <entity name="account">\n    ${text}\n    <attribute name="x" />\n  </entity>\n</fetch>`);

        expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
        expect(elementAt(root!, 'entity').children.length).toBe(1);
        expect(elementAt(root!, 'entity/attribute').comments!.before).toEqual([text.replace(/^<!--/, '').replace(/-->$/, '')]);
      }
    });

    it('does not turn off the fetch, the entity or a value', () => {
      const { root } = read('<fetch>\n  <!-- off: <entity name="account" /> -->\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="in">\n        <!-- off: <value>1</value> -->\n        <value>2</value>\n      </condition>\n    </filter>\n  </entity>\n</fetch>');

      expect(root!.children.length).toBe(1);
      expect(elementAt(root!, 'entity').comments!.before).toEqual([' off: <entity name="account" /> ']);
      const values = elementAt(root!, 'entity/filter/condition').children;
      expect(values.length).toBe(1);
      expect(values[0].comments!.before).toEqual([' off: <value>1</value> ']);
    });

    it('reports what is wrong inside a turned-off element on its comment', () => {
      const text = '<fetch>\n  <entity name="account">\n    <!-- off: <attribute nme="a" /> -->\n  </entity>\n</fetch>';
      const { root, diagnostics } = read(text);

      expect(root).toBeNull();
      expect(diagnostics.length).toBe(1);
      expect(diagnostics[0].message).toContain('unknown attribute nme');
      expect(text.slice(diagnostics[0].from, diagnostics[0].to)).toBe('<!-- off: <attribute nme="a" /> -->');
    });

    it('checks the place of a turned-off element', () => {
      const { diagnostics } = read('<fetch>\n  <entity name="account">\n    <filter>\n      <!-- off: <attribute name="a" /> -->\n    </filter>\n  </entity>\n</fetch>');

      expect(diagnostics.map(d => d.message)).toEqual(['<attribute> is not allowed inside <filter>.']);
    });
  });

  describe('Parse and the render', () => {
    let parseService: XmlParseService;
    let tree: NodeTreeService;
    let view: EditorView;

    function parse(text: string) {
      view?.destroy();
      view = new EditorView({ state: stateOf(text) });
      return parseService.parseXmlManually(view);
    }

    const root = () => tree.getNodeTree().value.root;

    function rendered(): string {
      tick(50);
      return tree.xmlRequest$.value;
    }

    function nodeAt(...tags: string[]): QueryNode {
      return tags.reduce<QueryNode>((found, tag) => {
        for (let node = found.next; node; node = node.next) {
          if (node.parent === found && node.tagName === tag) {
            return node;
          }
        }
        throw new Error(`Node <${tag}> not found`);
      }, root());
    }

    beforeEach(() => {
      const notifications = {
        showError: vi.fn().mockName('NotificationService.showError'),
        showSuccess: vi.fn().mockName('NotificationService.showSuccess'),
        showInfo: vi.fn().mockName('NotificationService.showInfo'),
        showWarning: vi.fn().mockName('NotificationService.showWarning')
      };
      TestBed.configureTestingModule({
        providers: [...provideQueryBuilderTesting(), { provide: NotificationService, useValue: notifications }, { provide: HISTORY_SETTLE_MS, useValue: 0 }]
      });
      parseService = TestBed.inject(XmlParseService);
      tree = TestBed.inject(NodeTreeService);
      TestBed.inject(QueryRenderService);
    });

    afterEach(() => view?.destroy());

    const query = [
      '<fetch>',
      '  <entity name="account">',
      '    <attribute name="name" />',
      '    <!-- off: <attribute name="revenue" /> -->',
      '    <!-- about the link -->',
      '    <!-- off:',
      '      <link-entity name="contact" from="parentcustomerid" to="accountid" alias="c">',
      '        <attribute name="lastname" />',
      '        <!-&#45; off: <attribute name="firstname" /> -&#45;> <!-&#45; first name -&#45;>',
      '        <!-&#45; a note -&#45;>',
      '      </link-entity>',
      '    --> <!-- after the link -->',
      '    <filter type="or">',
      '      <!-- off: <condition attribute="name" operator="like" value="a-&#45;b%" /> -->',
      '      <condition attribute="statecode" operator="eq" value="0" />',
      '    </filter>',
      '  </entity>',
      '</fetch>'
    ].join('\n');

    it('turns the elements off in the tree', fakeAsync(() => {
      expect(parse(query).success).toBe(true);

      expect(nodeAt('entity', 'attribute').disabled).toBeUndefined();
      expect(nodeAt('entity', 'attribute').next!.disabled).toBe(true);
      const link = nodeAt('entity', 'link-entity');
      expect(link.disabled).toBe(true);
      expect(link.next!.disabled).toBeUndefined();
      expect(link.next!.next!.disabled).toBe(true);
      expect(nodeAt('entity', 'filter').next!.disabled).toBe(true);
      flush();
    }));

    it('writes them back as they were, and the render of the render is the same text', fakeAsync(() => {
      parse(query);
      const first = rendered();

      expect(first).toBe(query);

      parse(first);
      expect(rendered()).toBe(query);
      flush();
    }));

    it('writes a turned-off node on one line, or on several when it has children or comments inside', fakeAsync(() => {
      parse('<fetch>\n  <entity name="account">\n    <filter><!-- off: <condition attribute="a" operator="null" /> --></filter>\n    <order attribute="name"><!-- note --></order>\n  </entity>\n</fetch>');
      const [filter] = [nodeAt('entity', 'filter')];
      tree.setDisabled(filter.next!, true);
      tree.setDisabled(nodeAt('entity', 'order'), true);

      expect(rendered()).toContain('<!-- off: <condition attribute="a" operator="null" /> -->');
      expect(rendered()).toContain('<!-- off:\n      <order attribute="name">\n        <!-&#45; note -&#45;>\n      </order>\n    -->');
      flush();
    }));

    it('escapes -- in a turned-off node, also in a comment inside it', fakeAsync(() => {
      parse('<fetch>\n  <entity name="account">\n    <attribute name="a">\n      <!-- one--two -->\n    </attribute>\n  </entity>\n</fetch>');
      tree.setDisabled(nodeAt('entity', 'attribute'), true);
      const text = rendered();

      expect(text).toBe('<fetch>\n  <entity name="account">\n    <!-- off:\n      <attribute name="a">\n        <!-&#45; one-&#45;two -&#45;>\n      </attribute>\n    -->\n  </entity>\n</fetch>');

      parse(text);
      expect(rendered()).toBe(text);
      expect(nodeAt('entity', 'attribute').comments!.inside).toEqual([' one--two ']);
      flush();
    }));

    it('keeps a plain comment next to a turned-off node, above it and after it', fakeAsync(() => {
      const text = '<fetch>\n  <entity name="account">\n    <!-- above -->\n    <!-- off: <attribute name="a" /> --> <!-- after -->\n  </entity>\n</fetch>';
      parse(text);

      expect(rendered()).toBe(text);
      flush();
    }));

    it('leaves a comment that holds an element but has no marker a plain comment', fakeAsync(() => {
      const text = '<fetch>\n  <entity name="account">\n    <!-- <attribute name="a" /> -->\n    <attribute name="b" />\n  </entity>\n</fetch>';
      parse(text);

      expect(nodeAt('entity', 'attribute').disabled).toBeUndefined();
      expect(rendered()).toBe(text);
      flush();
    }));

    it('is turned on again by Parse of the text without the marker', fakeAsync(() => {
      parse(query);
      parse(query.replace('<!-- off: <attribute name="revenue" /> -->', '<attribute name="revenue" />'));

      expect(nodeAt('entity', 'attribute').next!.disabled).toBeUndefined();
      expect(rendered()).toContain('    <attribute name="revenue" />');
      flush();
    }));

    describe('the query without them', () => {
      it('is what the executor sends', fakeAsync(() => {
        parse(query);

        const sent = sanitizeForTransmission(rendered());

        expect(sent).not.toContain('revenue');
        expect(sent).not.toContain('contact');
        expect(sent).not.toContain('like');
        expect(sent).toContain('statecode');
        flush();
      }));

      it('gives no result columns and no warnings, and leaves them out of the walk', fakeAsync(() => {
        parse('<fetch>\n  <entity name="account">\n    <attribute name="name" />\n    <attribute name="name" />\n    <!-- off: <attribute name="revenue" /> -->\n    <!-- off:\n      <link-entity name="contact" from="a" to="b" alias="c">\n        <attribute name="lastname" />\n      </link-entity>\n    -->\n  </entity>\n</fetch>');

        expect([...activeNodes(root())].map(node => node.tagName)).toEqual(['fetch', 'entity', 'attribute', 'attribute']);
        expect(buildColumnPlan(root()).entities.length).toBe(1);
        expect(buildColumnPlan(root()).entities[0].attributes.map(attribute => attribute.name)).toEqual(['name', 'name']);
        // Only the two plain attributes can be told to repeat
        expect([...findNodeWarnings(root()).keys()].length).toBe(2);
        flush();
      }));

      it('does not count the names of a turned-off attribute as taken', fakeAsync(() => {
        parse('<fetch>\n  <entity name="account">\n    <attribute name="name" />\n    <!-- off: <attribute name="name" /> -->\n  </entity>\n</fetch>');

        expect(findNodeWarnings(root()).size).toBe(0);
        flush();
      }));

      it('does not let the errors of a turned-off node keep the query from running', fakeAsync(() => {
        parse('<fetch>\n  <entity name="account" />\n</fetch>');
        const entity = nodeAt('entity');
        let valid!: boolean;
        tree.validationResult$.subscribe(result => valid = result.isValid);
        tick(50);
        expect(valid).toBe(true);
        tree.addNode(QueryNodeData.Attribute.NodeName, entity);
        flushMicrotasks();
        tick(50);
        expect(valid).toBe(false);

        tree.setDisabled(entity.next!, true);
        tick(50);

        expect(valid).toBe(true);
        tree.setDisabled(entity.next!, false);
        tick(50);
        expect(valid).toBe(false);
        flush();
      }));

      it('says so when an entityname names a link that is turned off', fakeAsync(() => {
        parse('<fetch>\n  <entity name="account">\n    <!-- off: <link-entity name="contact" from="a" to="b" alias="c" /> -->\n    <filter>\n      <condition entityname="c" attribute="a" operator="null" />\n      <condition entityname="d" attribute="a" operator="null" />\n    </filter>\n  </entity>\n</fetch>');
        const [named, unknown] = [nodeAt('entity', 'filter').next, nodeAt('entity', 'filter').next!.next];

        expect(entityNameProblem(named!, 'c')).toBe(`The link-entity 'c' is turned off. Turn it on, or clear Entity.`);
        expect(entityNameProblem(unknown!, 'd')).toBe(`No link-entity with alias or name 'd'.`);
        flush();
      }));
    });

    describe('in the tree', () => {
      it('is turned off and on by the tree, and the fetch, the entity and a value cannot be', fakeAsync(() => {
        parse('<fetch>\n  <entity name="account">\n    <filter>\n      <condition attribute="a" operator="in">\n        <value>1</value>\n      </condition>\n    </filter>\n  </entity>\n</fetch>');
        const filter = nodeAt('entity', 'filter');

        tree.setDisabled(root(), true);
        tree.setDisabled(nodeAt('entity'), true);
        tree.setDisabled(filter.next!.next!, true);
        expect([root().disabled, nodeAt('entity').disabled, filter.next!.next!.disabled]).toEqual([undefined, undefined, undefined]);

        tree.setDisabled(filter, true);
        expect(rendered()).toContain('<!-- off:');
        tree.setDisabled(filter, false);
        expect(rendered()).not.toContain('off');
        flush();
      }));

      it('is a step of its own that can be undone, and the node is the same one after it', fakeAsync(() => {
        const history = TestBed.inject(QueryHistoryService);
        parse('<fetch>\n  <entity name="account">\n    <attribute name="a" />\n  </entity>\n</fetch>');
        const id = nodeAt('entity', 'attribute').id;
        flushMicrotasks();

        tree.setDisabled(nodeAt('entity', 'attribute'), true);
        flushMicrotasks();
        expect(rendered()).toContain('<!-- off: <attribute name="a" /> -->');

        history.undo();
        expect(nodeAt('entity', 'attribute').disabled).toBeUndefined();
        expect(nodeAt('entity', 'attribute').id).toBe(id);

        history.redo();
        expect(nodeAt('entity', 'attribute').disabled).toBe(true);
        expect(rendered()).toContain('<!-- off:');
        flush();
      }));

      it('keeps a column that only a turned-off link has out of the result, and the node on', fakeAsync(() => {
        parse('<fetch>\n  <entity name="account">\n    <link-entity name="contact" from="a" to="b" alias="c">\n      <attribute name="lastname" />\n    </link-entity>\n  </entity>\n</fetch>');
        const link = nodeAt('entity', 'link-entity');
        link.setAttribute(LinkAttributeData.Alias, 'c');
        expect(buildColumnPlan(root()).entities.length).toBe(2);

        tree.setDisabled(link, true);

        expect(buildColumnPlan(root()).entities.length).toBe(1);
        flush();
      }));
    });
  });
});

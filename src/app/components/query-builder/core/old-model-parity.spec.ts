/** The core against the code the app runs today: the same query goes both ways and must come out the same. */
import { TestBed } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { NotificationService } from 'src/app/services/notification.service';
import { AttributeData } from '../models/constants/attribute-data';
import { NODE_TYPES, NodeTag, findNodeTypeByLabel } from '../models/node-types';
import { QueryNode } from '../models/query-node';
import { NodeSnapshot } from '../models/query-snapshot';
import { NodeSpan } from '../models/rendered-xml';
import { ROUND_TRIP_CASES } from '../parity/cases/round-trip.cases';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { renderFetchXmlWithSpans } from '../services/query-render.service';
import { snapshotOfNode } from '../services/query-snapshot-reader';
import { QueryTreeBuilderService } from '../services/query-tree-builder.service';
import { SkipValidationService } from '../services/skip-validation.service';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { IdSource, ModelNode, createNode } from './model-node';
import { ParseOptions, ParseResult, parse, parseState } from './parse';
import { render } from './render';
import { indexOf } from './tree-index';
import { duplicate, insert, move, remove, setDisabled, wrap } from './tree-operations';

const ids = (): IdSource => {
  let last = 0;
  return () => `new-${++last}`;
};

/** The old tree as a model tree with the same ids, exactly as it is: nothing is sorted on the way. */
function fromSnapshot(snapshot: NodeSnapshot): ModelNode {
  return {
    id: snapshot.id,
    tag: findNodeTypeByLabel(snapshot.nodeName)!.tag,
    attributes: snapshot.attributes,
    children: snapshot.children.map(fromSnapshot),
    ...(snapshot.comments && { comments: snapshot.comments }),
    ...(snapshot.disabled && { disabled: true as const })
  };
}

interface Shape {
  tag: NodeTag;
  attributes: ModelNode['attributes'];
  comments: ModelNode['comments'];
  disabled: boolean;
  children: Shape[];
}

const withoutIds = (node: ModelNode): Shape => ({
  tag: node.tag,
  attributes: node.attributes,
  comments: node.comments,
  disabled: !!node.disabled,
  children: node.children.map(withoutIds)
});

function treeOf(result: ParseResult): ModelNode {
  if ('errors' in result) {
    throw new Error(result.errors.map(error => error.message).join('\n'));
  }
  return result.tree;
}

const nested = `<fetch>
  <entity name="account">
    <all-attributes />
    <link-entity name="contact" from="contactid" to="primarycontactid" alias="c">
      <attribute name="fullname" />
      <!-- off: <attribute name="lastname" /> -->
      <link-entity name="task" from="regardingobjectid" to="contactid">
        <order attribute="subject" />
      </link-entity>
    </link-entity>
    <filter>
      <condition attribute="name" operator="in">
        <value>a</value>
        <value />
        <value><!-- only a comment --></value>
        <value>b<!-- after the text --></value>
      </condition>
      <condition attribute="name" operator="null" />
      <link-entity name="lead" from="parentaccountid" to="accountid" link-type="any">
        <filter>
          <condition attribute="subject" operator="null" />
        </filter>
      </link-entity>
    </filter>
  </entity>
</fetch>`;

const QUERIES: [string, string][] = [
  ...ROUND_TRIP_CASES.flatMap(({ name, xml: text, expected }): [string, string][] =>
    expected ? [[name, text], [`${name} (as rendered)`, expected]] : [[name, text]]),
  ...[50, 200, 1000].map((size): [string, string] => [`${size} nodes`, generateFetchXml(size).text]),
  ['every place of a link, of a value and of a comment', nested],
  ['comments before, after and inside every kind of element', `<!-- 1 --> <!-- 2 -->
<fetch><!-- 3 -->
  <!-- 4 --> <entity name="account"> <!-- 5 -->
    <all-attributes><!-- 6 --></all-attributes> <!-- 7 --> <!-- 8 -->
    <order attribute="name"><!-- 9 --></order><!-- 10 -->
    <attribute name="name" /><!-- 11 -->
    <link-entity name="contact" from="contactid" to="primarycontactid"><!-- 12 --></link-entity>
    <filter><condition attribute="name" operator="eq" value="a"><!-- 13 --></condition><!-- 14 --></filter> <!-- 15 -->
    <!-- 16 -->
  </entity> <!-- 17 -->
</fetch> <!-- 18 -->
<!-- 19 -->`],
  ['turned-off nodes with their own comments, nested three deep', `<fetch>
  <entity name="account">
    <!-- before --> <!-- off: <attribute name="name" /> --> <!-- after -->
    <!-- off:
      <link-entity name="contact" from="contactid" to="primarycontactid">
        <!-&#45; off:
          <filter>
            <!-&amp;#45; off: <condition attribute="name" operator="eq" value="a-&amp;#45;b" /> -&amp;#45;>
          </filter>
        -&#45;>
      </link-entity>
    -->
    <!-- off: <all-attributes /> -->
  </entity>
</fetch>`],
  ['CRLF line breaks in the text and in comments', '<fetch>\r\n  <!--\r\n two\r\n lines\r\n -->\r\n  <entity name="account">\r\n'
    + '    <!-- off:\r\n      <filter>\r\n        <condition attribute="name" operator="null" />\r\n      </filter>\r\n    -->\r\n'
    + '    <filter><condition attribute="name" operator="in"><value>a\r\nb</value></condition></filter>\r\n  </entity>\r\n</fetch>'],
  ['special characters', `<fetch>
  <entity name="account">
    <filter>
      <condition attribute="name" operator="eq" value="&amp; &lt; &gt; &quot; &apos; &#9;&#10;&#13; &#x1F680; --" />
      <condition attribute="name" operator="in">
        <value>&amp; &lt; &gt; " ' &#13; &#10; -- ]]&gt;</value>
        <value><![CDATA[ <x> & -- ]]></value>
      </condition>
    </filter>
  </entity>
</fetch>`],
  ['children and attributes out of order', `<fetch page="1" top="5">
  <entity alias="a" name="account">
    <filter><link-entity to="accountid" from="regardingobjectid" name="task" link-type="any" /><filter /><condition value="1" operator="eq" attribute="name" /></filter>
    <link-entity name="contact" from="contactid" to="primarycontactid" />
    <attribute alias="n" name="name" />
    <order descending="true" attribute="name" />
    <all-attributes />
  </entity>
</fetch>`],
];

describe('Core against the old model', () => {
  let parseService: XmlParseService;
  let tree: NodeTreeService;
  let warnings: string[];
  let shownErrors: string[];

  beforeEach(() => {
    warnings = [];
    shownErrors = [];
    TestBed.configureTestingModule({
      providers: [
        ...provideQueryBuilderTesting(),
        {
          provide: NotificationService,
          useValue: { showError: (text: string) => shownErrors.push(text), showWarning: (text: string) => warnings.push(text), showSuccess: () => undefined }
        }
      ]
    });
    parseService = TestBed.inject(XmlParseService);
    tree = TestBed.inject(NodeTreeService);
  });

  const editorOf = (text: string): EditorView => new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
  const oldRoot = (): QueryNode => tree.getNodeTree().value.root;
  const oldTree = (): ModelNode => fromSnapshot(snapshotOfNode(oldRoot()));

  function oldParse(text: string) {
    const view = editorOf(text);
    const result = parseService.parseXmlManually(view);
    view.destroy();
    return result;
  }

  const options = (extra: Partial<ParseOptions> = {}): ParseOptions => ({ newId: ids(), ...extra });

  /** The places by node id, in the order of the nodes. */
  const placesById = (root: ModelNode, spans: ReadonlyMap<string, NodeSpan>) =>
    indexOf(root).nodes.map(node => [node.id, spans.get(node.id)]);

  function expectSameRender(): void {
    const old = renderFetchXmlWithSpans(oldRoot());
    const model = oldTree();
    const rendered = render(model);

    expect(rendered.text).toBe(old.text);
    expect(rendered.spans.size).toBe(old.spans.size);
    expect(placesById(model, rendered.spans))
      .toEqual(placesById(model, new Map([...old.spans].map(([node, span]) => [node.id, span]))));
  }

  describe('parse and render', () => {
    for (const [name, text] of QUERIES) {
      it(`gives the same tree, text and places for ${name}`, () => {
        expect(oldParse(text).errors).toEqual([]);
        const parsed = treeOf(parse(text, options()));

        expect(withoutIds(parsed)).toEqual(withoutIds(oldTree()));
        expectSameRender();
        expect(render(parsed).text).toBe(renderFetchXmlWithSpans(oldRoot()).text);
      });
    }

    it('has nodes turned off three deep in the set', () => {
      const query = QUERIES.find(([name]) => name.includes('three deep'))![1];
      const depth = (node: ModelNode): number => (node.disabled ? 1 : 0) + Math.max(0, ...node.children.map(depth));

      expect(depth(treeOf(parse(query, options())))).toBe(3);
    });

    it('renders CRLF comments of a tree,as they can only come from a snapshot, the same way', () => {
      oldParse(nested);
      const snapshot = snapshotOfNode(oldRoot());
      const crlf = (node: NodeSnapshot): NodeSnapshot => ({
        ...node,
        comments: { before: [' a\r\n b '], after: node.nodeName === 'Fetch' ? [] : [' c\r d '], inside: [' e\r\n\r\n f '] },
        children: node.children.map(crlf)
      });
      tree.replaceNodeTree(TestBed.inject(QueryTreeBuilderService).build(crlf(snapshot)));

      expectSameRender();
    });

    it('reads the editor state it is given', () => {
      const state = EditorState.create({ doc: nested, extensions: [xml()] });

      expect(treeOf(parseState(state, options()))).toEqual(treeOf(parse(nested, options())));
    });
  });

  describe('a text Parse refuses', () => {
    const refused = [
      '',
      ' \n ',
      '<!-- only a comment -->',
      '<fetch>',
      '<fetch><entity name="account"></fetch>',
      '<fetch><entity name="account /></fetch>',
      '<query />',
      '<entity name="account" />',
      '<fetch><entity name="account"><value /></entity></fetch>',
      '<fetch><entity name="a" /><entity name="b" /></fetch>',
      '<fetch top="1" top="2" />',
      '<fetch colour="red" />',
      'text <fetch />',
      '<fetch /><fetch />',
      '<fetch><entity name="&nbsp;" /></fetch>'
    ];

    for (const text of refused) {
      it(`gives the reasons of the old Parse for ${JSON.stringify(text)}`, () => {
        const old = oldParse(text);
        const result = parse(text, options());
        const state = EditorState.create({ doc: text });

        expect('errors' in result).toBe(true);
        const errors = 'errors' in result ? result.errors : [];
        expect(errors.map(error => error.global ? error.message : `Line ${state.doc.lineAt(error.from).number}: ${error.message}`))
          .toEqual(old.errors);
        expect(errors.find(error => !error.global)?.from).toBe(old.errorPosition);
      });
    }

    it('keeps an unknown attribute, with a warning, when told to', () => {
      const text = '<fetch colour="red"><entity name="account" /></fetch>';
      TestBed.inject(SkipValidationService).set(true);
      expect(oldParse(text).errors).toEqual([]);

      const result = parse(text, options({ unknownAttributes: 'warning' }));

      expect(withoutIds(treeOf(result))).toEqual(withoutIds(oldTree()));
      expect('warnings' in result && result.warnings.map(warning => warning.message)).toEqual(['unknown attribute colour on <fetch>.']);
    });
  });

  it('returns the ignored text the old Parse tells the user about', () => {
    const text = '<?xml version="1.0"?><fetch><entity name="account">stray</entity></fetch>';
    oldParse(text);
    const result = parse(text, options());
    const ignored = 'warnings' in result ? result.warnings.filter(warning => warning.ignoredText).map(warning => warning.message) : [];

    expect(ignored.length).toBe(2);
    expect(warnings).toEqual([`Parsed with a warning. ${ignored[0]} (and 1 more)`]);
  });

  describe('operations', () => {
    const find = (id: string): QueryNode => [...tree.getNodeTree().value].find(node => node.id === id)!;

    /** Every node of the query, each on a freshly parsed tree: the old operation and the new one give the same. */
    function forEveryNode(oldOperation: (node: QueryNode) => unknown, newOperation: (root: ModelNode, id: string) => ModelNode, sameIds = true) {
      oldParse(nested);
      const size = indexOf(oldTree()).nodes.length;
      let changed = 0;

      for (let position = 1; position < size; position++) {
        oldParse(nested);
        const before = oldTree();
        const node = indexOf(before).nodes[position];
        oldOperation(find(node.id));
        const after = newOperation(before, node.id);

        if (sameIds) {
          expect(after, `node ${position}, <${node.tag}>`).toEqual(oldTree());
        } else {
          expect(withoutIds(after), `node ${position}, <${node.tag}>`).toEqual(withoutIds(oldTree()));
        }
        changed += after === before ? 0 : 1;
      }

      expect(changed).toBeGreaterThan(0);
    }

    it('removes a node like removeNode', () => {
      forEveryNode(node => tree.removeNode(node), (root, id) => remove(root, [id]));
    });

    it('removes several nodes like removeNodes', () => {
      oldParse(nested);
      const before = oldTree();
      const picked = indexOf(before).nodes.filter((_, position) => position > 1 && position % 3 === 0).map(node => node.id);
      tree.removeNodes(picked.map(find));

      expect(remove(before, picked)).toEqual(oldTree());
    });

    for (const offset of [-1, 1] as const) {
      it(`moves a node by ${offset} like moveNode`, () => {
        forEveryNode(node => tree.moveNode(node, offset), (root, id) => move(root, id, offset));
      });
    }

    it('duplicates a node like duplicateNode', () => {
      forEveryNode(node => tree.duplicateNode(node), (root, id) => duplicate(root, id, ids()), false);
    });

    for (const disabled of [true, false]) {
      it(`turns a node ${disabled ? 'off' : 'on'} like setDisabled`, () => {
        if (disabled) {
          forEveryNode(node => tree.setDisabled(node, true), (root, id) => setDisabled(root, id, true));
        } else {
          forEveryNode(node => tree.setDisabled(node, false), (root, id) => setDisabled(root, id, false));
        }
      });
    }

    it('inserts every kind of child under every kind of parent like addNode', () => {
      const newId = ids();
      const content = (tag: NodeTag, parent: NodeTag): ModelNode => {
        const attributes = tag === 'condition' ? [{ name: 'operator', value: 'eq' }]
          : tag === 'link-entity' && parent === 'filter' ? [{ name: 'link-type', value: 'any' }]
          : [];
        const children = tag === 'filter' ? [content('condition', 'filter')] : [];
        return createNode(newId(), tag, { attributes, children });
      };

      oldParse(nested);
      const parents = indexOf(oldTree()).nodes.map(node => node.tag);
      let inserted = 0;

      parents.forEach((parentTag, position) => {
        for (const tag of NODE_TYPES[parentTag].children.filter(child => child !== 'entity' && child !== 'value')) {
          oldParse(nested);
          const before = oldTree();
          const parent = indexOf(before).nodes[position];
          tree.addNode(NODE_TYPES[tag].label, find(parent.id));

          expect(withoutIds(insert(before, parent.id, content(tag, parentTag))), `<${tag}> under node ${position}, <${parentTag}>`)
            .toEqual(withoutIds(oldTree()));
          inserted++;
        }
      });

      expect(inserted).toBeGreaterThan(20);
    });

    it('inserts a value like addValueNode', () => {
      oldParse(nested);
      const before = oldTree();
      const condition = indexOf(before).nodes.find(node => node.tag === 'condition')!;
      tree.addValueNode(find(condition.id), 'z');
      const value = createNode('v', 'value', { attributes: [{ name: 'valuenodeinnertext', value: 'z' }] });

      expect(withoutIds(insert(before, condition.id, value))).toEqual(withoutIds(oldTree()));
    });

    it('wraps a link like insertLinkAbove', () => {
      oldParse(nested);
      const links = indexOf(oldTree()).nodes.filter(node => node.tag === 'link-entity').length;
      expect(links).toBeGreaterThan(2);

      for (let position = 0; position < links; position++) {
        oldParse(nested);
        const before = oldTree();
        const link = indexOf(before).nodes.filter(node => node.tag === 'link-entity')[position];
        tree.insertLinkAbove(find(link.id), [[AttributeData.Link.Entity, 'pair'], [AttributeData.Link.Intersect, 'true']]);
        const wrapper = createNode('w', 'link-entity', { attributes: [{ name: 'name', value: 'pair' }, { name: 'intersect', value: 'true' }] });

        expect(withoutIds(wrap(before, link.id, wrapper))).toEqual(withoutIds(oldTree()));
      }
    });
  });
});

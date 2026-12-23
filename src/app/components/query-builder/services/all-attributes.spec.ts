import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { NodeTreeService } from './node-tree.service';
import { QueryNode } from '../models/query-node';
import { XmlParseService } from './xml-parsing-services/xml-parse.service';
import { findWarnings, warningMessages } from '../core/warnings';
import { buildColumnPlan } from './result-table/column-plan';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { modelOf, queryText } from './query-model-testing';

describe('<all-attributes/>', () => {
  let nodeTreeService: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTreeService = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => view?.destroy());

  const root = () => nodeTreeService.getNodeTree().value.root;

  function parse(text: string): QueryNode {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    return root();
  }

  const all = () => {
    const result: QueryNode[] = [];
    for (let node = root().next; node; node = node.next) {
      if (node.tagName === 'all-attributes') result.push(node);
    }
    return result;
  };

  it('survives a round trip under an entity and a nested link-entity', fakeAsync(() => {
    const text = [
      '<fetch>',
      '  <entity name="account">',
      '    <all-attributes />',
      '    <link-entity name="contact" from="parentcustomerid" to="accountid" link-type="inner">',
      '      <all-attributes />',
      '      <link-entity name="task" from="regardingobjectid" to="contactid" link-type="inner">',
      '        <all-attributes />',
      '      </link-entity>',
      '    </link-entity>',
      '  </entity>',
      '</fetch>',
    ].join('\n');
    parse(text);
    expect(all().length).toBe(3);
    tick(50);
    expect(queryText()).toBe(text);
    flush();
  }));

  it('is rendered before the attributes', fakeAsync(() => {
    parse('<fetch><entity name="account"><attribute name="name" /><all-attributes /></entity></fetch>');
    tick(50);
    expect(queryText()).toBe([
      '<fetch>',
      '  <entity name="account">',
      '    <all-attributes />',
      '    <attribute name="name" />',
      '  </entity>',
      '</fetch>',
    ].join('\n'));
    flush();
  }));

  it('can be added to an entity and a link-entity, and removed', fakeAsync(() => {
    parse('<fetch><entity name="account"><link-entity name="contact" from="a" to="b" /></entity></fetch>');
    const entity = root().next;
    const link = entity!.next;
    expect(entity!.actions).toContain('All Attributes');
    expect(link!.actions).toContain('All Attributes');

    nodeTreeService.addNode('All Attributes', entity);
    nodeTreeService.addNode('All Attributes', link);
    expect(all().map(node => node.parent)).toEqual([entity, link]);

    nodeTreeService.removeNode(all()[0]);
    expect(all().length).toBe(1);
    flush();
  }));

  describe('column plan', () => {
    it('asks for all columns, also next to explicit attributes', fakeAsync(() => {
      const plan = buildColumnPlan(modelOf(parse(`<fetch><entity name="account"><all-attributes /><attribute name="name" />
        <link-entity name="contact" from="a" to="b"><all-attributes /></link-entity></entity></fetch>`)));
      expect(plan.entities.map(entity => entity.allAttributes)).toEqual([true, true]);
      flush();
    }));

    it('keeps explicit attributes only when there is no all-attributes', fakeAsync(() => {
      const plan = buildColumnPlan(modelOf(parse('<fetch><entity name="account"><attribute name="name" /></entity></fetch>')));
      expect(plan.entities[0].allAttributes).toBe(false);
      flush();
    }));

    it('does not ask for all columns in an aggregate query', fakeAsync(() => {
      const plan = buildColumnPlan(modelOf(parse('<fetch aggregate="true"><entity name="account"><all-attributes /></entity></fetch>')));
      expect(plan.entities[0].allAttributes).toBe(false);
      flush();
    }));
  });

  describe('warnings', () => {
    const messagesOf = (root: QueryNode) => warningMessages(findWarnings(modelOf(root)));

    it('flags both of two in one entity', fakeAsync(() => {
      const warnings = messagesOf(parse('<fetch><entity name="account"><all-attributes /><all-attributes /></entity></fetch>'));
      expect(all().map(node => warnings.has(node.id))).toEqual([true, true]);
      flush();
    }));

    it('flags one next to an attribute in a plain query', fakeAsync(() => {
      const warnings = messagesOf(parse('<fetch><entity name="account"><all-attributes /><attribute name="name" /></entity></fetch>'));
      expect(warnings.get(all()[0].id)!.length).toBe(1);
      expect(warnings.get(all()[0].id)![0]).toContain('redundant');
      flush();
    }));

    it('flags one in an aggregate query', fakeAsync(() => {
      const warnings = messagesOf(parse('<fetch aggregate="true"><entity name="account"><all-attributes /></entity></fetch>'));
      expect(warnings.get(all()[0].id)![0]).toContain('aggregate');
      flush();
    }));

    it('does not flag a lone one, nor one per entity', fakeAsync(() => {
      const warnings = messagesOf(parse(`<fetch><entity name="account"><all-attributes />
        <link-entity name="contact" from="a" to="b"><all-attributes /></link-entity></entity></fetch>`));
      expect(warnings.size).toBe(0);
      flush();
    }));
  });
});

import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { AttributeData } from '../models/constants/attribute-data';
import { XmlParseService } from './xml-parsing-services/xml-parse.service';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { errorDetailsOfNode, errorsOfNode } from './query-checks-testing';
import { findWarnings, warningMessages } from '../core/warnings';
import { modelOf } from './query-model-testing';
import { TestNode, TestQuery, testQuery } from './query-testing';

const NO_AGGREGATE_ROLE = 'Choose Group by or a function. Every attribute of an aggregate query needs one.';
const TWO_AGGREGATE_ROLES = 'Use either Group by or a function, not both.';

describe('Aggregate query rules (PER-66)', () => {
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let view: EditorView;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = testQuery();
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => view?.destroy());

  const root = () => nodeTree.root;

  function parse(text: string): TestNode {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    return root();
  }

  const attributes = () => {
    const result: TestNode[] = [];
    for (let node = root().next; node; node = node.next) {
      if (node.tagName === 'attribute') result.push(node);
    }
    return result;
  };

  const fieldsOf = (node: TestNode) => errorDetailsOfNode(node).map(({ field, afterLeave }) => ({ field, afterLeave }));

  const query = (attribute: string, fetch = 'aggregate="true"') =>
    `<fetch ${fetch}><entity name="account">${attribute}</entity></fetch>`;

  describe('the role of an attribute', () => {
    it('asks for Group by or a function, after the user leaves the field', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" />'));

      expect(errorsOfNode(attributes()[0])).toEqual([NO_AGGREGATE_ROLE]);
      expect(fieldsOf(attributes()[0])).toEqual([{ field: 'aggregate', afterLeave: true }]);
      flush();
    }));

    it('accepts a function, with 1 as well as true for Group by', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" groupby="1" /><attribute name="revenue" alias="r" aggregate="sum" />'));

      attributes().forEach(node => expect(errorsOfNode(node)).toEqual([]));
      flush();
    }));

    it('rejects both, at once', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" groupby="true" aggregate="count" />'));

      expect(errorsOfNode(attributes()[0])).toEqual([TWO_AGGREGATE_ROLES]);
      expect(fieldsOf(attributes()[0])).toEqual([{ field: 'aggregate', afterLeave: false }]);
      flush();
    }));

    it('takes groupby and aggregate that are "false" or "0" for no attribute, as the render does', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" groupby="false" /><attribute name="city" alias="c" groupby="0" aggregate="count" />'
        + '<attribute name="fax" alias="f" aggregate="false" />'));

      expect(errorsOfNode(attributes()[0])).toEqual([NO_AGGREGATE_ROLE]);
      expect(errorsOfNode(attributes()[1])).toEqual([]);
      expect(errorsOfNode(attributes()[2])).toEqual([NO_AGGREGATE_ROLE]);
      flush();
    }));

    it('says nothing in a query without Aggregate, where the role is an error of its own', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" />', ''));

      expect(errorsOfNode(attributes()[0])).toEqual([]);
      flush();
    }));

    it('takes empty values, as a cleared field leaves them, for no attribute: no "required" errors, one for the role', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" groupby="true" />'));
      const node = attributes()[0];

      node.setAttribute(AttributeData.Attribute.GroupBy, '');
      expect(errorsOfNode(node)).toEqual([NO_AGGREGATE_ROLE]);

      node.setAttribute(AttributeData.Attribute.Aggregate, '');
      expect(errorsOfNode(node)).toEqual([NO_AGGREGATE_ROLE]);

      node.setAttribute(AttributeData.Attribute.Aggregate, 'sum');
      expect(errorsOfNode(node)).toEqual([]);
      flush();
    }));

    it('follows Aggregate on the Fetch node', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" />'));
      const node = attributes()[0];
      expect(errorsOfNode(node)).not.toEqual([]);

      root().setAttribute(AttributeData.Root.Aggregate, 'false');
      expect(errorsOfNode(node)).toEqual([]);

      root().setAttribute(AttributeData.Root.Aggregate, 'true');
      expect(errorsOfNode(node)).not.toEqual([]);
      flush();
    }));

    it('keeps the error of a function on a query without Aggregate', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" aggregate="count" />', ''));

      expect(errorsOfNode(attributes()[0])).toEqual(['Turn on Aggregate on the Fetch node to use an aggregate function']);
      flush();
    }));
  });

  describe('warnings that belong to a field', () => {
    const warningsOf = (text: string) => {
      parse(text);
      return findWarnings(modelOf());
    };

    it('says Date grouping does nothing without Group by', fakeAsync(() => {
      const warnings = warningsOf(query('<attribute name="createdon" alias="d" aggregate="count" dategrouping="month" />'));

      expect(warnings.get(attributes()[0].id)).toEqual([{ message: 'Date grouping may have no effect without Group by.', field: 'dategrouping' }]);
      flush();
    }));

    it('says Distinct does nothing without countcolumn', fakeAsync(() => {
      const warnings = warningsOf(query('<attribute name="name" alias="n" aggregate="count" distinct="true" />'));

      expect(warnings.get(attributes()[0].id)).toEqual([{ message: 'Distinct may have no effect without Count values (countcolumn).', field: 'distinct' }]);
      flush();
    }));

    it('says a time zone does nothing without Date grouping', fakeAsync(() => {
      const warnings = warningsOf(query('<attribute name="name" alias="n" groupby="true" usertimezone="false" />'));

      expect(warnings.get(attributes()[0].id)).toEqual([{ message: 'Time zone may have no effect without Date grouping.', field: 'usertimezone' }]);
      flush();
    }));

    it('has nothing to say about the partners being there', fakeAsync(() => {
      const warnings = warningsOf(query(
        '<attribute name="createdon" alias="d" groupby="true" dategrouping="month" usertimezone="false" />' +
        '<attribute name="name" alias="n" aggregate="countcolumn" distinct="true" />'));

      expect(warnings.size).toBe(0);
      flush();
    }));

    it('treats a false Distinct as no Distinct', fakeAsync(() => {
      expect(warningsOf(query('<attribute name="name" alias="n" aggregate="count" distinct="false" />')).size).toBe(0);
      flush();
    }));

    it('leaves a query without Aggregate to the errors of its attributes', fakeAsync(() => {
      expect(warningsOf(query('<attribute name="createdon" alias="d" dategrouping="month" />', '')).size).toBe(0);
      flush();
    }));

    it('reaches the tree as the same messages', fakeAsync(() => {
      parse(query('<attribute name="createdon" alias="d" aggregate="count" dategrouping="month" />'));

      expect(warningMessages(findWarnings(modelOf())).get(attributes()[0].id)).toEqual(['Date grouping may have no effect without Group by.']);
      flush();
    }));
  });
});

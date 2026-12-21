import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNode } from '../models/query-node';
import { NodeTreeService } from './node-tree.service';
import { XmlParseService } from './xml-parsing-services/xml-parse.service';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { ValidationResult } from './validation.service';
import { findNodeWarnings, findQueryWarnings } from './query-warnings';
import { NO_AGGREGATE_ROLE, TWO_AGGREGATE_ROLES } from './attribute-services/validators/nodes/attribute-node-aggregate-role-validator.service';

describe('Aggregate query rules (PER-66)', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => view?.destroy());

  const root = () => nodeTree.getNodeTree().value.root;

  function parse(text: string): QueryNode {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    return root();
  }

  const attributes = () => {
    const result: QueryNode[] = [];
    for (let node = root().next; node; node = node.next) {
      if (node.tagName === 'attribute') result.push(node);
    }
    return result;
  };

  function resultOf(node: QueryNode): ValidationResult {
    let result!: ValidationResult;
    node.validationResult$.subscribe(value => result = value).unsubscribe();
    return result;
  }

  const query = (attribute: string, fetch = 'aggregate="true"') =>
    `<fetch ${fetch}><entity name="account">${attribute}</entity></fetch>`;

  describe('the role of an attribute', () => {
    it('asks for Group by or a function, after the user leaves the field', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" />'));

      const result = resultOf(attributes()[0]);
      expect(result.errors).toEqual([NO_AGGREGATE_ROLE]);
      expect(result.targets).toEqual([{ field: 'aggregate', afterLeave: true }]);
      flush();
    }));

    it('accepts a function, with 1 as well as true for Group by', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" groupby="1" /><attribute name="revenue" alias="r" aggregate="sum" />'));

      attributes().forEach(node => expect(resultOf(node).isValid).toBe(true));
      flush();
    }));

    it('rejects both, at once', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" groupby="true" aggregate="count" />'));

      const result = resultOf(attributes()[0]);
      expect(result.errors).toEqual([TWO_AGGREGATE_ROLES]);
      expect(result.targets).toEqual([{ field: 'aggregate' }]);
      flush();
    }));

    it('takes groupby="false" and "0" alone for no role, and with a function for both (Dataverse rejects it)', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" groupby="false" /><attribute name="city" alias="c" groupby="0" aggregate="count" />'));

      expect(resultOf(attributes()[0]).errors).toEqual([NO_AGGREGATE_ROLE]);
      expect(resultOf(attributes()[1]).errors).toEqual([TWO_AGGREGATE_ROLES]);
      flush();
    }));

    it('says nothing in a query without Aggregate, where the role is an error of its own', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" />', ''));

      expect(resultOf(attributes()[0]).isValid).toBe(true);
      flush();
    }));

    it('takes empty values, as a cleared field leaves them, for no attribute: no "required" errors, one for the role', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" groupby="true" />'));
      const node = attributes()[0];

      node.setAttribute(AttributeData.Attribute.GroupBy, '');
      expect(resultOf(node).errors).toEqual([NO_AGGREGATE_ROLE]);

      node.setAttribute(AttributeData.Attribute.Aggregate, '');
      expect(resultOf(node).errors).toEqual([NO_AGGREGATE_ROLE]);

      node.setAttribute(AttributeData.Attribute.Aggregate, 'sum');
      expect(resultOf(node).isValid).toBe(true);
      flush();
    }));

    it('follows Aggregate on the Fetch node', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" />'));
      const node = attributes()[0];
      expect(resultOf(node).isValid).toBe(false);

      root().setAttribute(AttributeData.Root.Aggregate, 'false');
      expect(resultOf(node).isValid).toBe(true);

      root().setAttribute(AttributeData.Root.Aggregate, 'true');
      expect(resultOf(node).isValid).toBe(false);
      flush();
    }));

    it('keeps the error of a function on a query without Aggregate', fakeAsync(() => {
      parse(query('<attribute name="name" alias="n" aggregate="count" />', ''));

      expect(resultOf(attributes()[0]).errors).toEqual(['Turn on Aggregate on the Fetch node to use an aggregate function']);
      flush();
    }));
  });

  describe('warnings that belong to a field', () => {
    const warningsOf = (text: string) => {
      parse(text);
      return findNodeWarnings(root());
    };

    it('says Date grouping does nothing without Group by', fakeAsync(() => {
      const warnings = warningsOf(query('<attribute name="createdon" alias="d" aggregate="count" dategrouping="month" />'));

      expect(warnings.get(attributes()[0])).toEqual([{ message: 'Date grouping may have no effect without Group by.', field: 'dategrouping' }]);
      flush();
    }));

    it('says Distinct does nothing without countcolumn', fakeAsync(() => {
      const warnings = warningsOf(query('<attribute name="name" alias="n" aggregate="count" distinct="true" />'));

      expect(warnings.get(attributes()[0])).toEqual([{ message: 'Distinct may have no effect without Count values (countcolumn).', field: 'distinct' }]);
      flush();
    }));

    it('says a time zone does nothing without Date grouping', fakeAsync(() => {
      const warnings = warningsOf(query('<attribute name="name" alias="n" groupby="true" usertimezone="false" />'));

      expect(warnings.get(attributes()[0])).toEqual([{ message: 'Time zone may have no effect without Date grouping.', field: 'usertimezone' }]);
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

      expect(findQueryWarnings(root()).get(attributes()[0])).toEqual(['Date grouping may have no effect without Group by.']);
      flush();
    }));
  });
});

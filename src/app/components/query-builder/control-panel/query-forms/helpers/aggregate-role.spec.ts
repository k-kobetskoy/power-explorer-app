import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { labelOf } from '../../../core/node-label';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { Command } from '../../../core/command';
import { setAggregateRole, setDateGrouping, setDistinct, setTimeZone } from '../../../core/field-commands';
import { QueryStore } from '../../../store/query-store';
import { isGrouped, roleOf, roleText, suggestAlias, timeZoneOf } from './aggregate-role';
import { findAggregateMismatches as mismatchesOf, firstMismatch, mismatchText } from '../../../services/aggregate-aliases';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';

const findAggregateMismatches = (root: TestNode) => mismatchesOf(root.model);

describe('Aggregate role of an attribute (PER-66)', () => {
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let view: EditorView;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = testQuery();
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => view?.destroy());

  function parse(text: string): TestNode[] {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    return nodeTree.nodes();
  }

  const attributes = () => nodeTree.nodes().filter(node => node.tagName === 'attribute');
  const orders = () => nodeTree.nodes().filter(node => node.tagName === 'order');
  const root = () => nodeTree.root;
  const label = (node: TestNode): string => labelOf(node.model).text;
  const parts = (node: TestNode) => labelOf(node.model).parts;
  const dispatch = (command: Command) => TestBed.inject(QueryStore).dispatch(command);

  describe('the control value of Use as', () => {
    it('is the function, Group by, both, or empty', () => {
      expect(roleOf('', '')).toBe('');
      expect(roleOf('sum', '')).toBe('sum');
      expect(roleOf('', 'true')).toBe('groupby');
      expect(roleOf('', '1')).toBe('groupby');
      expect(roleOf('', 'false')).toBe('');
      expect(roleOf('count', 'true')).toBe('groupby+count');
    });

    it('takes a false value for no function and no Group by', () => {
      expect(roleOf('false', '')).toBe('');
      expect(roleOf('0', 'true')).toBe('groupby');
      expect(roleOf('sum', 'false')).toBe('sum');
      expect(roleOf('sum', '0')).toBe('sum');
    });

    it('is written as the spec says, and an unknown function as it is', () => {
      expect(roleText('groupby')).toBe('Group by');
      expect(roleText('count')).toBe('Count rows (count)');
      expect(roleText('countcolumn')).toBe('Count values (countcolumn)');
      expect(roleText('groupby+sum')).toBe('Group by + Sum (sum)');
      expect(roleText('median')).toBe('median');
      expect(isGrouped('groupby+sum')).toBe(true);
    });

    it('reads usertimezone: only false and 0 are UTC', () => {
      expect(timeZoneOf('')).toBe('default');
      expect(timeZoneOf('true')).toBe('default');
      expect(timeZoneOf('false')).toBe('utc');
      expect(timeZoneOf('0')).toBe('utc');
    });
  });

  describe('changing the role', () => {
    const open = (attribute: string) => {
      parse(`<fetch aggregate="true"><entity name="account">${attribute}</entity></fetch>`);
      return attributes()[0];
    };
    const names = (node: TestNode) => node.attributes.map(attribute => attribute.name);

    it('keeps only the chosen role: a function replaces Group by, and the date settings of Group by go with it', fakeAsync(() => {
      const node = open('<attribute name="createdon" alias="d" groupby="true" dategrouping="month" usertimezone="false" />');

      dispatch(setAggregateRole(node.id, 'sum'));

      expect(names(node)).toEqual(['name', 'alias', 'aggregate']);
      expect(node.value('aggregate')).toBe('sum');
      flush();
    }));

    it('keeps the date settings when Group by replaces a function, and drops Distinct', fakeAsync(() => {
      const node = open('<attribute name="createdon" alias="d" aggregate="countcolumn" distinct="true" />');

      dispatch(setAggregateRole(node.id, 'groupby'));

      expect(names(node)).toEqual(['name', 'alias', 'groupby']);
      flush();
    }));

    it('keeps Distinct only for countcolumn', fakeAsync(() => {
      const node = open('<attribute name="name" alias="n" aggregate="countcolumn" distinct="true" />');

      dispatch(setAggregateRole(node.id, 'count'));
      expect(names(node)).toEqual(['name', 'alias', 'aggregate']);

      dispatch(setDistinct(node.id, true));
      dispatch(setAggregateRole(node.id, 'countcolumn'));
      expect(node.value('distinct')).toBe('true');

      dispatch(setAggregateRole(node.id, 'sum'));
      expect(node.value('distinct')).toBeUndefined();
      flush();
    }));

    it('removes the attributes when the role is none, so no empty value is left behind', fakeAsync(() => {
      const node = open('<attribute name="name" alias="n" aggregate="count" />');

      dispatch(setAggregateRole(node.id, ''));

      expect(names(node)).toEqual(['name', 'alias']);
      flush();
    }));

    it('leaves both roles of an opened node alone until the user picks one', fakeAsync(() => {
      const node = open('<attribute name="name" alias="n" groupby="true" aggregate="count" />');

      expect(names(node)).toEqual(['name', 'alias', 'aggregate', 'groupby']);
      expect(roleOf(node.value('aggregate')!, node.value('groupby')!)).toBe('groupby+count');

      dispatch(setAggregateRole(node.id, 'count'));
      expect(names(node)).toEqual(['name', 'alias', 'aggregate']);
      flush();
    }));

    it('opens and parses without changing the XML', fakeAsync(() => {
      const text = '<attribute name="name" alias="n" groupby="true" aggregate="count" dategrouping="month" usertimezone="true" distinct="true" />';
      const node = open(text);

      expect(names(node)).toEqual(['name', 'alias', 'aggregate', 'groupby', 'distinct', 'usertimezone', 'dategrouping']);
      flush();
    }));

    it('None for Date grouping takes the time zone with it; UTC writes false and the user zone removes it', fakeAsync(() => {
      const node = open('<attribute name="createdon" alias="d" groupby="true" />');

      dispatch(setDateGrouping(node.id, 'month'));
      dispatch(setTimeZone(node.id, true));
      expect(node.value('usertimezone')).toBe('false');

      dispatch(setTimeZone(node.id, false));
      expect(node.value('usertimezone')).toBeUndefined();

      dispatch(setTimeZone(node.id, true));
      dispatch(setDateGrouping(node.id, ''));
      expect(names(node)).toEqual(['name', 'alias', 'groupby']);
      flush();
    }));
  });

  describe('the suggested alias', () => {
    const suggestions = (text: string) => {
      parse(`<fetch aggregate="true"><entity name="account">${text}</entity></fetch>`);
      const { tree } = TestBed.inject(QueryStore).state;
      return attributes().map(node => suggestAlias(tree, node.id));
    };

    it('is the column and the role', fakeAsync(() => {
      expect(suggestions(
        '<attribute name="revenue" aggregate="sum" />' +
        '<attribute name="createdon" groupby="true" dategrouping="fiscal-period" />' +
        '<attribute name="industrycode" groupby="true" />' +
        '<attribute name="accountid" aggregate="countcolumn" distinct="true" />' +
        '<attribute name="name" aggregate="count" />'))
        .toEqual(['revenue_sum', 'createdon_fiscal_period', 'industrycode_group', 'accountid_distinct', 'name_count']);
      flush();
    }));

    it('needs a column and a role', fakeAsync(() => {
      expect(suggestions('<attribute aggregate="sum" /><attribute name="revenue" />')).toEqual([null, null]);
      flush();
    }));

    it('adds _2, _3 when the name is taken, ignoring case, by an alias or by a column', fakeAsync(() => {
      expect(suggestions(
        '<attribute name="revenue" aggregate="sum" />' +
        '<attribute name="revenue" alias="Revenue_Sum" aggregate="sum" />' +
        '<attribute name="x" alias="revenue_sum_2" />'))
        .toEqual(['revenue_sum_3', 'revenue_sum', null]);
      flush();
    }));
  });

  describe('the label in the tree', () => {
    const labels = (text: string) => {
      parse(`<fetch aggregate="true"><entity name="account">${text}</entity></fetch>`);
      return attributes().map(label);
    };

    it('puts the role after the column and the alias last', fakeAsync(() => {
      expect(labels(
        '<attribute name="revenue" alias="revenue_sum" aggregate="sum" />' +
        '<attribute name="createdon" alias="created_month" groupby="true" dategrouping="month" />' +
        '<attribute name="industrycode" alias="industry" groupby="true" />' +
        '<attribute name="accountid" alias="accounts" aggregate="countcolumn" distinct="true" />'))
        .toEqual([
          'revenue · sum (revenue_sum)',
          'createdon · by month (created_month)',
          'industrycode · grouped (industry)',
          'accountid · countcolumn distinct (accounts)'
        ]);
      flush();
    }));

    it('names the fiscal groupings in words and marks UTC', fakeAsync(() => {
      expect(labels('<attribute name="createdon" alias="c" groupby="true" dategrouping="fiscal-period" usertimezone="false" />'))
        .toEqual(['createdon · by fiscal period UTC (c)']);
      flush();
    }));

    it('keeps the plain label of an attribute without a role', fakeAsync(() => {
      expect(labels('<attribute name="name" /><attribute name="city" alias="town" />')).toEqual(['name', 'city (town)']);
      flush();
    }));

    it('shows an alias order without brackets, and c.alias under an entity', fakeAsync(() => {
      parse('<fetch aggregate="true"><entity name="account"><attribute name="name" alias="n" groupby="true" />' +
        '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><attribute name="lastname" alias="ln" groupby="true" /></link-entity>' +
        '<order alias="n" descending="true" /><order entityname="c" alias="ln" /></entity></fetch>');

      expect(orders().map(label)).toEqual(['n Desc', 'c.ln']);
      flush();
    }));

    it('cuts the label into the column, the muted role and the alias', fakeAsync(() => {
      parse(`<fetch aggregate="true"><entity name="account"><attribute name="revenue" alias="revenue_sum" aggregate="sum" /><attribute name="city" alias="town" /></entity></fetch>`);

      expect(parts(attributes()[0])).toEqual([{ text: 'revenue' }, { text: ' · sum', kind: 'muted' }, { text: ' (revenue_sum)' }]);
      expect(parts(attributes()[1])).toEqual([{ text: 'city' }, { text: ' (town)' }]);
      flush();
    }));

    it('cuts c.lastname into the entity and the rest', fakeAsync(() => {
      parse('<fetch><entity name="account"><link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" />' +
        '<order entityname="c" attribute="lastname" descending="true" /></entity></fetch>');

      expect(parts(orders()[0])).toEqual([{ text: 'c', kind: 'owner' }, { text: '.lastname Desc', kind: 'rest' }]);
      flush();
    }));

    it('keeps c.lastname for a column of an ordinary query', fakeAsync(() => {
      parse('<fetch><entity name="account"><link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" />' +
        '<order entityname="c" attribute="lastname" descending="true" /></entity></fetch>');

      expect(orders().map(label)).toEqual(['c.lastname Desc']);
      flush();
    }));

    it('says Aggregate on the Fetch node', fakeAsync(() => {
      parse('<fetch aggregate="true"><entity name="account" /></fetch>');

      expect(label(root())).toBe('Aggregate');
      flush();
    }));
  });

  describe('the card on the Fetch form', () => {
    it('counts what needs a role or an alias when Aggregate is on, with the words in the right number, and goes to the first in tree order', fakeAsync(() => {
      parse('<fetch aggregate="true"><entity name="account"><attribute name="a" alias="a" /><attribute name="b" alias="b" groupby="true" />' +
        '<attribute name="c" alias="c" /><order attribute="a" /></entity></fetch>');

      const mismatches = findAggregateMismatches(root());
      expect(mismatchText(mismatches)).toBe('2\u00A0attributes need Group by or a function. 1\u00A0order needs an alias.');
      // The tree keeps the orders of an entity before its attributes
      expect(firstMismatch(mismatches)!.node.id).toBe(orders()[0].id);
      expect(firstMismatch(mismatches)!.focusId).toBe('order-alias');
      flush();
    }));

    it('counts what still has a role or an alias when Aggregate is off', fakeAsync(() => {
      parse('<fetch><entity name="account"><attribute name="a" alias="a" aggregate="sum" /><attribute name="b" alias="b" /><order alias="a" /><order alias="b" /></entity></fetch>');

      const mismatches = findAggregateMismatches(root());
      expect(mismatchText(mismatches)).toBe('1\u00A0attribute still uses Group by or a function. 2\u00A0orders still use an alias.');
      flush();
    }));

    it('does not count a false function as a role', fakeAsync(() => {
      parse('<fetch><entity name="account"><attribute name="a" aggregate="false" /><attribute name="b" aggregate="0" /></entity></fetch>');
      expect(mismatchText(findAggregateMismatches(root()))).toBe('');

      parse('<fetch aggregate="true"><entity name="account"><attribute name="a" alias="a" aggregate="false" /></entity></fetch>');
      expect(mismatchText(findAggregateMismatches(root()))).toBe('1\u00A0attribute needs Group by or a function.');
      flush();
    }));

    it('leaves out a part with nothing to fix, and the whole text when both are empty', fakeAsync(() => {
      parse('<fetch aggregate="true"><entity name="account"><attribute name="a" alias="a" groupby="true" /><order attribute="a" /></entity></fetch>');
      expect(mismatchText(findAggregateMismatches(root()))).toBe('1\u00A0order needs an alias.');

      parse('<fetch aggregate="true"><entity name="account"><attribute name="a" alias="a" groupby="true" /><order alias="a" /></entity></fetch>');
      expect(mismatchText(findAggregateMismatches(root()))).toBe('');
      expect(firstMismatch(findAggregateMismatches(root()))).toBeNull();
      flush();
    }));

    it('goes to the order field to change: the alias when Aggregate is on, the column when it is off', fakeAsync(() => {
      parse('<fetch aggregate="true"><entity name="account"><order attribute="a" /></entity></fetch>');
      expect(firstMismatch(findAggregateMismatches(root()))!.focusId).toBe('order-alias');

      parse('<fetch><entity name="account"><order alias="a" /></entity></fetch>');
      expect(firstMismatch(findAggregateMismatches(root()))!.focusId).toBe('order-attribute');
      flush();
    }));
  });
});

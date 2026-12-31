import { ModelNode, createNode } from '../core/model-node';
import { CONDITION_OPERATORS, OperatorDefinition } from '../models/constants/condition-operators';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { NODE_TAGS, NODE_TYPES, NodeTag } from '../models/node-types';
import { COLUMNS, CONTEXT, codeText, reasonsOf, treeOf } from './code-format-testing';
import { CodeContext } from './code-format';
import { CONDITION_OPERATOR_NAMES } from './condition-operator-names';
import { HARMLESS_ATTRIBUTES, QUERY_EXPRESSION_FORMAT } from './query-expression';

const convert = (xml: string, context: CodeContext = CONTEXT) => QUERY_EXPRESSION_FORMAT.convert(treeOf(xml), context);
const code = (xml: string): string => codeText(convert(xml));
const reasons = (xml: string): string[] => reasonsOf(convert(xml));

const account = (content: string, fetch = ''): string => `<fetch${fetch}><entity name="account">${content}</entity></fetch>`;
const where = (condition: string): string => account(`<attribute name="name"/><filter>${condition}</filter>`);
const contactLink = (content = '', more = ''): string =>
  `<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"${more}>${content}</link-entity>`;

/** `Microsoft.Xrm.Sdk.Query.ConditionOperator` of Microsoft.PowerPlatform.Dataverse.Client 1.2.27. */
const SDK_OPERATORS = ('Equal NotEqual GreaterThan LessThan GreaterEqual LessEqual Like NotLike In NotIn Between NotBetween '
  + 'Null NotNull Yesterday Today Tomorrow Last7Days Next7Days LastWeek ThisWeek NextWeek LastMonth ThisMonth NextMonth On '
  + 'OnOrBefore OnOrAfter LastYear ThisYear NextYear LastXHours NextXHours LastXDays NextXDays LastXWeeks NextXWeeks '
  + 'LastXMonths NextXMonths LastXYears NextXYears EqualUserId NotEqualUserId EqualBusinessId NotEqualBusinessId ChildOf '
  + 'Mask NotMask MasksSelect Contains DoesNotContain EqualUserLanguage NotOn OlderThanXMonths BeginsWith DoesNotBeginWith '
  + 'EndsWith DoesNotEndWith ThisFiscalYear ThisFiscalPeriod NextFiscalYear NextFiscalPeriod LastFiscalYear LastFiscalPeriod '
  + 'LastXFiscalYears LastXFiscalPeriods NextXFiscalYears NextXFiscalPeriods InFiscalYear InFiscalPeriod '
  + 'InFiscalPeriodAndYear InOrBeforeFiscalPeriodAndYear InOrAfterFiscalPeriodAndYear EqualUserTeams EqualUserOrUserTeams '
  + 'Under NotUnder UnderOrEqual Above AboveOrEqual EqualUserOrUserHierarchy EqualUserOrUserHierarchyAndTeams '
  + 'OlderThanXYears OlderThanXWeeks OlderThanXDays OlderThanXHours OlderThanXMinutes ContainValues DoesNotContainValues '
  + 'EqualRoleBusinessId').split(' ');

/** A condition with this operator that has the values it takes, on a column it is offered for. */
function conditionOf(definition: OperatorDefinition): string {
  const column = COLUMNS.find(candidate => candidate.attributeType === definition.types[0])
    ?? COLUMNS.find(candidate => candidate.attributeType === AttributeType.DATE_TIME)!;
  const sample: Partial<Record<string, string>> = {
    [AttributeType.UNIQUE_IDENTIFIER]: '00000000-0000-0000-0000-000000000001',
    [AttributeType.DATE_TIME]: '2026-01-31',
    [AttributeType.STRING]: 'a',
    [AttributeType.MEMO]: 'a'
  };
  const value = definition.operand === 'day' ? '2026-01-31'
    : definition.operand === 'fiscalYear' ? '2026' : definition.operand !== 'column' ? '2' : sample[column.attributeType] ?? '1';
  const head = `<condition attribute="${column.logicalName}" operator="${definition.value}"`;
  switch (definition.values) {
    case 'none': return `${head}/>`;
    case 'one': return `${head} value="${value}"/>`;
    default: return `${head}><value>${value}</value><value>${value}</value></condition>`;
  }
}

describe('C# QueryExpression', () => {
  it('writes a query with columns, filters, orders and a link', () => {
    const xml = '<fetch top="5" distinct="true" no-lock="true"><entity name="account">'
      + '<attribute name="name"/><attribute name="revenue" alias="money"/>'
      + '<order attribute="name" descending="true"/>'
      + '<filter type="or"><condition attribute="statecode" operator="eq" value="0"/>'
      + '<filter><condition attribute="name" operator="like" value="A%"/></filter></filter>'
      + contactLink('<attribute name="fullname"/><order attribute="fullname"/>', ' link-type="outer"')
      + '</entity></fetch>';

    expect(code(xml)).toBe([
      'var query = new QueryExpression("account")',
      '{',
      '    Distinct = true,',
      '    TopCount = 5,',
      '    ColumnSet = new ColumnSet("name")',
      '    {',
      '        AttributeExpressions =',
      '        {',
      '            new XrmAttributeExpression("revenue", XrmAggregateType.None, "money"),',
      '        }',
      '    }',
      '};',
      'query.AddOrder("name", OrderType.Descending);',
      '',
      'query.Criteria.FilterOperator = LogicalOperator.Or;',
      'query.Criteria.AddCondition("statecode", ConditionOperator.Equal, 0);',
      '',
      'var filter = query.Criteria.AddFilter(LogicalOperator.And);',
      'filter.AddCondition("name", ConditionOperator.Like, "A%");',
      '',
      'var c = query.AddLink("contact", "accountid", "parentcustomerid", JoinOperator.LeftOuter);',
      'c.EntityAlias = "c";',
      'c.Columns = new ColumnSet("fullname");',
      'c.Orders.Add(new OrderExpression("fullname", OrderType.Ascending));',
      '',
      'var result = service.RetrieveMultiple(query);'
    ].join('\n'));
  });

  describe('columns', () => {
    it.each([
      ['no attributes', '', 'ColumnSet = new ColumnSet(true)'],
      ['all attributes', '<all-attributes/>', 'ColumnSet = new ColumnSet(true)'],
      ['a link without columns', contactLink(), 'ColumnSet = new ColumnSet(true)'],
      ['a link with all attributes', contactLink('<all-attributes/>'), 'ColumnSet = new ColumnSet(true)']
    ])('takes every column for %s', (_, content, expected) => {
      expect(code(account(content))).toContain(expected);
    });

    it('takes the primary key only when a link names a column and the entity none, as Dataverse does', () => {
      const text = code(account(contactLink('<attribute name="fullname"/>')));

      expect(text).not.toContain('query.ColumnSet');
      expect(text).not.toContain('ColumnSet(true)');
      expect(text).toContain('c.Columns = new ColumnSet("fullname");');
    });

    it('gives a link without attributes no columns', () => {
      expect(code(account(contactLink()))).not.toContain('c.Columns');
    });
  });

  it.each([
    ['a text', 'name', 'eq', 'x', '"x"'],
    ['a choice', 'industrycode', 'eq', '4', '4'],
    ['a status', 'statuscode', 'ne', '2', '2'],
    ['a lookup', 'parentaccountid', 'eq', '{00000000-0000-0000-0000-00000000000A}', 'new Guid("00000000-0000-0000-0000-00000000000a")'],
    ['a Yes/No', 'donotemail', 'eq', '1', 'true'],
    ['a whole number', 'numberofemployees', 'gt', '+007', '7'],
    ['money', 'revenue', 'gt', '-1.50', '-1.50m'],
    ['a decimal without a whole part', 'rate', 'gt', '.5', '0.5m'],
    ['a float', 'latitude', 'lt', '2.5', '2.5d'],
    ['a big integer', 'versionnumber', 'gt', '12', '12L'],
    ['a date, as FetchXML has it', 'createdon', 'on', '2026-01-31', '"2026-01-31"']
  ])('writes %s in the type of the column', (_, column, operator, value, literal) => {
    const text = code(where(`<condition attribute="${column}" operator="${operator}" value="${value}"/>`));

    expect(text.toLowerCase()).toContain(`"${column}", conditionoperator.`);
    expect(text).toContain(`, ${literal});`);
  });

  it('escapes quotes, backslashes, line breaks and control characters of a text, and keeps the rest', () => {
    const value = 'a&quot;b\'c\\d%e$f&#10;g&#13;h&#9;i\u2028 Привіт';

    expect(code(where(`<condition attribute="name" operator="eq" value="${value}"/>`)))
      .toContain('"a\\"b\'c\\\\d%e$f\\ng\\rh\\ti\\u2028 Привіт"');
  });

  it('wraps a list that starts with a Yes/No, so that C# does not read it as the flag to compare columns', () => {
    expect(code(where('<condition attribute="donotemail" operator="in"><value>0</value><value>1</value></condition>')))
      .toContain('ConditionOperator.In, new object[] { false, true });');
  });

  describe('operators', () => {
    it('has a member of the SDK for each operator of FetchXML', () => {
      for (const { value } of CONDITION_OPERATORS) {
        expect(SDK_OPERATORS, value).toContain(CONDITION_OPERATOR_NAMES[value]);
      }
    });

    it.each(CONDITION_OPERATORS.map(definition => [definition.value, definition] as const))('writes %s', (value, definition) => {
      expect(code(where(conditionOf(definition)))).toContain(`ConditionOperator.${CONDITION_OPERATOR_NAMES[value]}`);
    });
  });

  describe('links', () => {
    it('gives LinkFromAttributeName the `to` of FetchXML', () => {
      expect(code(account(contactLink()))).toContain('query.AddLink("contact", "accountid", "parentcustomerid");');
    });

    it('nests a link under its parent', () => {
      const xml = account(contactLink('<link-entity name="systemuser" from="systemuserid" to="ownerid" alias="u"/>'));

      expect(code(xml)).toContain('var u = c.AddLink("systemuser", "ownerid", "systemuserid");');
    });

    it('puts each link of a filter into a filter of its own', () => {
      const link = (alias: string) =>
        `<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="any" alias="${alias}"/>`;
      const text = code(account(`<attribute name="name"/><filter type="or">${link('a')}${link('b')}</filter>`));

      expect(text).toContain('query.Criteria.AnyAllFilterLinkEntity = a;');
      expect(text).toContain('var filter = query.Criteria.AddFilter(LogicalOperator.Or);');
      expect(text).toContain('filter.AnyAllFilterLinkEntity = b;');
      expect(text).toContain('var a = new LinkEntity("account", "contact", "accountid", "parentcustomerid", JoinOperator.Any);');
    });

    it('names a link by its alias in a condition and an order', () => {
      const text = code(account('<attribute name="name"/><filter><condition entityname="c" attribute="name" operator="null"/></filter>'
        + `<order entityname="c" attribute="fullname"/>${contactLink()}`));

      expect(text).toContain('query.Criteria.AddCondition("c", "name", ConditionOperator.Null);');
      expect(text).toContain('query.AddOrder("fullname", OrderType.Ascending, null, "c");');
    });
  });

  describe('paging and order', () => {
    it('pages with PagingInfo', () => {
      expect(code(account('<order attribute="name"/>', ' count="50" page="2" returntotalrecordcount="true" paging-cookie="&lt;c/&gt;"')))
        .toContain('PageInfo = new PagingInfo { PageNumber = 2, Count = 50, ReturnTotalRecordCount = true, PagingCookie = "<c/>" }');
    });

    it('adds the order by the primary key that FetchXML has, when only a part of the rows comes back', () => {
      expect(code(account('', ' top="3"'))).toContain('query.AddOrder("accountid", OrderType.Ascending);');
      expect(code(account(''))).not.toContain('AddOrder');
      expect(code(account('<order attribute="name"/>', ' top="3"'))).not.toContain('"accountid"');
    });
  });

  it('groups and aggregates', () => {
    const xml = account(
      '<attribute name="revenue" aggregate="sum" alias="total"/>'
      + '<attribute name="createdon" groupby="true" dategrouping="month" usertimezone="false" alias="month"/>'
      + '<order alias="total" descending="true"/>', ' aggregate="true"');

    const text = code(xml);
    expect(text).toContain('new XrmAttributeExpression("revenue", XrmAggregateType.Sum, "total"),');
    expect(text).toContain(
      'new XrmAttributeExpression("createdon", XrmAggregateType.None, "month", XrmDateTimeGrouping.Month) { HasGroupBy = true },');
    expect(text).toContain('query.Orders.Add(new OrderExpression("revenue", OrderType.Descending, "total"));');
  });

  it('compares two columns of one table', () => {
    expect(code(where('<condition attribute="name" operator="eq" valueof="description"/>')))
      .toContain('query.Criteria.AddCondition("name", ConditionOperator.Equal, true, "description");');
  });

  it('compares two columns of the table that entityname names, when valueof has no alias (PER-417)', () => {
    const user = '<link-entity name="systemuser" from="systemuserid" to="ownerid" alias="u"/>';
    const cases = [
      ['c', contactLink()],
      ['c', contactLink('', ' link-type="matchfirstrowusingcrossapply"')],
      ['u', contactLink(user, ' link-type="matchfirstrowusingcrossapply"')],
      ['u', contactLink(user, ' link-type="exists"')]
    ];

    for (const [alias, link] of cases) {
      const condition = `<condition entityname="${alias}" attribute="fullname" operator="eq" valueof="firstname"/>`;

      expect(code(account(`<attribute name="name"/><filter>${condition}</filter>${link}`)))
        .toContain(`query.Criteria.AddCondition("${alias}", "fullname", ConditionOperator.Equal, true, "firstname");`);
    }
  });

  describe('reasons', () => {
    it.each([
      ['late materialize', account('', ' latematerialize="true"'), 'Late materialize has no counterpart'],
      ['raw order', account('', ' useraworderby="true"'), 'useraworderby'],
      ['an aggregate limit', account('<attribute name="name" aggregate="count" alias="n"/>', ' aggregate="true" aggregatelimit="10"'), 'aggregatelimit'],
      ['a quick find limit', account('<filter overridequickfindrecordlimitenabled="true"><condition attribute="name" operator="null"/></filter>'), 'quick find'],
      ['distinct count', account('<attribute name="name" aggregate="countcolumn" distinct="true" alias="n"/>', ' aggregate="true"'), 'Distinct count'],
      ['a user time zone', account('<attribute name="name" usertimezone="false"/>'), "attribute 'usertimezone'"],
      ['dates grouped in the zone of the user', account('<attribute name="createdon" groupby="true" dategrouping="day" alias="d"/>', ' aggregate="true"'), 'UTC only'],
      ['columns of two tables', account(`<filter><condition attribute="name" operator="eq" valueof="c.fullname"/></filter>${contactLink()}`), 'different tables'],
      ['a column of a cross apply link from outside it', account('<filter><condition entityname="c" attribute="fullname" operator="eq" valueof="c.firstname"/></filter>'
        + contactLink('', ' link-type="matchfirstrowusingcrossapply"')), 'different tables'],
      ['top with paging', account('', ' top="3" count="5"'), 'Top together with paging'],
      ['all columns and an alias', account('<all-attributes/><attribute name="name" alias="n"/>'), 'alias'],
      ['an unknown column', where('<condition attribute="nope" operator="eq" value="1"/>'), 'not a column'],
      ['a value of the wrong kind', where('<condition attribute="industrycode" operator="eq" value="x"/>'), "'x'"],
      ['an operator FetchXML does not have', where('<condition attribute="name" operator="sounds-like" value="x"/>'), 'sounds-like'],
      ['a condition on a link without alias', account('<filter><condition entityname="contact" attribute="name" operator="null"/></filter>'
        + '<link-entity name="contact" from="parentcustomerid" to="accountid"/>'), 'has none'],
      ['an unknown attribute', account('<attribute name="name" sparkle="yes"/>'), 'sparkle'],
      ['a link without its columns of the join', account('<link-entity name="contact"/>'), 'From and To'],
      ['a query without an entity', '<fetch/>', 'needs an entity'],
      ['a flag that is not a Boolean', account('', ' distinct="maybe"'), 'not a Boolean'],
      ['a page that is not a number', account('', ' count="many"'), 'whole number'],
      ['a join of its own', account('<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" link-type="sideways"></link-entity>'), 'sideways'],
      ['a join that cannot stand in a filter', account('<filter>' + '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" link-type="outer"></link-entity>' + '</filter>'), 'any, not any, all or not all'],
      ['columns of a filtering link', account('<filter>' + '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" link-type="any"><attribute name="fullname"/></link-entity>' + '</filter>'), 'only filters'],
      ['a filter type', account('<filter type="xor"><condition attribute="name" operator="null"/></filter>'), 'xor'],
      ['a filter hint', account('<filter hint="loop"><condition attribute="name" operator="null"/></filter>'), 'loop'],
      ['a sort by an alias outside an aggregate', account('<order alias="n"/>'), 'only in an aggregate query'],
      ['a sort by a column in an aggregate', account('<attribute name="name" groupby="true" alias="n"/><order attribute="name"/>', ' aggregate="true"'), 'alias of one of its columns'],
      ['an aggregate column without a role', account('<attribute name="name" alias="n"/>', ' aggregate="true"'), 'Group by or a function'],
      ['an aggregate column without an alias', account('<attribute name="name" groupby="true"/>', ' aggregate="true"'), 'needs an alias'],
      ['a function without aggregate', account('<attribute name="revenue" aggregate="sum" alias="n"/>'), 'need aggregate on the fetch'],
      ['distinct on a column', account('<attribute name="name" distinct="true"/>'), 'distinct'],
      ['a value where the operator takes none', where('<condition attribute="name" operator="null" value="x"/>'), 'takes no value'],
      ['a missing value', where('<condition attribute="name" operator="eq"/>'), 'takes one value'],
      ['one value of a range', where('<condition attribute="revenue" operator="between"><value>1</value></condition>'), 'takes two values'],
      ['a list without values', where('<condition attribute="name" operator="in"/>'), 'list of values'],
      ['an operator that cannot compare columns', where('<condition attribute="name" operator="like" valueof="description"/>'), 'cannot compare two columns'],
      ['a column and a value at once', where('<condition attribute="name" operator="eq" valueof="description" value="x"/>'), 'not with both'],
      ['a big integer that is not whole', where('<condition attribute="versionnumber" operator="eq" value="1.5"/>'), 'whole number'],
      ['a number that does not fit', where('<condition attribute="revenue" operator="eq" value="99999999999999999999999999999999"/>'), 'too large']
    ])('says why it cannot express %s', (_, xml, expected) => {
      expect(reasons(xml).join(' ')).toContain(expected);
    });

    it('gives each reason the node it is about, in the order of the tree', () => {
      const tree = treeOf(account('<attribute name="name" build="1"/><filter hint="x"><condition attribute="name" operator="null"/></filter>',
        ' utc-offset="1"'));
      const result = QUERY_EXPRESSION_FORMAT.convert(tree, CONTEXT);
      const [entity] = tree.children;

      expect(result.kind === 'reasons' && result.reasons.map(reason => reason.nodeId))
        .toEqual([tree.id, ...entity.children.map(child => child.id)]);
    });
  });

  it('asks for the columns when a value needs their type', () => {
    const context: CodeContext = { ...CONTEXT, metadata: { ...CONTEXT.metadata, columns: () => ({ state: 'missing' }) } };
    const result = convert(where('<condition attribute="name" operator="eq" value="1"/>'), context);

    expect(result.kind === 'needs' && result.needs.map(need => need.key)).toEqual([{ kind: 'columns', entityName: 'account' }]);
  });

  it('asks for nothing when the operator says the type', () => {
    const context: CodeContext = { ...CONTEXT, metadata: { ...CONTEXT.metadata, columns: () => ({ state: 'missing' }) } };

    expect(convert(where('<condition attribute="createdon" operator="last-x-days" value="3"/>'), context).kind).toBe('code');
  });

  /**
   * The rule of this format: an attribute of an active node is in the code, or it is a reason, or it stands in the list
   * of attributes that change no result. A new attribute in the registry fails here until it is one of the three.
   */
  describe('every attribute of the node types', () => {
    const BASE = '<fetch><entity name="account"><all-attributes/><attribute name="name"/>'
      + '<filter><condition attribute="name" operator="eq" value="a"/>'
      + '<condition attribute="statecode" operator="in"><value>0</value></condition></filter>'
      + '<order attribute="name"/><link-entity name="contact" from="parentcustomerid" to="accountid" alias="p">'
      + '<attribute name="fullname"/></link-entity></entity></fetch>';
    const PLAIN = BASE.replace('<all-attributes/>', '');
    const VALUES: Record<string, string> = {
      name: 'other', from: 'other', to: 'other', alias: 'z', entityname: 'p', attribute: 'description', operator: 'ne',
      value: 'b', valueof: 'description', type: 'or', hint: 'union', top: '2', count: '2', page: '2', 'link-type': 'outer',
      aggregate: 'true', valuenodeinnertext: '1'
    };

    const withAttribute = (node: ModelNode, tag: NodeTag, name: string, value: string): ModelNode => {
      let done = false;
      const visit = (current: ModelNode): ModelNode => {
        if (!done && current.tag === tag) {
          done = true;
          const others = current.attributes.filter(attribute => attribute.name !== name
            && !(name === 'valueof' && attribute.name === 'value'));
          return createNode(current.id, tag, { attributes: [...others, { name, value }], children: current.children });
        }
        return createNode(current.id, current.tag, { attributes: current.attributes, children: current.children.map(visit) });
      };
      return visit(node);
    };

    const cases = NODE_TAGS.flatMap(tag => NODE_TYPES[tag].attributes.map(({ name }) => [tag, name] as const));

    it.each(cases)('%s %s', (tag, name) => {
      const base = treeOf(tag === 'all-attributes' ? BASE : PLAIN);
      const before = codeText(QUERY_EXPRESSION_FORMAT.convert(base, CONTEXT));
      const result = QUERY_EXPRESSION_FORMAT.convert(withAttribute(base, tag, name, VALUES[name] ?? 'true'), CONTEXT);

      const harmless = !!HARMLESS_ATTRIBUTES[tag]?.includes(name);
      const lost = result.kind === 'code' && codeText(result) === before;
      expect(lost).toBe(harmless);
    });
  });
});

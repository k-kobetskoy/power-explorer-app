/**
 * The query as a C# `QueryExpression`. It works with a list of what it can say: the attributes of every active node
 * are read one by one, and one that is left over is a reason. Nothing is dropped without a word.
 */
import { Reach, columnReferencesOf } from '../core/column-references';
import { entityNamesOf } from '../core/entity-names';
import { Metadata, findByName, findByNameInAnyCase } from '../core/metadata';
import { ModelNode, attributeValue } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { AttributeNames } from '../models/constants/attribute-names';
import { comparesColumns, parseColumnReference } from '../models/constants/column-comparison';
import { OperatorDefinition, ValueKind, findOperator } from '../models/constants/condition-operators';
import { kindOfColumn } from '../models/constants/value-format';
import { isFetchXmlFalse } from '../models/fetch-xml-boolean';
import { isFilteringSite, isFilterLinkType } from '../models/filtering-link';
import { NodeTag } from '../models/node-types';
import { CodeResult, SingleCodeFormat, codeOf } from './code-format';
import { CONDITION_OPERATOR_NAMES } from './condition-operator-names';
import { csharpString, csharpValue } from './csharp-literals';
import { FETCH_EXPRESSION_FORMAT } from './fetch-xml-formats';
import { NodeAttributes, QueryReading, childrenOf, hasCriteria } from './query-reading';
import { runningTree } from './running-query';

/** Attributes that do not change what a query returns. */
export const HARMLESS_ATTRIBUTES: Partial<Record<NodeTag, readonly string[]>> = {
  'fetch': ['version', 'mapping', 'no-lock', 'output-format'],
  // An alias of the main entity changes no column; the prefilter attributes are read by the report server only
  'entity': ['alias', 'enableprefiltering', 'prefilterparametername'],
  'link-entity': ['intersect', 'visible', 'enableprefiltering', 'prefilterparametername'],
  'condition': ['uiname', 'uitype', 'uihidden'],
  'value': ['uiname', 'uitype']
};

const UNSUPPORTED_ATTRIBUTES: Record<string, string> = {
  'latematerialize': 'Late materialize has no counterpart in QueryExpression.',
  'useraworderby': 'QueryExpression cannot sort choices by their values (useraworderby).',
  'aggregatelimit': 'QueryExpression has no limit for the records of an aggregate (aggregatelimit).',
  'overridequickfindrecordlimitenabled': 'QueryExpression cannot override the record limit of quick find.',
  'overridequickfindrecordlimitdisabled': 'QueryExpression cannot override the record limit of quick find.'
};

const JOIN_OPERATORS: Record<string, string> = {
  'inner': 'Inner',
  'outer': 'LeftOuter',
  'natural': 'Natural',
  'matchfirstrowusingcrossapply': 'MatchFirstRowUsingCrossApply',
  'in': 'In',
  'exists': 'Exists',
  'any': 'Any',
  'not any': 'NotAny',
  'all': 'All',
  'not all': 'NotAll'
};

const AGGREGATES: Record<string, string> = {
  'count': 'Count', 'countcolumn': 'CountColumn', 'sum': 'Sum', 'avg': 'Avg', 'min': 'Min', 'max': 'Max'
};

const DATE_GROUPINGS: Record<string, string> = {
  'day': 'Day', 'week': 'Week', 'month': 'Month', 'quarter': 'Quarter', 'year': 'Year',
  'fiscal-period': 'FiscalPeriod', 'fiscal-year': 'FiscalYear'
};

/** What FetchXML pages by when the query gives no size. */
const DEFAULT_PAGE_SIZE = 5000;

/** Names that a variable cannot have: the keywords of C#, and the ones the code uses itself. */
const TAKEN_NAMES = ('abstract as base bool break byte case catch char checked class const continue decimal default delegate do '
  + 'double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is '
  + 'lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed '
  + 'short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using '
  + 'virtual void volatile while query result service').split(' ');

const INDENT = '    ';

export const QUERY_EXPRESSION_FORMAT: SingleCodeFormat = {
  id: 'query-expression',
  label: 'C# QueryExpression',
  needsValidQuery: true,
  texts: {
    subject: 'the code',
    cannot: {
      title: 'QueryExpression cannot express this query',
      lines: ['Change these nodes, or use FetchExpression: it runs the same query as it is.']
    },
    columnLists: 'column types',
    why: {
      tables: 'QueryExpression needs them to write the values.',
      relationships: 'QueryExpression needs them to write the values.',
      columns: 'QueryExpression needs them to write the values.'
    },
    switchTo: { id: 'fetch-expression', label: FETCH_EXPRESSION_FORMAT.label }
  },
  convert: (tree, { metadata }) => new Conversion(runningTree(tree), metadata).convert()
};

interface Column {
  readonly name: string;
  /** Null for a column that is written by its name. */
  readonly expression: string | null;
}

/** An entity or a link-entity, and the variable or expression the code reaches it by. */
interface Source {
  readonly node: ModelNode;
  readonly variable: string;
}

class Conversion extends QueryReading {
  private readonly reach: (condition: ModelNode) => Reach;
  private readonly variables = new Set(TAKEN_NAMES);
  /** The lines after the initializer of the query: blocks with an empty line between them. */
  private readonly blocks: string[][] = [];
  private aggregate = false;

  constructor(private readonly tree: ModelNode, private readonly metadata: Metadata) {
    const index = indexOf(tree);
    super(index, entityNamesOf(index));
    this.reach = columnReferencesOf(this.index, this.names);
  }

  convert(): CodeResult {
    const code = this.query();

    if (this.reasons.length) {
      return { kind: 'reasons', reasons: this.sorted(this.reasons) };
    }
    if (this.needs.size) {
      return { kind: 'needs', needs: [...this.needs.values()] };
    }
    return codeOf(code);
  }

  private query(): string {
    const fetch = this.tree;
    const entity = this.index.main;
    const tableName = entity ? attributeValue(entity, AttributeNames.entityName) : undefined;
    if (!entity || !tableName) {
      this.reason(entity ?? fetch, 'The query needs an entity.');
      return '';
    }

    const fetchAttributes = new NodeAttributes(fetch);
    const init: string[] = [];
    this.aggregate = this.flag(fetch, fetchAttributes, AttributeNames.rootAggregate);
    if (this.flag(fetch, fetchAttributes, AttributeNames.rootDistinct)) {
      init.push('Distinct = true');
    }

    const top = this.wholeNumber(fetch, fetchAttributes, AttributeNames.rootTop);
    const count = this.wholeNumber(fetch, fetchAttributes, AttributeNames.rootRecordsPerPage);
    const page = this.wholeNumber(fetch, fetchAttributes, AttributeNames.rootPage);
    const cookie = fetchAttributes.take(AttributeNames.rootPagingCookie);
    const total = this.flag(fetch, fetchAttributes, AttributeNames.rootTotalRecordsCount);
    const paged = count !== undefined || page !== undefined || cookie !== undefined;

    if (top !== undefined) {
      if (paged || total) {
        this.reason(fetch, 'QueryExpression cannot use Top together with paging or a total record count.');
      }
      init.push(`TopCount = ${top}`);
    }
    const dataSource = fetchAttributes.take(AttributeNames.rootDataSource);
    if (dataSource !== undefined) {
      init.push(`DataSource = ${csharpString(dataSource)}`);
    }
    const options = fetchAttributes.take(AttributeNames.rootOptions);
    if (options !== undefined) {
      init.push(`QueryHints = ${csharpString(options)}`);
    }
    this.finish(fetch, fetchAttributes);

    const entityAttributes = new NodeAttributes(entity);
    entityAttributes.take(AttributeNames.entityName);
    this.finish(entity, entityAttributes);

    const source: Source = { node: entity, variable: 'query' };
    const columns = this.columnSet(entity);
    if (columns) {
      init.push(`ColumnSet = ${columns}`);
    }

    const pageInfo: string[] = [];
    if (paged) {
      pageInfo.push(`PageNumber = ${page ?? 1}`, `Count = ${count ?? DEFAULT_PAGE_SIZE}`);
    }
    if (total) {
      pageInfo.push('ReturnTotalRecordCount = true');
    }
    if (cookie !== undefined) {
      pageInfo.push(`PagingCookie = ${csharpString(cookie)}`);
    }
    if (pageInfo.length) {
      init.push(`PageInfo = new PagingInfo { ${pageInfo.join(', ')} }`);
    }

    const orders = this.orders(source);
    // FetchXML sorts by the primary key when no order is given. It matters as soon as only a part of the rows comes back
    if ((top !== undefined || paged || total) && !this.aggregate && !init.includes('Distinct = true')
      && !this.index.active.some(node => node.tag === 'order')) {
      orders.push(...this.primaryKeyOrder(entity, tableName));
    }
    this.blocks.push(orders);

    this.filters(source);
    for (const link of childrenOf(entity, 'link-entity')) {
      this.link(source, link);
    }

    const constructor = `var query = new QueryExpression(${csharpString(tableName)})`;
    const header = init.length
      ? [constructor, '{', ...indented(init.join(',\n').split('\n')), '};']
      : [`${constructor};`];
    // The orders of the query stand right under it
    const [first, ...others] = this.blocks;
    return [[...header, ...first], ...others, ['var result = service.RetrieveMultiple(query);']]
      .filter(block => block.length)
      .map(block => block.join('\n'))
      .join('\n\n');
  }

  private primaryKeyOrder(entity: ModelNode, tableName: string): string[] {
    const entities = this.read({ kind: 'entities' }, this.metadata.entities());
    if (!entities) {
      return [];
    }
    const key = findByNameInAnyCase(entities, tableName)?.primaryIdAttribute;
    if (!key) {
      this.reason(entity, `The primary key of '${tableName}' is unknown, and FetchXML sorts by it.`);
      return [];
    }
    return ['// FetchXML sorts by the primary key when there is no order', `query.AddOrder(${csharpString(key)}, OrderType.Ascending);`];
  }

  /** What is left of the attributes of a node has no place in the code. */
  private finish(node: ModelNode, attributes: NodeAttributes): void {
    for (const name of attributes.rest) {
      if (!HARMLESS_ATTRIBUTES[node.tag]?.includes(name)) {
        this.reason(node, UNSUPPORTED_ATTRIBUTES[name] ?? `QueryExpression has no counterpart of the attribute '${name}'.`);
      }
    }
  }

  /** The expression of the `ColumnSet`, or null when the default one, without columns, says it. */
  private columnSet(owner: ModelNode): string | null {
    const all = childrenOf(owner, 'all-attributes');
    all.forEach(node => this.finish(node, new NodeAttributes(node)));
    const columns = childrenOf(owner, 'attribute').map(node => this.column(node));

    if (all.length) {
      if (this.aggregate) {
        this.reason(all[0], 'All attributes cannot be used in an aggregate query.');
      } else if (columns.some(column => column.expression)) {
        this.reason(all[0], 'QueryExpression cannot take all columns and name some of them with an alias.');
      }
      return 'new ColumnSet(true)';
    }
    if (!columns.length) {
      // Without attributes FetchXML returns every column, a ColumnSet only the primary key. But the entity returns the
      // primary key only, when a link names a column (seen on Dataverse, not in the docs)
      const linkNamesColumn = owner === this.index.main && this.index.active.some(node => node.tag === 'attribute');
      return this.aggregate || linkNamesColumn ? null : 'new ColumnSet(true)';
    }

    const names = columns.filter(column => !column.expression).map(column => csharpString(column.name));
    const constructor = `new ColumnSet(${argumentList(names)})`;
    const expressions = columns.flatMap(column => column.expression ? [`${column.expression},`] : []);
    return expressions.length
      ? [constructor, '{', `${INDENT}AttributeExpressions =`, `${INDENT}{`, ...indented(indented(expressions)), `${INDENT}}`, '}'].join('\n')
      : constructor;
  }

  private column(node: ModelNode): Column {
    const attributes = new NodeAttributes(node);
    const name = attributes.take(AttributeNames.attributeName) ?? '';
    const alias = attributes.take(AttributeNames.attributeAlias);
    const aggregate = attributes.take(AttributeNames.attributeAggregate);
    const grouped = this.flag(node, attributes, AttributeNames.attributeGroupBy);
    const distinct = this.flag(node, attributes, AttributeNames.attributeDistinct);
    const dateGrouping = attributes.take(AttributeNames.attributeDateGrouping);
    // It only says how dates are grouped: without a grouping it stays, and is a reason
    const userTimeZone = dateGrouping === undefined ? undefined : attributes.take(AttributeNames.attributeUserTimeZone);
    this.finish(node, attributes);

    const func = aggregate !== undefined && !isFetchXmlFalse(aggregate) ? aggregate : undefined;
    if (!name) {
      this.reason(node, 'The attribute has no name.');
    }
    if (distinct) {
      this.reason(node, func === 'countcolumn'
        ? 'Distinct count has no counterpart in QueryExpression.'
        : `'distinct' on a column has no counterpart in QueryExpression.`);
    }

    if (!this.aggregate) {
      if (func || grouped || dateGrouping) {
        this.reason(node, 'Group by and functions need aggregate on the fetch.');
      }
      return {
        name,
        expression: alias === undefined ? null
          : `new XrmAttributeExpression(${csharpString(name)}, XrmAggregateType.None, ${csharpString(alias)})`
      };
    }

    if (!func === !grouped) {
      this.reason(node, 'A column of an aggregate query needs either Group by or a function.');
    }
    if (func && !AGGREGATES[func]) {
      this.reason(node, `QueryExpression has no counterpart of the function '${func}'.`);
    }
    if (alias === undefined) {
      this.reason(node, 'A column of an aggregate query needs an alias.');
    }
    const grouping = dateGrouping === undefined ? undefined : DATE_GROUPINGS[dateGrouping];
    if (dateGrouping !== undefined) {
      if (!grouping || !grouped) {
        this.reason(node, `QueryExpression has no counterpart of the date grouping '${dateGrouping}' without Group by.`);
      }
      if (!isFetchXmlFalse(userTimeZone)) {
        this.reason(node, 'QueryExpression groups dates in UTC only, not in the time zone of the user.');
      }
    }

    const parts = [csharpString(name), `XrmAggregateType.${func ? AGGREGATES[func] : 'None'}`, csharpString(alias ?? '')];
    if (grouping) {
      parts.push(`XrmDateTimeGrouping.${grouping}`);
    }
    return { name, expression: `new XrmAttributeExpression(${parts.join(', ')})${grouped ? ' { HasGroupBy = true }' : ''}` };
  }

  /** The orders of the entity or of a link-entity, one statement each. */
  private orders({ node: owner, variable }: Source): string[] {
    return childrenOf(owner, 'order').flatMap(node => {
      const attributes = new NodeAttributes(node);
      const entityName = attributes.take(AttributeNames.orderEntity);
      const column = attributes.take(AttributeNames.orderAttribute);
      const alias = attributes.take(AttributeNames.orderAlias);
      const direction = `OrderType.${this.flag(node, attributes, AttributeNames.orderDescending) ? 'Descending' : 'Ascending'}`;
      this.finish(node, attributes);

      const target = this.target(node, entityName, owner);
      if (!target) {
        return [];
      }
      const entityArgument = target.alias === undefined ? [] : [csharpString(target.alias)];

      if (this.aggregate) {
        const sorted = childrenOf(target.node, 'attribute')
          .find(child => (attributeValue(child, AttributeNames.attributeAlias) ?? '').toLowerCase() === alias?.toLowerCase());
        if (column !== undefined || alias === undefined || !sorted) {
          this.reason(node, 'An aggregate query sorts by the alias of one of its columns.');
          return [];
        }
        const parts = [csharpString(attributeValue(sorted, AttributeNames.attributeName) ?? ''), direction, csharpString(alias), ...entityArgument];
        return [`${variable}.Orders.Add(new OrderExpression(${parts.join(', ')}));`];
      }

      if (column === undefined || alias !== undefined) {
        this.reason(node, 'QueryExpression sorts by a column: an order by an alias works only in an aggregate query.');
        return [];
      }
      // The third argument of both is the alias
      const parts = [csharpString(column), direction, ...(entityArgument.length ? ['null', ...entityArgument] : [])].join(', ');
      return [variable === 'query' ? `query.AddOrder(${parts});` : `${variable}.Orders.Add(new OrderExpression(${parts}));`];
    });
  }

  /**
   * The entity a condition or an order is about. `alias` is set when the code has to name it: it is another one
   * than the entity the node stands in. Null, with a reason, when the code cannot say it.
   */
  private target(node: ModelNode, entityName: string | undefined, owner: ModelNode): { node: ModelNode; alias?: string } | null {
    const target = this.namedEntity(node, entityName, owner);
    if (!target) {
      return null;
    }
    if (entityName === undefined || target === this.index.main) {
      return { node: target };
    }
    const alias = attributeValue(target, AttributeNames.linkAlias);
    if (!alias) {
      this.reason(node, `QueryExpression names a link-entity by its alias, and '${entityName}' has none.`);
      return null;
    }
    return { node: target, alias };
  }

  /** The filters of an entity or a link-entity: one fills its criteria, several are joined with `and`. */
  private filters(source: Source): void {
    const filters = childrenOf(source.node, 'filter');
    const criteria = `${source.variable}.${source.variable === 'query' ? 'Criteria' : 'LinkCriteria'}`;

    filters.forEach(filter => {
      const operator = this.logicalOperator(filter);
      if (filters.length === 1) {
        this.filled(source, filter, operator, criteria, operator === 'Or'
          ? [`${criteria}.FilterOperator = LogicalOperator.Or;`] : []);
      } else {
        const variable = this.variable('filter');
        this.filled(source, filter, operator, variable, [`var ${variable} = ${criteria}.AddFilter(LogicalOperator.${operator});`]);
      }
    });
  }

  private logicalOperator(filter: ModelNode): 'And' | 'Or' {
    const type = attributeValue(filter, AttributeNames.filterType) || 'and';
    if (type !== 'and' && type !== 'or') {
      this.reason(filter, `QueryExpression has no filter of the type '${type}'.`);
    }
    return type === 'or' ? 'Or' : 'And';
  }

  /**
   * The content of one filter, after the lines that make it. A filter without anything in it is left out.
   * `path` reaches the FilterExpression in the code.
   */
  private filled(source: Source, filter: ModelNode, operator: 'And' | 'Or', path: string, start: string[]): void {
    const attributes = new NodeAttributes(filter);
    attributes.take(AttributeNames.filterType);
    const lines = [...start];

    const hint = attributes.take('hint');
    if (hint !== undefined) {
      if (hint !== 'union') {
        this.reason(filter, `QueryExpression has no counterpart of the filter hint '${hint}'.`);
      }
      lines.push(`${path}.FilterHint = ${csharpString(hint)};`);
    }
    if (this.flag(filter, attributes, AttributeNames.filterIsQuickFind)) {
      lines.push(`${path}.IsQuickFindFilter = true;`);
    }
    this.finish(filter, attributes);

    if (!hasCriteria(filter)) {
      return;
    }

    const block = lines;
    this.blocks.push(block);
    let linked = false;

    for (const child of filter.children) {
      if (child.tag === 'condition') {
        const condition = this.condition(source.node, child);
        if (condition) {
          block.push(`${path}.AddCondition(${condition});`);
        }
      } else if (child.tag === 'filter') {
        const nested = this.variable('filter');
        const nestedOperator = this.logicalOperator(child);
        this.filled(source, child, nestedOperator, nested, [`var ${nested} = ${path}.AddFilter(LogicalOperator.${nestedOperator});`]);
      } else if (child.tag === 'link-entity') {
        // A FilterExpression holds one link: the next one gets a filter of its own, with the same operator
        if (linked) {
          const own = this.variable('filter');
          const ownBlock = [`var ${own} = ${path}.AddFilter(LogicalOperator.${operator});`];
          this.blocks.push(ownBlock);
          this.link(source, child, `${own}.AnyAllFilterLinkEntity`);
        } else {
          this.link(source, child, `${path}.AnyAllFilterLinkEntity`);
          linked = true;
        }
      }
    }
  }

  /** `assignTo`: the property of a filter that the link goes into. Without it the link joins the parent. */
  private link(parent: Source, node: ModelNode, assignTo?: string): void {
    const attributes = new NodeAttributes(node);
    const name = attributes.take(AttributeNames.linkEntity);
    const from = attributes.take(AttributeNames.linkFromAttribute);
    const to = attributes.take(AttributeNames.linkToAttribute);
    const type = attributes.take(AttributeNames.linkType) ?? 'inner';
    const alias = attributes.take(AttributeNames.linkAlias);
    this.finish(node, attributes);

    if (!name || !from || !to) {
      this.reason(node, 'QueryExpression needs the name, From and To of a link-entity.');
      return;
    }
    const operator = JOIN_OPERATORS[type];
    if (!operator) {
      this.reason(node, `QueryExpression has no join of the type '${type}'.`);
    } else if (assignTo !== undefined && !isFilterLinkType(type)) {
      this.reason(node, `A link-entity in a filter needs the type any, not any, all or not all.`);
    }

    const source: Source = { node, variable: this.variable(alias ?? name) };
    // LinkFromAttributeName is `to` of FetchXML, and LinkToAttributeName is `from`
    const columnsOfJoin = `${csharpString(name)}, ${csharpString(to)}, ${csharpString(from)}`;
    const join = `JoinOperator.${operator}`;
    const lines = assignTo === undefined
      ? [`var ${source.variable} = ${parent.variable}.AddLink(${columnsOfJoin}${operator === 'Inner' ? '' : `, ${join}`});`]
      : [
        `var ${source.variable} = new LinkEntity(${csharpString(attributeValue(parent.node, AttributeNames.entityName) ?? '')}, ${columnsOfJoin}, ${join});`,
        `${assignTo} = ${source.variable};`
      ];
    if (alias !== undefined) {
      lines.push(`${source.variable}.EntityAlias = ${csharpString(alias)};`);
    }

    if (isFilteringSite(this.names.siteOf(node))) {
      for (const child of node.children.filter(({ tag }) => tag === 'all-attributes' || tag === 'attribute' || tag === 'order')) {
        this.reason(child, `The link to '${name}' only filters the parent rows, so it cannot return or sort columns.`);
      }
    } else {
      const columns = childrenOf(node, 'attribute').length || childrenOf(node, 'all-attributes').length ? this.columnSet(node) : null;
      if (columns) {
        lines.push(...`${source.variable}.Columns = ${columns};`.split('\n'));
      }
      lines.push(...this.orders(source));
    }

    this.blocks.push(lines);
    this.filters(source);
    for (const link of childrenOf(node, 'link-entity')) {
      this.link(source, link);
    }
  }

  private condition(owner: ModelNode, node: ModelNode): string | null {
    const attributes = new NodeAttributes(node);
    const entityName = attributes.take(AttributeNames.conditionEntity);
    const column = attributes.take(AttributeNames.conditionAttribute);
    const operator = attributes.take(AttributeNames.conditionOperator);
    const value = attributes.take(AttributeNames.conditionValue);
    const valueOf = attributes.take(AttributeNames.conditionValueOf);
    this.finish(node, attributes);

    const values = childrenOf(node, 'value').map(child => {
      this.finish(child, new NodeAttributes(child));
      return attributeValue(child, AttributeNames.valueInnerText) ?? '';
    });

    const definition = findOperator(operator);
    const member = CONDITION_OPERATOR_NAMES[operator?.toLowerCase() ?? ''];
    if (!column || !definition || !member) {
      this.reason(node, !column ? 'The condition has no attribute.'
        : !operator ? 'The condition has no operator.'
          : `QueryExpression has no counterpart of the operator '${operator}'.`);
      return null;
    }
    const target = this.target(node, entityName, owner);
    if (!target) {
      return null;
    }
    const start = [
      ...(target.alias === undefined ? [] : [csharpString(target.alias)]),
      csharpString(column), `ConditionOperator.${member}`
    ];

    if (valueOf !== undefined) {
      const other = this.comparedColumn(node, target.node, definition, valueOf);
      if (value !== undefined || values.length) {
        this.reason(node, 'A condition compares with a column or with a value, not with both.');
      }
      return other === null ? null : [...start, 'true', csharpString(other)].join(', ');
    }

    const texts = this.valuesOf(node, definition, value, values);
    if (!texts?.length) {
      return texts ? start.join(', ') : null;
    }

    const table = attributeValue(target.node, AttributeNames.entityName) ?? '';
    const literals = this.literals(node, definition, table, column, texts);
    if (!literals) {
      return null;
    }
    // Without the array a first `true` or `false` would be read as the `compareColumns` argument
    const flags = literals.length > 1 && (literals[0] === 'true' || literals[0] === 'false');
    return [...start, ...(flags ? [`new object[] { ${literals.join(', ')} }`] : literals)].join(', ');
  }

  /** The column of the same table that `valueof` names, or null with a reason. */
  private comparedColumn(node: ModelNode, target: ModelNode, definition: OperatorDefinition, valueOf: string): string | null {
    if (!comparesColumns(definition.value)) {
      this.reason(node, `The operator '${definition.value}' cannot compare two columns.`);
      return null;
    }
    const { alias, column } = parseColumnReference(valueOf);
    const main = this.index.main;
    const named = !alias ? target
      : this.reach(node).linkByAlias(alias)
        ?? (main && alias === attributeValue(main, AttributeNames.entityName) ? main : undefined);

    if (named !== target || !column) {
      this.reason(node, 'Columns of different tables cannot be compared in QueryExpression.');
      return null;
    }
    return column;
  }

  /** The values as C# literals. The column is looked up only when its type decides how a value is written. */
  private literals(
    node: ModelNode, definition: OperatorDefinition, table: string, column: string, texts: string[]
  ): string[] | null {
    let kind: ValueKind | undefined = definition.operand === 'column' ? undefined : definition.operand;
    let columnType: string | undefined;

    if (!kind) {
      const kinds = new Set(definition.types.map(kindOfColumn));
      if (kinds.size === 1) {
        [kind] = kinds;
      } else {
        const columns = this.read({ kind: 'columns', entityName: table }, this.metadata.columns(table));
        if (!columns) {
          return null;
        }
        columnType = findByName(columns, column)?.attributeType;
        if (!columnType) {
          this.reason(node, `'${column}' is not a column of ${table}, so the type of its value is unknown.`);
          return null;
        }
        kind = kindOfColumn(columnType);
      }
    }

    const literals: string[] = [];
    for (const text of texts) {
      const literal = csharpValue(text, kind, columnType);
      if ('problem' in literal) {
        this.reason(node, literal.problem);
        return null;
      }
      literals.push(literal.code);
    }
    return literals;
  }

  private variable(wanted: string): string {
    let base = wanted.replace(/[^A-Za-z0-9_]/g, '_');
    if (/^\d/.test(base)) base = `_${base}`;
    let name = base;
    for (let next = 1; this.variables.has(name); next++) {
      name = `${base}${next}`;
    }
    this.variables.add(name);
    return name;
  }
}

const indented = (lines: string[]): string[] => lines.map(line => `${INDENT}${line}`);

/** Many names go one under another. */
function argumentList(values: string[]): string {
  const line = values.join(', ');
  return line.length <= 80 ? line : `\n${values.map(value => `${INDENT}${value}`).join(',\n')}`;
}

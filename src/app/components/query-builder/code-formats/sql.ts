/**
 * The query as T-SQL to read. It does not refuse a query: what SQL cannot say is named in a comment, or stands as a
 * call of a function that does not exist. Nothing is dropped without a word, and the text always parses.
 *
 * The meaning of the joins and of empty values was read on a sandbox: research note
 * 2026-12-28-PER-352-fetchxml-as-sql-sandbox-facts.md.
 */
import { AttributeModel } from '../../../models/incoming/attrubute/attribute-model';
import { Reach, columnReferencesOf } from '../core/column-references';
import { entityNamesOf } from '../core/entity-names';
import { Lookup, Metadata, MetadataKey, findByNameInAnyCase } from '../core/metadata';
import { ModelNode, attributeValue } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { AttributeNames } from '../models/constants/attribute-names';
import { parseColumnReference } from '../models/constants/column-comparison';
import { OperatorDefinition, ValueKind, findOperator } from '../models/constants/condition-operators';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { booleanCode, checkValueFormat, kindOfColumn, recordIdOf } from '../models/constants/value-format';
import { isFetchXmlFalse } from '../models/fetch-xml-boolean';
import { FILTER_LINK_TYPES } from '../models/filtering-link';
import { NODE_TYPES, NodeTag } from '../models/node-types';
import { CodeResult, SingleCodeFormat, codeOf } from './code-format';
import { odataLiteral } from './odata-literals';
import { NodeAttributes, QueryReading, childrenOf, hasCriteria } from './query-reading';
import { runningTree } from './running-query';
import { DECLARATIONS, SqlVariable, relativeDate } from './sql-dates';
import {
  SqlCondition, clause, condition, conditionLines, indented, joined, prefixed, sqlComment, sqlDate, sqlName, sqlString
} from './sql-text';

export const SQL_FORMAT: SingleCodeFormat = {
  id: 'sql',
  label: 'SQL',
  needsValidQuery: true,
  texts: {
    subject: 'the SQL',
    // Never shown: SQL gives no reasons
    cannot: { title: '', lines: [] },
    columnLists: 'column types',
    why: {
      tables: 'SQL needs the primary keys of the tables.',
      relationships: 'SQL needs them to write the values and the order.',
      columns: 'SQL needs them to write the values and the order.'
    },
    switchTo: null
  },
  convert: (tree, { metadata }) => new Conversion(runningTree(tree), metadata).convert(),
  notices: () => [{
    severity: 'info', text: 'This SQL is for reading. It may not run on the Dataverse SQL endpoint as it is.'
  }]
};

/** Attributes that do not change what a query returns. */
const HARMLESS_ATTRIBUTES: Partial<Record<NodeTag, readonly string[]>> = {
  'fetch': ['version', 'mapping', 'no-lock', 'output-format', 'latematerialize', 'options'],
  'entity': ['alias', 'enableprefiltering', 'prefilterparametername'],
  'attribute': ['addedby', 'build'],
  'link-entity': ['intersect', 'visible', 'enableprefiltering', 'prefilterparametername'],
  'condition': ['uiname', 'uitype', 'uihidden'],
  'value': ['uiname', 'uitype']
};

const ATTRIBUTE_NOTES: Readonly<Record<string, string>> = {
  'datasource': 'the query reads another data source',
  'returntotalrecordcount': 'FetchXML also returns the total number of rows',
  'paging-cookie': 'SQL pages by the number of the row, not by the cookie',
  'aggregatelimit': 'Dataverse stops with an error over this number of records',
  'isquickfindfields': 'Dataverse treats the filter as a quick find',
  'overridequickfindrecordlimitenabled': 'the record limit of quick find is another one',
  'overridequickfindrecordlimitdisabled': 'the record limit of quick find is another one'
};

/** Link types that only filter the rows above them: they join no rows and return no columns. */
const FILTERING_TYPES: readonly string[] = [...FILTER_LINK_TYPES, 'exists', 'in'];

const JOINS: Readonly<Record<string, string>> = { 'inner': 'INNER JOIN', 'outer': 'LEFT OUTER JOIN' };
const CROSS_APPLY = 'matchfirstrowusingcrossapply';

const COMPARISONS: Readonly<Record<string, string>> = {
  'eq': '=', 'ne': '<>', 'neq': '<>', 'gt': '>', 'ge': '>=', 'lt': '<', 'le': '<='
};
/** The pattern of the text operators: `%`, `_` and `[...]` of the value stay patterns, as in FetchXML. */
const PATTERNS: Readonly<Record<string, (value: string) => string>> = {
  'like': value => value, 'not-like': value => value,
  'begins-with': value => `${value}%`, 'not-begin-with': value => `${value}%`,
  'ends-with': value => `%${value}`, 'not-end-with': value => `%${value}`
};
const DAY_COMPARISONS: Readonly<Record<string, string>> = { 'on': '=', 'on-or-after': '>=', 'on-or-before': '<=' };

const BUSINESS_UNIT = '(SELECT businessunitid FROM systemuser WHERE systemuserid = @userId)';
const TEAMS = '(SELECT teamid FROM teammembership WHERE systemuserid = @userId)';

const AGGREGATES: Readonly<Record<string, string>> = { 'sum': 'SUM', 'avg': 'AVG', 'min': 'MIN', 'max': 'MAX' };

const DATE_PARTS: Readonly<Record<string, (column: string) => string>> = {
  'day': column => `DAY(${column})`,
  'week': column => `DATEPART(week, ${column})`,
  'month': column => `MONTH(${column})`,
  'year': column => `YEAR(${column})`
};
/** The quarter is one of the fiscal year, as the two fiscal groupings. */
const FISCAL_PARTS: Readonly<Record<string, string>> = {
  'quarter': 'fiscal_quarter', 'fiscal-period': 'fiscal_period', 'fiscal-year': 'fiscal_year'
};

const LOOKUP_TYPES: readonly string[] = [AttributeType.LOOKUP, AttributeType.OWNER, AttributeType.CUSTOMER];
/** FetchXML sorts these by their labels, unless `useraworderby` says otherwise. */
const LABEL_SORTED_TYPES: readonly string[] = [
  AttributeType.PICKLIST, AttributeType.STATE, AttributeType.STATUS, AttributeType.BOOLEAN
];

/** What FetchXML pages by when the query gives no size. */
const DEFAULT_PAGE_SIZE = 5000;

/** One line of the SELECT list, of GROUP BY or of ORDER BY. */
interface Item {
  readonly text: string;
  readonly comment?: string;
}

/** A column of an aggregate query, as an order finds it by its alias. */
interface Aliased {
  readonly owner: ModelNode;
  readonly column: string;
  /** Grouped by the value itself, not by a part of a date. */
  readonly byValue: boolean;
}

interface Joins {
  readonly lines: readonly string[];
  readonly where: readonly SqlCondition[];
}

interface Link {
  readonly table: string;
  readonly from: string;
  readonly to: string;
  readonly type: string;
}

const typeOf = (link: ModelNode): string => attributeValue(link, AttributeNames.linkType) || 'inner';
const isJoined = (link: ModelNode): boolean => !FILTERING_TYPES.includes(typeOf(link));

const commaList = (items: readonly Item[]): string[] => items.map(({ text, comment }, at) =>
  `${text}${at < items.length - 1 ? ',' : ''}${comment === undefined ? '' : ` ${sqlComment(comment)}`}`);

class Conversion extends QueryReading {
  private readonly reach: (condition: ModelNode) => Reach;
  /** The name each entity and link-entity has in the SQL. */
  private readonly aliases = new Map<ModelNode, string>();
  private readonly variables = new Set<SqlVariable>();
  private readonly notes = new Set<string>();
  private readonly groups: Item[] = [];
  private readonly aliased = new Map<string, Aliased>();
  /** The entity and the link-entities of FROM and JOIN: the WHERE and the ORDER BY can name only these. */
  private joinedNodes: ReadonlySet<ModelNode> = new Set();
  /** The columns of the SELECT list, and the tables it takes all columns of. */
  private readonly selected = new Set<string>();
  private readonly starred = new Set<ModelNode>();
  private readonly selectedForOrder: Item[] = [];
  /** Aliases of the SELECT list that are the name of another column. */
  private readonly otherNames = new Set<string>();
  private aggregate = false;
  private distinct = false;
  private rawChoiceOrder = false;
  private dates = false;
  private untyped = false;

  constructor(private readonly tree: ModelNode, private readonly metadata: Metadata) {
    const index = indexOf(tree);
    super(index, entityNamesOf(index));
    this.reach = columnReferencesOf(this.index, this.names);
  }

  convert(): CodeResult {
    const statement = this.statement();
    if (this.needs.size) {
      return { kind: 'needs', needs: [...this.needs.values()] };
    }
    const header = this.header();
    return codeOf([...header, ...(header.length ? [''] : []), ...statement].join('\n'));
  }

  private header(): string[] {
    for (const { nodeId, message } of this.sorted(this.reasons)) {
      this.notes.add(`${this.describe(this.index.byId.get(nodeId)!)}: ${message}`);
    }
    return [
      ...[...this.notes].map(sqlComment),
      ...(this.dates ? [sqlComment('FetchXML reads a day or a time without a zone in your time zone. SQL on Dataverse has UTC.')] : []),
      ...(this.untyped ? [sqlComment('The column types are not known here, so these values are quoted.')] : []),
      ...(Object.keys(DECLARATIONS) as SqlVariable[]).filter(name => this.variables.has(name)).map(name => DECLARATIONS[name])
    ];
  }

  private statement(): string[] {
    const fetch = this.tree;
    const entity = this.index.main;
    if (!entity) {
      return [sqlComment('The query has no entity.')];
    }
    this.name(entity);
    this.joinedNodes = new Set(this.joinedSources(entity));

    const attributes = new NodeAttributes(fetch);
    this.aggregate = this.flag(fetch, attributes, AttributeNames.rootAggregate);
    // An aggregate query has no repeated rows, and SQL rejects its ORDER BY MIN(...) together with DISTINCT
    this.distinct = this.flag(fetch, attributes, AttributeNames.rootDistinct) && !this.aggregate;
    this.rawChoiceOrder = this.flag(fetch, attributes, AttributeNames.rootUseRawOrderBy);
    const top = this.wholeNumber(fetch, attributes, AttributeNames.rootTop);
    const count = this.wholeNumber(fetch, attributes, AttributeNames.rootRecordsPerPage);
    const page = this.wholeNumber(fetch, attributes, AttributeNames.rootPage);
    const paged = count !== undefined || page !== undefined;
    this.finish(fetch, attributes);

    const entityAttributes = new NodeAttributes(entity);
    entityAttributes.take(AttributeNames.entityName);
    this.finish(entity, entityAttributes);

    const columns = this.selectList(entity);
    const { lines: joins, where: ofJoins } = this.joins(entity);
    const where = joined('AND', [...this.restrictions(entity), ...ofJoins]);
    const orders = this.orders(entity);
    this.filteringLinkContent();

    if (top !== undefined && paged) {
      this.notes.add('FetchXML does not take top together with paging, so only TOP is written.');
    }
    const offset = paged && top === undefined;
    if (!orders.length && (top !== undefined || paged) && !this.aggregate && !this.distinct) {
      orders.push({
        text: this.orderReference(entity, this.primaryKey(entity)),
        comment: 'FetchXML sorts by the primary key when there is no order'
      });
    }
    if (offset && !orders.length) {
      // OFFSET needs an ORDER BY
      orders.push({ text: '1', comment: 'approximate: FetchXML has no order here, so the rows of a page are not fixed' });
    }

    const size = count ?? DEFAULT_PAGE_SIZE;
    return [
      ['SELECT', ...(this.distinct ? ['DISTINCT'] : []), ...(top !== undefined ? [`TOP ${top}`] : [])].join(' '),
      ...indented(commaList([...columns, ...this.selectedForOrder])),
      `FROM ${this.source(entity)}`,
      ...joins,
      ...(where ? clause('WHERE', where) : []),
      ...(this.groups.length ? ['GROUP BY', ...indented(commaList(this.groups))] : []),
      ...(orders.length ? ['ORDER BY', ...indented(commaList(withoutRepeats(orders)))] : []),
      ...(offset ? [`OFFSET ${((page ?? 1) - 1) * size} ROWS FETCH NEXT ${size} ROWS ONLY`] : [])
    ].map((line, at, lines) => at === lines.length - 1 ? withSemicolon(line) : line);
  }

  // --- Names ---

  /** Every name of the FROM clauses is another one, so a subquery never hides a table it refers to. */
  private name(entity: ModelNode): void {
    const used = new Set<string>();
    const take = (node: ModelNode, wanted: string) => {
      let name = wanted;
      for (let next = 2; used.has(name.toLowerCase()); next++) {
        name = `${wanted}_${next}`;
      }
      used.add(name.toLowerCase());
      this.aliases.set(node, name);
    };
    take(entity, attributeValue(entity, AttributeNames.entityAlias) || this.tableOf(entity));
    const links = this.index.links;
    links.filter(link => attributeValue(link, AttributeNames.linkAlias))
      .forEach(link => take(link, attributeValue(link, AttributeNames.linkAlias)!));
    links.filter(link => !attributeValue(link, AttributeNames.linkAlias)).forEach(link => take(link, this.tableOf(link)));
  }

  /** A column of an entity or a link-entity, with the table when the query has more than one. */
  private reference(node: ModelNode, column: string): string {
    return this.index.links.length ? `${sqlName(this.aliases.get(node)!)}.${sqlName(column)}` : sqlName(column);
  }

  /** The table in a FROM or a JOIN. */
  private source(node: ModelNode): string {
    const table = this.tableOf(node);
    const alias = this.aliases.get(node)!;
    return alias === table ? sqlName(table) : `${sqlName(table)} AS ${sqlName(alias)}`;
  }

  private describe(node: ModelNode): string {
    const name = attributeValue(node, AttributeNames.entityName) ?? attributeValue(node, AttributeNames.conditionAttribute);
    return `${NODE_TYPES[node.tag].label}${name ? ` ${name}` : ''}`;
  }

  /** What is left of the attributes of a node is named in a comment. */
  private finish(node: ModelNode, attributes: NodeAttributes): void {
    for (const name of attributes.rest) {
      if (!HARMLESS_ATTRIBUTES[node.tag]?.includes(name)) {
        const why = ATTRIBUTE_NOTES[name];
        this.notes.add(`Not in this SQL: ${name}="${attributeValue(node, name)}" of ${this.describe(node)}${why ? `: ${why}` : ''}.`);
      }
    }
  }

  // --- Metadata ---

  /** A list that will not come is done without: only one that is on its way is waited for. */
  private known<T>(key: MetadataKey, lookup: Lookup<T>): T | undefined {
    return lookup.state === 'none' || lookup.state === 'failed' ? undefined : this.read(key, lookup);
  }

  private columnsOf(node: ModelNode): readonly AttributeModel[] | undefined {
    const table = this.tableOf(node);
    return this.known({ kind: 'columns', entityName: table }, this.metadata.columns(table));
  }

  private typeOfColumn(node: ModelNode, column: string): string | undefined {
    const columns = this.columnsOf(node);
    return columns && findByNameInAnyCase(columns, column)?.attributeType;
  }

  private primaryKey(node: ModelNode): string {
    const table = this.tableOf(node);
    const entities = this.known({ kind: 'entities' }, this.metadata.entities());
    const key = entities && findByNameInAnyCase(entities, table)?.primaryIdAttribute;
    if (!key) {
      this.notes.add(`The primary key of ${table} is not known here: ${table}id is assumed.`);
    }
    return key || `${table}id`;
  }

  // --- Columns ---

  /** The entity and the link-entities whose rows are joined, in the order of the tree. */
  private joinedSources(node: ModelNode): ModelNode[] {
    return [node, ...childrenOf(node, 'link-entity').filter(isJoined).flatMap(link => this.joinedSources(link))];
  }

  private selectList(entity: ModelNode): Item[] {
    const items = this.joinedSources(entity).flatMap(node => {
      const all = childrenOf(node, 'all-attributes');
      all.forEach(each => this.finish(each, new NodeAttributes(each)));
      return [
        ...(all.length ? [this.allColumns(node)] : []),
        ...childrenOf(node, 'attribute').map(attribute => this.column(attribute, node))
      ];
    });

    if (!this.aggregate && !childrenOf(entity, 'all-attributes').length && !childrenOf(entity, 'attribute').length) {
      // Without attributes FetchXML returns every column, but only the primary key when a link names a column
      if (this.index.active.some(node => node.tag === 'attribute')) {
        const key = this.primaryKey(entity);
        this.selected.add(this.columnKey(entity, key));
        items.unshift({ text: this.reference(entity, key) });
      } else {
        items.unshift(this.allColumns(entity));
      }
    }
    return items.length ? items : [this.allColumns(entity)];
  }

  private allColumns(node: ModelNode): Item {
    this.starred.add(node);
    return { text: this.index.links.length ? `${sqlName(this.aliases.get(node)!)}.*` : '*' };
  }

  private columnKey(node: ModelNode, column: string): string {
    return `${this.aliases.get(node)}.${column}`.toLowerCase();
  }

  private column(node: ModelNode, owner: ModelNode): Item {
    const attributes = new NodeAttributes(node);
    const name = attributes.take(AttributeNames.attributeName) ?? '';
    const alias = attributes.take(AttributeNames.attributeAlias);
    const aggregate = attributes.take(AttributeNames.attributeAggregate);
    const grouped = this.flag(node, attributes, AttributeNames.attributeGroupBy);
    const distinct = this.flag(node, attributes, AttributeNames.attributeDistinct);
    const dateGrouping = attributes.take(AttributeNames.attributeDateGrouping);
    const userTimeZone = attributes.take(AttributeNames.attributeUserTimeZone);
    this.finish(node, attributes);

    const func = aggregate !== undefined && !isFetchXmlFalse(aggregate) ? aggregate : undefined;
    const reference = this.reference(owner, name);
    const as = alias === undefined ? '' : ` AS ${sqlName(alias)}`;
    if (!name) {
      this.reason(node, 'The attribute has no name.');
    }
    if (distinct && !(this.aggregate && func === 'countcolumn')) {
      this.reason(node, `'distinct' on this column is not in this SQL.`);
    }
    if (!this.aggregate) {
      if (func || grouped || dateGrouping) {
        this.reason(node, 'Group by and functions need aggregate on the fetch.');
      }
      this.selected.add(this.columnKey(owner, name));
      if (alias !== undefined && alias.toLowerCase() !== name.toLowerCase()) {
        this.otherNames.add(alias.toLowerCase());
      }
      return { text: `${reference}${as}` };
    }

    if (alias !== undefined) {
      this.aliased.set(alias.toLowerCase(), { owner, column: name, byValue: grouped && dateGrouping === undefined });
    }
    if (func) {
      // `count` counts the rows, also those without a value
      const text = func === 'count' ? 'COUNT(*)'
        : func === 'countcolumn' ? `COUNT(${distinct ? 'DISTINCT ' : ''}${reference})`
          : `${AGGREGATES[func] ?? sqlName(func)}(${reference})`;
      return { text: `${text}${as}`, ...(func !== 'count' && func !== 'countcolumn' && !AGGREGATES[func]
        && { comment: `${func}: SQL has no such function` }) };
    }
    if (!grouped) {
      this.reason(node, 'A column of an aggregate query needs either Group by or a function.');
      return { text: `${reference}${as}` };
    }

    const { text, comment } = this.grouping(reference, dateGrouping, userTimeZone);
    this.groups.push({ text });
    return { text: `${text}${as}`, comment };
  }

  private grouping(column: string, dateGrouping: string | undefined, userTimeZone: string | undefined): Item {
    if (dateGrouping === undefined) {
      return { text: column };
    }
    this.dates = true;
    const zone = isFetchXmlFalse(userTimeZone) ? '' : 'grouped in your time zone';
    const part = DATE_PARTS[dateGrouping];
    if (part) {
      return { text: part(column), ...(zone && { comment: zone }) };
    }
    const fiscal = FISCAL_PARTS[dateGrouping] ?? dateGrouping;
    return {
      text: `${sqlName(fiscal)}(${column})`,
      comment: `${dateGrouping} of the fiscal year: SQL has no such function${zone && `, ${zone}`}`
    };
  }

  /** A link that only filters returns no columns and sorts nothing, whatever it names. */
  private filteringLinkContent(): void {
    for (const link of this.index.links.filter(node => !this.joinedNodes.has(node))) {
      if (link.children.some(({ tag }) => tag === 'all-attributes' || tag === 'attribute' || tag === 'order')) {
        this.notes.add(`The link to ${this.tableOf(link)} only filters: its columns and orders are not in this SQL.`);
      }
    }
  }

  // --- Links ---

  private readLink(node: ModelNode): Link {
    const attributes = new NodeAttributes(node);
    const table = attributes.take(AttributeNames.linkEntity) ?? '';
    const from = attributes.take(AttributeNames.linkFromAttribute) ?? '';
    const to = attributes.take(AttributeNames.linkToAttribute) ?? '';
    const type = attributes.take(AttributeNames.linkType) ?? 'inner';
    attributes.take(AttributeNames.linkAlias);
    this.finish(node, attributes);
    return { table, from, to, type };
  }

  private joinColumns(node: ModelNode, parent: ModelNode, { from, to }: Link): SqlCondition {
    if (!from || !to) {
      return condition('unknown_join() = 1', 'the link has no From or To');
    }
    return condition(`${this.reference(node, from)} = ${this.reference(parent, to)}`);
  }

  /**
   * The JOIN clauses of the links under a table, and what they ask of the WHERE around them. The joins stay flat:
   * an inner link under an outer one leaves rows out.
   */
  private joins(parent: ModelNode): Joins {
    const all = childrenOf(parent, 'link-entity').filter(isJoined).map(node => {
      const own = this.join(node, parent);
      const under = this.joins(node);
      return { lines: [...own.lines, ...under.lines], where: [...own.where, ...under.where] };
    });
    return { lines: all.flatMap(each => each.lines), where: all.flatMap(each => each.where) };
  }

  private join(node: ModelNode, parent: ModelNode): Joins {
    const link = this.readLink(node);
    const on = this.joinColumns(node, parent, link);

    if (link.type === CROSS_APPLY) {
      const where = joined('AND', [on, ...this.restrictions(node)])!;
      return {
        lines: [
          'CROSS APPLY (',
          ...indented([`SELECT TOP 1 * ${sqlComment('which of the rows is the first is not fixed')}`,
            `FROM ${this.source(node)}`, ...clause('WHERE', where)]),
          `) AS ${sqlName(this.aliases.get(node)!)}`
        ],
        where: []
      };
    }
    if (!JOINS[link.type]) {
      this.notes.add(`The link type "${link.type}" is not known: the link to ${link.table} is written as inner.`);
    }
    // A filter of an outer link keeps the row above, a link that only filters leaves it out (seen on Dataverse)
    const outer = link.type === 'outer';
    const all = joined('AND', [on, ...(outer ? this.filtersOf(node) : this.restrictions(node))])!;
    return {
      lines: [`${JOINS[link.type] ?? JOINS['inner']} ${this.source(node)}`, ...indented(prefixed('ON ', conditionLines(all)))],
      where: outer ? this.filteringLinksOf(node) : []
    };
  }

  /** What a row of a table must meet: its filters, and the links that only filter. */
  private restrictions(node: ModelNode): SqlCondition[] {
    return [...this.filtersOf(node), ...this.filteringLinksOf(node)];
  }

  private filtersOf(node: ModelNode): SqlCondition[] {
    return childrenOf(node, 'filter').flatMap(filter => this.filter(filter, node) ?? []);
  }

  private filteringLinksOf(node: ModelNode): SqlCondition[] {
    return childrenOf(node, 'link-entity').filter(link => !isJoined(link)).map(link => this.subquery(link, node));
  }

  /** A link that filters the rows above it: a subquery of them. */
  private subquery(node: ModelNode, parent: ModelNode): SqlCondition {
    const link = this.readLink(node);
    const on = this.joinColumns(node, parent, link);
    const { lines: joins, where: ofJoins } = this.joins(node);
    const restrictions = [...this.restrictions(node), ...ofJoins];

    const select = (column: string, more: readonly string[], where: SqlCondition | null): string[] =>
      indented([`SELECT ${column}`, `FROM ${this.source(node)}`, ...more, ...(where ? clause('WHERE', where) : [])]);
    const exists = (lines: string[], not = '', comment?: string): SqlCondition =>
      ({ lines: [`${not}EXISTS (`, ...lines, ')'], comment });
    const matching = () => select('1', joins, joined('AND', [on, ...restrictions]));

    switch (link.type) {
      case 'not any':
        return exists(matching(), 'NOT ');
      case 'not all':
        return exists(matching(), '', 'not all: FetchXML means the same as any');
      case 'all':
        if (!restrictions.length) {
          this.notes.add(`Dataverse cannot run the all link to ${link.table} without a filter.`);
        }
        return joined('AND', [
          exists(select('1', [], on), '', 'all: there are linked rows,'),
          exists(matching(), 'NOT ', 'and none of them meets the filters')
        ])!;
      case 'in':
        return {
          lines: [
            `${this.reference(parent, link.to)} IN (`,
            ...select(this.reference(node, link.from), joins, joined('AND', restrictions)),
            ')'
          ]
        };
      case 'any':
      case 'exists':
        return exists(matching());
      default:
        this.notes.add(`The link to ${link.table} stands in a filter with the type "${link.type}": it is written as any.`);
        return exists(matching());
    }
  }

  // --- Conditions ---

  private filter(node: ModelNode, owner: ModelNode): SqlCondition | null {
    const attributes = new NodeAttributes(node);
    const type = attributes.take(AttributeNames.filterType) || 'and';
    if (type !== 'and' && type !== 'or') {
      this.reason(node, `The filter type '${type}' is not known: it is written as 'and'.`);
    }
    // A hint of the plan of the query only
    if (attributeValue(node, 'hint') === 'union') {
      attributes.take('hint');
    }
    this.finish(node, attributes);
    if (!hasCriteria(node)) {
      return null;
    }
    return joined(type === 'or' ? 'OR' : 'AND', node.children.map(child => {
      switch (child.tag) {
        case 'condition':
          return this.condition(child, owner);
        case 'filter':
          return this.filter(child, owner);
        case 'link-entity':
          return this.subquery(child, owner);
        default:
          return null;
      }
    }));
  }

  private condition(node: ModelNode, owner: ModelNode): SqlCondition {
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

    if (!column || !operator) {
      this.reason(node, !column ? 'The condition has no attribute.' : 'The condition has no operator.');
      return condition('unknown_condition() = 1', 'a condition without an attribute or an operator');
    }

    const target = this.namedEntity(node, entityName, owner);
    const columnOfTarget = (name: string) => target ? this.reference(target, name) : `${sqlName(entityName!)}.${sqlName(name)}`;
    const reference = columnOfTarget(column);
    const definition = findOperator(operator);
    const name = definition?.value ?? operator;
    const given = () => [...(value === undefined ? [] : [value]), ...values, ...(valueOf === undefined ? [] : [valueOf])];
    const unknown = (why?: string) => placeholder(name, [reference, ...given().map(sqlString)], why);

    if (target && target !== owner && !this.joinedNodes.has(target)) {
      return placeholder(name, [entityName!, column, ...given()].map(sqlString),
        `the link "${entityName}" only filters, so SQL cannot name its columns here`);
    }
    if (!definition) {
      this.reason(node, `The operator '${operator}' is not known.`);
      return unknown();
    }
    if (valueOf !== undefined) {
      const symbol = COMPARISONS[definition.value];
      if (!symbol || value !== undefined || values.length) {
        this.reason(node, 'This comparison of two columns is not one of FetchXML.');
        return unknown();
      }
      return withEmpty(reference, `${symbol} ${this.otherColumn(node, valueOf, columnOfTarget)}`, symbol === '<>');
    }
    const texts = this.valuesOf(node, definition, value, values);
    if (!texts) {
      return unknown();
    }
    return this.operation(definition, reference, target, column, texts);
  }

  /** The column that `valueof` names. Without an alias it is one of the table the condition is about. */
  private otherColumn(node: ModelNode, valueOf: string, columnOfTarget: (name: string) => string): string {
    const { alias, column } = parseColumnReference(valueOf);
    if (!alias) {
      return columnOfTarget(column);
    }
    const main = this.index.main!;
    const named = this.reach(node).linkByAlias(alias) ?? (alias === this.tableOf(main) ? main : undefined);
    return named ? this.reference(named, column) : `${sqlName(alias)}.${sqlName(column)}`;
  }

  private operation(
    definition: OperatorDefinition, reference: string, target: ModelNode | null, column: string, texts: string[]
  ): SqlCondition {
    const operator = definition.value;
    // The type of the column is asked for only when it decides how a value is written
    const kinds = new Set(definition.types.map(kindOfColumn));
    const columnType = target && definition.operand === 'column' && definition.values !== 'none' && kinds.size > 1
      ? this.typeOfColumn(target, column) : undefined;
    const kind: ValueKind | undefined = definition.operand !== 'column' ? definition.operand
      : kinds.size === 1 ? [...kinds][0] : columnType === undefined ? undefined : kindOfColumn(columnType);
    const literals = () => texts.map(text => this.literal(text, kind, columnType));

    if (columnType === AttributeType.DATE_TIME
      || (definition.types.length === 1 && definition.types[0] === AttributeType.DATE_TIME)) {
      this.dates = true;
    }
    if (operator === 'null' || operator === 'not-null') {
      return condition(`${reference} IS ${operator === 'null' ? '' : 'NOT '}NULL`);
    }
    if (columnType === AttributeType.MULTI_SELECT_PICKLIST) {
      return placeholder(`multiselect-${operator}`, [reference, ...literals()], 'multi-select choices have no counterpart in SQL');
    }
    const symbol = COMPARISONS[operator];
    if (symbol) {
      return withEmpty(reference, `${symbol} ${literals()[0]}`, symbol === '<>');
    }
    if (operator === 'in' || operator === 'not-in') {
      return withEmpty(reference, `${operator === 'in' ? '' : 'NOT '}IN (${literals().join(', ')})`, operator === 'not-in');
    }
    if (operator === 'between' || operator === 'not-between') {
      const [low, high] = literals();
      return withEmpty(reference, `${operator === 'between' ? '' : 'NOT '}BETWEEN ${low} AND ${high}`, operator === 'not-between');
    }
    if (PATTERNS[operator]) {
      const negated = operator.startsWith('not-');
      return withEmpty(reference, `${negated ? 'NOT ' : ''}LIKE ${sqlString(PATTERNS[operator](texts[0]))}`, negated);
    }
    if (DAY_COMPARISONS[operator]) {
      const day = sqlDate(texts[0]);
      return condition(`CAST(${reference} AS date) ${DAY_COMPARISONS[operator]} `
        + (/\d:\d/.test(texts[0]) ? `CAST(${day} AS date)` : day));
    }
    return this.userCondition(operator, reference) ?? this.dateCondition(operator, reference, literals())
      ?? placeholder(operator, [reference, ...literals()]);
  }

  private userCondition(operator: string, reference: string): SqlCondition | null {
    const user = (of: SqlCondition) => {
      this.variables.add('userId');
      return of;
    };
    switch (operator) {
      case 'eq-userid':
        return user(condition(`${reference} = @userId`));
      case 'ne-userid':
        return user(withEmpty(reference, '<> @userId', true));
      case 'eq-businessid':
        return user(condition(`${reference} = ${BUSINESS_UNIT}`));
      case 'ne-businessid':
        return user(withEmpty(reference, `<> ${BUSINESS_UNIT}`, true));
      case 'eq-userteams':
        return user(condition(`${reference} IN ${TEAMS}`));
      case 'eq-useroruserteams':
        return user(condition(`(${reference} = @userId OR ${reference} IN ${TEAMS})`));
      case 'eq-useroruserhierarchy':
      case 'eq-useroruserhierarchyandteams':
        return user(placeholder(operator, [reference, '@userId']));
      case 'eq-userlanguage':
        this.variables.add('userLanguage');
        return condition(`${reference} = @userLanguage`);
      default:
        return null;
    }
  }

  private dateCondition(operator: string, reference: string, literals: string[]): SqlCondition | null {
    const date = relativeDate(operator, reference, literals[0]);
    if (!date) {
      return null;
    }
    date.variables.forEach(variable => this.variables.add(variable));
    const comment = [operator, ...literals].join(' ') + (date.approximate ? ', approximate' : '');
    return condition(date.text, comment);
  }

  /** The value in the type of the column, or in quotes when the type is not known or the text is not of it. */
  private literal(text: string, kind: ValueKind | undefined, columnType: string | undefined): string {
    const value = text.trim();
    this.untyped ||= kind === undefined;
    // A column of an unknown type may hold dates, and a text is rarely written as a date with a time
    if (kind === undefined || kind === 'date' || kind === 'day') {
      return sqlDate(text);
    }
    const whole = columnType === AttributeType.BIG_INT && /^[+-]?\d{1,19}$/.test(value);
    if (whole) {
      return `${BigInt(value)}`;
    }
    if (kind === 'text' || !value || checkValueFormat(kind, value)) {
      return sqlString(text);
    }
    if (kind === 'guid') {
      return sqlString(recordIdOf(value)!);
    }
    if (kind === 'boolean') {
      return booleanCode(value)!;
    }
    const number = odataLiteral(value, kind);
    return 'text' in number ? number.text : sqlString(text);
  }

  // --- Orders ---

  /** The orders of the entity, then those of the links: the order of FetchXML. */
  private orders(entity: ModelNode): Item[] {
    return this.joinedSources(entity).flatMap(owner => childrenOf(owner, 'order').flatMap(node => this.order(node, owner)));
  }

  private order(node: ModelNode, owner: ModelNode): Item[] {
    const attributes = new NodeAttributes(node);
    const entityName = attributes.take(AttributeNames.orderEntity);
    const column = attributes.take(AttributeNames.orderAttribute);
    const alias = attributes.take(AttributeNames.orderAlias);
    const direction = this.flag(node, attributes, AttributeNames.orderDescending) ? ' DESC' : '';
    this.finish(node, attributes);

    if (column === undefined || this.aggregate) {
      if (alias === undefined) {
        this.reason(node, 'The order names no column.');
        return [];
      }
      const found = this.aliased.get(alias.toLowerCase());
      const name = found?.byValue ? this.sortedByName(found.owner, found.column) : null;
      // A column outside GROUP BY has to stand in a function
      return [name?.column
        ? { text: `MIN(${this.reference(found!.owner, name.column)})${direction}`, comment: `${alias} is sorted by its name` }
        : { text: `${sqlName(alias)}${direction}`, ...(name && { comment: name.comment }) }];
    }

    const target = this.namedEntity(node, entityName, owner);
    if (!target) {
      return [{ text: `${sqlName(entityName!)}.${sqlName(column)}${direction}` }];
    }
    if (!this.joinedNodes.has(target)) {
      this.notes.add(`The order by ${column} of "${entityName}" is not written: that link only filters.`);
      return [];
    }
    const name = this.sortedByName(target, column);
    const sorted = name.column ?? column;
    if (this.distinct) {
      this.selectForOrder(target, column, sorted);
    }
    return [{ text: `${this.orderReference(target, sorted)}${direction}`, comment: name.comment }];
  }

  /**
   * SQL sorts a DISTINCT only by columns it selects. FetchXML counts an ordered column into its distinct rows too
   * (seen on Dataverse), but does not return it.
   */
  private selectForOrder(node: ModelNode, ...columns: string[]): void {
    for (const column of columns) {
      const key = this.columnKey(node, column);
      if (!this.starred.has(node) && !this.selected.has(key)) {
        this.selected.add(key);
        this.selectedForOrder.push({
          text: this.reference(node, column), comment: 'selected for ORDER BY only: FetchXML does not return it'
        });
      }
    }
  }

  /** ORDER BY reads a name without a table as an alias of the SELECT list first, FetchXML as a column. */
  private orderReference(node: ModelNode, column: string): string {
    const shadowed = !this.index.links.length && this.otherNames.has(column.toLowerCase());
    return shadowed ? `${sqlName(this.aliases.get(node)!)}.${sqlName(column)}` : this.reference(node, column);
  }

  /** The column FetchXML sorts by in place of this one: the name of a choice, a yes/no or a lookup. */
  private sortedByName(node: ModelNode, column: string): { column?: string; comment?: string } {
    const columns = this.columnsOf(node);
    const found = columns && findByNameInAnyCase(columns, column);
    if (!found) {
      return { comment: 'FetchXML sorts a choice, a yes/no or a lookup by its name' };
    }
    const type = found.attributeType;
    if (type === AttributeType.MULTI_SELECT_PICKLIST) {
      return { comment: 'multi-select choices cannot be sorted in SQL' };
    }
    return LOOKUP_TYPES.includes(type) || (LABEL_SORTED_TYPES.includes(type) && !this.rawChoiceOrder)
      ? { column: `${found.logicalName}name` } : {};
  }
}

/** SQL Server rejects a column that stands twice in ORDER BY, and only the first one sorts. */
function withoutRepeats(orders: readonly Item[]): Item[] {
  const byColumn = new Map<string, Item>();
  for (const order of orders) {
    const column = order.text.replace(/ DESC$/, '').toLowerCase();
    if (!byColumn.has(column)) {
      byColumn.set(column, order);
    }
  }
  return [...byColumn.values()];
}

/** A function that SQL does not have, with the name of the operator: the AND and OR around it stay readable. */
function placeholder(operator: string, parameters: string[], why = 'SQL has no such function'): SqlCondition {
  return condition(`${sqlName(operator.replace(/-/g, '_'))}(${parameters.join(', ')}) = 1`, `${operator}: ${why}`);
}

/** A negation of FetchXML keeps the rows without a value, SQL does not. */
function withEmpty(column: string, comparison: string, keepsEmpty: boolean): SqlCondition {
  return condition(keepsEmpty ? `(${column} ${comparison} OR ${column} IS NULL)` : `${column} ${comparison}`);
}

/** Before the comment of the last line, if it has one. */
function withSemicolon(line: string): string {
  return line.includes(' -- ') ? `${line}\n;` : `${line};`;
}

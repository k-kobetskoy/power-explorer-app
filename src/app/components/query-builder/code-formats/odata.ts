/**
 * The query as the parts of an OData 4 request to the Dataverse Web API. It works with a list of what it can say, as
 * the QueryExpression converter does: what is not on the list and changes the result is a reason.
 *
 * Dataverse answers some forms with other rows and no error, so a form is used only when it was seen to give the rows
 * of FetchXML: research note 2026-12-28-PER-351-odata-sandbox-facts.md. In short, a path goes through one lookup at
 * most, takes no query function, and lambdas are not nested.
 */
import { EntityModel } from '../../../models/incoming/environment/entity-model';
import { AttributeModel } from '../../../models/incoming/attrubute/attribute-model';
import { LinkEntityResponseModel, RelationshipModel } from '../../../models/incoming/link/link-entity-response-model';
import { entityNamesOf } from '../core/entity-names';
import { Metadata, findByName, findByNameInAnyCase } from '../core/metadata';
import { ModelNode, attributeValue } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { AttributeNames } from '../models/constants/attribute-names';
import { comparesColumns, parseColumnReference } from '../models/constants/column-comparison';
import { OperatorDefinition, findOperator } from '../models/constants/condition-operators';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { checkValueFormat, kindOfColumn, recordIdOf } from '../models/constants/value-format';
import { isFilterLinkType } from '../models/filtering-link';
import { CodeNeed, CodeReason, DateZone } from './code-format';
import { CONDITION_OPERATOR_NAMES } from './condition-operator-names';
import { ODataDate, likePattern, odataDate, odataLiteral, quoted } from './odata-literals';
import { NodeAttributes, QueryReading, addReason, childrenOf, hasCriteria } from './query-reading';
import { utcOfLocalTime } from './time-zone';

export interface ODataAlias {
  readonly column: string;
  readonly alias: string;
}

export interface ODataQuery {
  /** The logical name of the main table. */
  readonly table: string;
  readonly entitySet: string;
  /** The values of the OData options, not encoded. Null when the query needs no such option. */
  readonly select: string | null;
  readonly filter: string | null;
  readonly orderby: string | null;
  readonly expand: string | null;
  readonly top: number | null;
  /** The page size, which is a header of the request and no part of it. */
  readonly pageSize: number | null;
  readonly totalCount: boolean;
  /** A date of the query has a time and no time zone, so it was written for the zone of the options. */
  readonly localDates: boolean;
  /** Columns that keep their own name. */
  readonly aliases: readonly ODataAlias[];
  /** The tables whose rows come as a list inside a row. */
  readonly lists: readonly string[];
  /** What OData says and the action List rows of Power Automate cannot take. */
  readonly listRowsReasons: readonly CodeReason[];
}

export type ODataResult =
  | { readonly kind: 'query'; readonly query: ODataQuery }
  | { readonly kind: 'reasons'; readonly reasons: readonly CodeReason[]; readonly listRowsReasons: readonly CodeReason[] }
  | { readonly kind: 'needs'; readonly needs: readonly CodeNeed[] };

export interface ODataOptions {
  /** UTC without one. */
  readonly dateZone?: DateZone;
  /** How a text of the query is written inside its quotes, before the quotes are doubled. */
  readonly escapeText?: (text: string) => string;
}

/** Limits of the Web API: https://learn.microsoft.com/power-apps/developer/data-platform/webapi/query/overview */
const MAX_CONDITIONS = 500;
const MAX_EXPANDS = 15;
/** No record was created before the first date that Dataverse holds. */
const FIRST_DATE = '1753-01-01T00:00:00Z';

/** Attributes that do not change what a query returns. */
const HARMLESS_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  'fetch': ['version', 'mapping', 'no-lock', 'output-format', 'latematerialize', 'options', 'aggregatelimit'],
  'entity': ['alias', 'enableprefiltering', 'prefilterparametername'],
  'attribute': ['addedby', 'build'],
  'link-entity': ['intersect', 'visible', 'enableprefiltering', 'prefilterparametername'],
  'filter': ['hint'],
  'condition': ['uiname', 'uitype', 'uihidden'],
  'value': ['uiname', 'uitype']
};

const UNSUPPORTED_ATTRIBUTES: Readonly<Record<string, string>> = {
  'datasource': 'OData cannot read another data source (datasource).',
  'paging-cookie': 'OData takes no paging cookie.',
  'isquickfindfields': 'OData has no quick find filter.'
};

const LINK_TYPES = ['inner', 'outer', 'any', 'not any', 'all', 'not all', 'exists', 'in'];

const LOOKUP_TYPES: readonly string[] = [AttributeType.LOOKUP, AttributeType.OWNER, AttributeType.CUSTOMER];
const NOT_PROPERTY_TYPES: readonly string[] = [AttributeType.VIRTUAL, AttributeType.PARTY_LIST];
const TEXT_TYPES: readonly string[] = [AttributeType.STRING, AttributeType.MEMO];
/** A condition can only ask whether these are empty. */
const NOT_COMPARED_TYPES: readonly string[] = [
  AttributeType.ENTITY_NAME, AttributeType.CALENDAR_RULES, AttributeType.MANAGED_PROPERTY, AttributeType.FILE, AttributeType.IMAGE
];
const SORTABLE_TYPES: readonly string[] = [
  AttributeType.STRING, AttributeType.INTEGER, AttributeType.DECIMAL, AttributeType.MONEY, AttributeType.DOUBLE,
  AttributeType.BIG_INT, AttributeType.DATE_TIME, AttributeType.UNIQUE_IDENTIFIER, ...LOOKUP_TYPES
];
/** FetchXML sorts these by their labels, unless `useraworderby` says otherwise. */
const LABEL_SORTED_TYPES: readonly string[] = [
  AttributeType.PICKLIST, AttributeType.STATE, AttributeType.STATUS, AttributeType.BOOLEAN
];
/** Columns of one group were seen to compare with each other. Dataverse refuses the others. */
const COMPARABLE_GROUPS: readonly (readonly string[])[] = [
  [AttributeType.STRING], [AttributeType.DECIMAL, AttributeType.MONEY], [AttributeType.DATE_TIME]
];

const COMPARISONS: Readonly<Record<string, string>> = {
  'eq': 'eq', 'ne': 'ne', 'neq': 'ne', 'gt': 'gt', 'ge': 'ge', 'lt': 'lt', 'le': 'le'
};
const TEXT_FUNCTIONS: Readonly<Record<string, string>> = {
  'begins-with': 'startswith', 'not-begin-with': 'not startswith', 'ends-with': 'endswith', 'not-end-with': 'not endswith'
};
const DAY_OPERATORS = ['on', 'on-or-after', 'on-or-before'];

/** A condition, or several joined with one word. */
interface Expression {
  readonly text: string;
  readonly joinedBy?: 'and' | 'or';
}

/** The place a condition is written in. */
interface Scope {
  /** What stands before a column: nothing, the variable of a lambda, a lookup. */
  readonly prefix: string;
  readonly inLambda?: true;
  /** In the `$filter` of an `$expand`. */
  readonly inExpand?: true;
  readonly behindLookup?: true;
  /** In the `$filter` of an expanded lookup. */
  readonly inLookupExpand?: true;
}

const MAIN: Scope = { prefix: '' };

interface Table {
  readonly node: ModelNode;
  readonly name: string;
  readonly entity: EntityModel;
}

interface Join {
  readonly kind: 'lookup' | 'list' | 'manyMany';
  /** The navigation property. */
  readonly nav: string;
  readonly target: Table;
  readonly type: string;
  /** The lookup column of the row above, for a lookup. */
  readonly lookupColumn?: string;
  /** The lookup also leads to other tables. */
  readonly severalTables?: boolean;
}

/** Where an `$expand` stands: at the top, or inside the expand of a join of this kind. */
type Place = 'main' | Join['kind'];

interface Column {
  readonly name: string;
  /** The name of the property in the Web API. */
  readonly property: string;
  readonly type: string;
}

export function convertToOData(tree: ModelNode, metadata: Metadata, options: ODataOptions = {}): ODataResult {
  return new ODataConversion(tree, metadata, options).convert();
}

/** Takes the running tree: turned-off nodes and comments are already gone. */
class ODataConversion extends QueryReading {
  private readonly listRowsReasons: CodeReason[] = [];
  private readonly aliases: ODataAlias[] = [];
  private readonly lists: string[] = [];
  private readonly joins = new Map<ModelNode, Join | null>();
  private conditions = 0;
  private expands = 0;
  private rawChoiceOrder = false;
  private localDates = false;
  private main: Table | undefined;

  constructor(private readonly tree: ModelNode, private readonly metadata: Metadata, private readonly options: ODataOptions) {
    const index = indexOf(tree);
    super(index, entityNamesOf(index));
  }

  convert(): ODataResult {
    const query = this.query();
    if (this.reasons.length) {
      return { kind: 'reasons', reasons: this.sorted(this.reasons), listRowsReasons: this.sorted(this.listRowsReasons) };
    }
    if (this.needs.size || !query) {
      return { kind: 'needs', needs: [...this.needs.values()] };
    }
    return { kind: 'query', query };
  }

  private query(): ODataQuery | null {
    const fetch = this.tree;
    const entity = this.index.main;
    if (!entity || !this.tableOf(entity)) {
      this.reason(entity ?? fetch, 'The query needs an entity.');
      return null;
    }

    const attributes = new NodeAttributes(fetch);
    if (this.flag(fetch, attributes, AttributeNames.rootAggregate)) {
      // The columns and orders of an aggregate query mean something else, so there is nothing more to say about them
      this.reason(fetch, 'OData does not translate aggregates.');
      return null;
    }
    if (this.flag(fetch, attributes, AttributeNames.rootDistinct)) {
      this.reason(fetch, 'OData has no distinct.');
    }
    const top = this.wholeNumber(fetch, attributes, AttributeNames.rootTop) ?? null;
    const pageSize = this.wholeNumber(fetch, attributes, AttributeNames.rootRecordsPerPage) ?? null;
    const page = this.wholeNumber(fetch, attributes, AttributeNames.rootPage);
    if (page !== undefined && page > 1) {
      this.reason(fetch, 'OData has no page numbers: it gives the first page only.');
    }
    const totalCount = this.flag(fetch, attributes, AttributeNames.rootTotalRecordsCount);
    this.rawChoiceOrder = this.flag(fetch, attributes, 'useraworderby');
    this.finish(fetch, attributes);

    const entityAttributes = new NodeAttributes(entity);
    entityAttributes.take(AttributeNames.entityName);
    this.finish(entity, entityAttributes);

    this.main = this.table(entity);
    if (!this.main) {
      return null;
    }
    const main = this.main;

    const columns = this.columns(main);
    // Without attributes FetchXML returns every column, but only the primary key when a link names a column
    const linkNamesColumn = this.index.active.some(node => node.tag === 'attribute');
    const select = columns ?? (linkNamesColumn && !childrenOf(entity, 'all-attributes').length ? this.primaryKey(main) : null);

    const orders = this.orders(main);
    // FetchXML sorts by the primary key when there is no order. It matters as soon as only a part of the rows comes back
    if (!orders.length && (top !== null || pageSize !== null) && !this.index.active.some(node => node.tag === 'order')) {
      orders.push(...this.primaryKey(main) ?? []);
    }

    const filter = this.rowCondition(main, MAIN);
    const expand = this.expandsOf(main, 'main', childrenOf(entity, 'order').length > 0);

    if (this.conditions > MAX_CONDITIONS) {
      this.reason(fetch, `OData takes ${MAX_CONDITIONS} conditions at most.`);
    }
    if (this.expands > MAX_EXPANDS) {
      this.reason(fetch, `OData takes ${MAX_EXPANDS} expanded links at most.`);
    }

    return {
      table: main.name,
      entitySet: main.entity.entitySetName,
      select: select?.join(',') ?? null,
      filter: filter?.text ?? null,
      orderby: orders.length ? orders.join(',') : null,
      expand: expand.length ? expand.join(',') : null,
      top,
      pageSize,
      totalCount,
      localDates: this.localDates,
      aliases: this.aliases,
      lists: [...new Set(this.lists)],
      listRowsReasons: this.sorted(this.listRowsReasons)
    };
  }

  // --- Reading ---

  /** What is left of the attributes of a node has no place in the request. */
  private finish(node: ModelNode, attributes: NodeAttributes): void {
    for (const name of attributes.rest) {
      if (!HARMLESS_ATTRIBUTES[node.tag]?.includes(name)) {
        this.reason(node, UNSUPPORTED_ATTRIBUTES[name] ?? `OData has no counterpart of the attribute '${name}'.`);
      }
    }
  }

  private table(node: ModelNode): Table | undefined {
    const name = this.tableOf(node);
    const entities = this.read({ kind: 'entities' }, this.metadata.entities());
    if (!entities) {
      return undefined;
    }
    const entity = findByNameInAnyCase(entities, name);
    if (!entity) {
      this.reason(node, `This environment has no table '${name}'.`);
      return undefined;
    }
    return { node, name: entity.logicalName, entity };
  }

  private primaryKey({ node, name, entity }: Table): string[] | null {
    if (!entity.primaryIdAttribute) {
      this.reason(node, `The primary key of '${name}' is unknown, and the request needs it.`);
      return null;
    }
    return [entity.primaryIdAttribute];
  }

  private column(node: ModelNode, table: Table, name: string): Column | null {
    const columns: readonly AttributeModel[] | undefined = this.read(
      { kind: 'columns', entityName: table.name }, this.metadata.columns(table.name));
    if (!columns) {
      return null;
    }
    const column = findByNameInAnyCase(columns, name);
    if (!column) {
      this.reason(node, `'${name}' is not a column of ${table.name}.`);
      return null;
    }
    const { logicalName, attributeType: type, attributeOf } = column;
    // `owneridname` and the like are in the answer of the Web API as annotations of their column
    if (attributeOf || NOT_PROPERTY_TYPES.includes(type)) {
      this.reason(node, `OData has no column '${logicalName}'.`);
      return null;
    }
    return { name: logicalName, type, property: LOOKUP_TYPES.includes(type) ? `_${logicalName}_value` : logicalName };
  }

  /** The properties the attributes of an entity or a link-entity name, or null for all of them or none. */
  private columns(table: Table): string[] | null {
    const all = childrenOf(table.node, 'all-attributes');
    all.forEach(node => this.finish(node, new NodeAttributes(node)));

    const properties = childrenOf(table.node, 'attribute').flatMap(node => {
      const attributes = new NodeAttributes(node);
      const name = attributes.take(AttributeNames.attributeName);
      const alias = attributes.take(AttributeNames.attributeAlias);
      this.finish(node, attributes);
      if (!name) {
        this.reason(node, 'The attribute has no name.');
        return [];
      }
      if (alias !== undefined && alias !== name) {
        this.aliases.push({ column: name, alias });
      }
      const column = this.column(node, table, name);
      return column ? [column.property] : [];
    });
    return all.length || !properties.length ? null : [...new Set(properties)];
  }

  // --- Links ---

  /** How a link-entity joins the table above it, by the relationships of that table. */
  private join(node: ModelNode, owner: Table): Join | null {
    let join = this.joins.get(node);
    if (join === undefined) {
      join = this.readJoin(node, owner);
      this.joins.set(node, join);
    }
    return join;
  }

  private readJoin(node: ModelNode, owner: Table): Join | null {
    const attributes = new NodeAttributes(node);
    const name = attributes.take(AttributeNames.linkEntity)?.toLowerCase();
    const from = attributes.take(AttributeNames.linkFromAttribute)?.toLowerCase();
    const to = attributes.take(AttributeNames.linkToAttribute)?.toLowerCase();
    const type = attributes.take(AttributeNames.linkType) ?? 'inner';
    // The alias names the columns of the link in the answer of FetchXML, nothing else
    attributes.take(AttributeNames.linkAlias);
    this.finish(node, attributes);

    if (!name || !from || !to) {
      this.reason(node, 'OData needs the name, From and To of a link-entity.');
      return null;
    }
    if (!LINK_TYPES.includes(type)) {
      this.reason(node, `OData has no link of the type '${type}'.`);
      return null;
    }
    const relationships: LinkEntityResponseModel | undefined = this.read(
      { kind: 'relationships', entityName: owner.name }, this.metadata.relationships(owner.name));
    if (!relationships) {
      return null;
    }

    const lookup = relationships.ManyToOneRelationships.find(relationship =>
      sameRelationship(relationship, { table: owner.name, column: to }, { table: name, column: from }));
    if (lookup) {
      const tables = relationships.ManyToOneRelationships
        .filter(relationship => relationship.ReferencingAttribute.toLowerCase() === to);
      const join = this.joinTo(node, 'lookup', lookup.ReferencingEntityNavigationPropertyName, node, type, to);
      return join && { ...join, severalTables: tables.length > 1 };
    }
    const list = relationships.OneToManyRelationships.find(relationship =>
      sameRelationship(relationship, { table: name, column: from }, { table: owner.name, column: to }));
    if (list) {
      return this.joinTo(node, 'list', list.ReferencedEntityNavigationPropertyName, node, type);
    }
    return this.manyToMany(node, owner, relationships, { name, from, to, type });
  }

  /** The pair of link-entities of an N:N relationship: the intersect table, and the other table under it. */
  private manyToMany(
    node: ModelNode, owner: Table, relationships: LinkEntityResponseModel,
    link: { name: string; from: string; to: string; type: string }
  ): Join | null {
    const ownKey = owner.entity.primaryIdAttribute?.toLowerCase();
    const sides = (relationships.ManyToManyRelationships ?? [])
      .filter(relationship => relationship.IntersectEntityName.toLowerCase() === link.name && link.to === ownKey)
      .flatMap(relationship => [
        {
          own: relationship.Entity1LogicalName, ownColumn: relationship.Entity1IntersectAttribute,
          nav: relationship.Entity1NavigationPropertyName,
          other: relationship.Entity2LogicalName, otherColumn: relationship.Entity2IntersectAttribute
        },
        {
          own: relationship.Entity2LogicalName, ownColumn: relationship.Entity2IntersectAttribute,
          nav: relationship.Entity2NavigationPropertyName,
          other: relationship.Entity1LogicalName, otherColumn: relationship.Entity1IntersectAttribute
        }
      ])
      .filter(side => side.own.toLowerCase() === owner.name.toLowerCase() && side.ownColumn.toLowerCase() === link.from);

    if (!sides.length) {
      this.reason(node, `No relationship of ${owner.name} joins '${link.name}' on From '${link.from}' and To '${link.to}'.`);
      return null;
    }

    const [child, ...more] = childrenOf(node, 'link-entity');
    const other = node.children.some(({ tag }) => tag !== 'link-entity') || more.length || !child
      ? undefined : sides.find(side => side.other.toLowerCase() === this.tableOf(child).toLowerCase()
        && (attributeValue(child, AttributeNames.linkToAttribute) ?? '').toLowerCase() === side.otherColumn.toLowerCase());
    if (!other?.nav) {
      this.reason(node, `OData has no rows of the intersect table '${link.name}': it only links the table behind it, `
        + 'with no columns or filters of its own.');
      return null;
    }

    const attributes = new NodeAttributes(child);
    attributes.take(AttributeNames.linkEntity);
    attributes.take(AttributeNames.linkToAttribute);
    attributes.take(AttributeNames.linkAlias);
    const from = attributes.take(AttributeNames.linkFromAttribute)?.toLowerCase();
    const childType = attributes.take(AttributeNames.linkType) ?? 'inner';
    this.finish(child, attributes);

    const join = this.joinTo(node, 'manyMany', other.nav, child, link.type);
    if (!join) {
      return null;
    }
    if (from !== join.target.entity.primaryIdAttribute?.toLowerCase()) {
      this.reason(child, `OData joins '${join.target.name}' of a many to many link by its primary key only.`);
    }
    const expected = isJoining(link.type) ? link.type : 'inner';
    if (childType !== expected) {
      this.reason(child, `OData needs the type '${expected}' on the second link of a many to many pair.`);
    }
    return join;
  }

  private joinTo(
    node: ModelNode, kind: Join['kind'], nav: string, targetNode: ModelNode, type: string, lookupColumn?: string
  ): Join | null {
    const target = this.table(targetNode);
    if (target && !nav) {
      this.reason(node, `Dataverse gives no navigation property for the link to '${target.name}'.`);
      return null;
    }
    return target ? { kind, nav, target, type, ...(lookupColumn && { lookupColumn }) } : null;
  }

  // --- Expand ---

  /** The `$expand` items of the links of a table. `sorted`: the query has orders of its own on the main table. */
  private expandsOf(owner: Table, place: Place, sorted: boolean): string[] {
    const navs = new Set<string>();
    return childrenOf(owner.node, 'link-entity').flatMap(node => {
      if (!isJoining(typeOf(node))) {
        return [];
      }
      const item = this.expand(node, owner, place, sorted);
      if (!item) {
        return [];
      }
      if (navs.has(item.nav)) {
        this.reason(node, `OData expands '${item.nav}' once, and two links use it.`);
      }
      navs.add(item.nav);
      this.expands++;
      return [item.text];
    });
  }

  private expand(node: ModelNode, owner: Table, place: Place, sorted: boolean): { nav: string; text: string } | null {
    const join = this.join(node, owner);
    if (!join) {
      return null;
    }
    const { kind, target, type } = join;
    const list = kind !== 'lookup';
    const outer = type === 'outer';
    // The second link of an N:N pair is the link of the target table
    const links = childrenOf(target.node, 'link-entity');

    if (outer && (links.some(link => !isOuter(link)) || hasLinkInFilter(target.node))) {
      this.reason(target.node, 'OData cannot say a link that filters the rows of an outer link.');
      return null;
    }

    const columns = this.columns(target);
    const orders = childrenOf(target.node, 'order');
    let orderby: string[] = [];
    if (orders.length) {
      if (!list) {
        this.reason(orders[0], 'OData cannot sort by a column of a related table.');
      } else if (place !== 'main' || !sorted) {
        this.reason(orders[0], 'OData sorts a list only inside its row: the query needs an order of its own, '
          + 'and the list must not be inside another link.');
      } else {
        orderby = this.orders(target);
      }
    }

    const nested = this.expandsOf(target, kind, sorted);
    if (kind === 'manyMany' && nested.length) {
      this.reason(target.node, 'OData cannot expand a link under a many to many link.');
    }
    if (!list && columns === null && !childrenOf(target.node, 'all-attributes').length && !nested.length) {
      // A lookup without columns adds nothing to the answer. An inner one still leaves rows out, see `rowCondition`
      return null;
    }

    const select = columns ?? (childrenOf(target.node, 'all-attributes').length ? null : this.primaryKey(target));
    // An inner lookup is filtered by the row above, so the expanded record needs no filter
    const filter = list || outer
      ? this.rowCondition(target, { prefix: '', inExpand: true, ...(!list && { inLookupExpand: true as const }) }) : null;
    if (list) {
      this.lists.push(target.name);
    }

    const parts = [
      ...(select ? [`$select=${select.join(',')}`] : []),
      ...(filter ? [`$filter=${filter.text}`] : []),
      ...(orderby.length ? [`$orderby=${orderby.join(',')}`] : []),
      ...(nested.length ? [`$expand=${nested.join(',')}`] : [])
    ];
    return { nav: join.nav, text: parts.length ? `${join.nav}(${parts.join(';')})` : join.nav };
  }

  // --- Conditions ---

  /** What a row of this table must meet: its filters, and the links that leave rows out. */
  private rowCondition(owner: Table, scope: Scope): Expression | null {
    return join('and', [
      ...childrenOf(owner.node, 'filter').map(filter => this.filter(filter, owner, scope)),
      ...childrenOf(owner.node, 'link-entity')
        .filter(node => !isOuter(node))
        .map(node => this.linkCondition(node, owner, scope))
    ]);
  }

  private filter(node: ModelNode, owner: Table, scope: Scope): Expression | null {
    const attributes = new NodeAttributes(node);
    const type = attributes.take(AttributeNames.filterType) || 'and';
    if (type !== 'and' && type !== 'or') {
      this.reason(node, `OData has no filter of the type '${type}'.`);
    }
    this.finish(node, attributes);
    if (!hasCriteria(node)) {
      return null;
    }
    return join(type === 'or' ? 'or' : 'and', node.children.map(child => {
      switch (child.tag) {
        case 'condition':
          return this.condition(child, owner, scope);
        case 'filter':
          return this.filter(child, owner, scope);
        case 'link-entity':
          if (!isFilterLinkType(typeOf(child))) {
            this.reason(child, 'A link-entity in a filter needs the type any, not any, all or not all.');
            return null;
          }
          return this.linkCondition(child, owner, scope);
        default:
          return null;
      }
    }));
  }

  /** What a link asks of the row above it. */
  private linkCondition(node: ModelNode, owner: Table, scope: Scope): Expression | null {
    const found = this.join(node, owner);
    if (!found) {
      return null;
    }
    const { kind, nav, target, type } = found;

    if (!isJoining(type)) {
      const holder = kind === 'manyMany' ? [node, target.node] : [node];
      for (const link of holder) {
        for (const child of link.children.filter(({ tag }) => tag === 'all-attributes' || tag === 'attribute' || tag === 'order')) {
          this.reason(child, `The link to '${target.name}' only filters, so it cannot return or sort columns.`);
        }
      }
    }

    if (kind === 'lookup') {
      return this.lookupCondition(node, found, scope);
    }
    if (scope.inLambda || scope.inExpand || scope.behindLookup) {
      this.reason(node, 'OData cannot filter by a list that is inside another list or behind a lookup.');
      return null;
    }
    const body = this.rowCondition(target, { prefix: 'o/', inLambda: true });
    const any = (condition: Expression | null) => `${nav}/any(${condition ? `o:${condition.text}` : ''})`;
    this.conditions++;

    switch (type) {
      case 'not any':
        return { text: `not ${any(body)}` };
      case 'all':
        // `all` of FetchXML: there are linked rows, and none of them meets the filters
        if (!body) {
          this.reason(node, `Dataverse cannot run an 'all' link without a filter.`);
          return null;
        }
        return join('and', [{ text: any(null) }, { text: `not ${any(body)}` }]);
      default:
        return { text: any(body) };
    }
  }

  private lookupCondition(
    node: ModelNode, { nav, target, type, lookupColumn, severalTables }: Join, scope: Scope
  ): Expression | null {
    if (scope.behindLookup || scope.inLookupExpand) {
      this.reason(node, 'OData cannot filter through two lookups.');
      return null;
    }
    if (type === 'all') {
      this.reason(node, `OData cannot say an 'all' link over a lookup.`);
      return null;
    }
    const value = `${scope.prefix}_${lookupColumn}_value`;
    // The value of such a lookup is also set for a record of another table, so the record itself is asked for
    const record = severalTables ? this.recordCondition(node, nav, target, lookupColumn!, scope) : `${value} ne null`;
    if (!record) {
      return null;
    }
    this.conditions++;
    const body = this.rowCondition(target, { ...scope, prefix: `${scope.prefix}${nav}/`, behindLookup: true });
    if (body && (scope.inLambda || scope.inExpand)) {
      this.reason(node, 'OData cannot filter by a lookup inside a list.');
      return null;
    }
    if (type === 'not any') {
      if (body) {
        this.reason(node, `OData cannot say a 'not any' link over a lookup with a filter.`);
        return null;
      }
      return { text: severalTables ? `not (${record})` : `${value} eq null` };
    }
    // Without the guard a row with an empty lookup meets `ne` and the other negations
    return join('and', [{ text: record }, body]);
  }

  /**
   * True only with a record of this table behind a lookup of several tables. The key at the end of the path is the
   * value of the lookup, and `ne null` on a path is true also without a record: a comparison with a value is not.
   */
  private recordCondition(node: ModelNode, nav: string, target: Table, lookupColumn: string, scope: Scope): string | null {
    if (scope.inLambda || scope.inExpand) {
      this.reason(node, `'${lookupColumn}' leads to several tables, and OData cannot filter by one of them inside a list.`);
      return null;
    }
    const columns = this.read({ kind: 'columns', entityName: target.name }, this.metadata.columns(target.name));
    if (!columns) {
      return null;
    }
    if (!findByName(columns, 'createdon')) {
      this.reason(node, `'${lookupColumn}' leads to several tables, and '${target.name}' has no createdon column to tell `
        + 'its records by.');
      return null;
    }
    return `${scope.prefix}${nav}/createdon gt ${FIRST_DATE}`;
  }

  private condition(node: ModelNode, owner: Table, scope: Scope): Expression | null {
    const attributes = new NodeAttributes(node);
    const entityName = attributes.take(AttributeNames.conditionEntity);
    const name = attributes.take(AttributeNames.conditionAttribute);
    const operator = attributes.take(AttributeNames.conditionOperator);
    const value = attributes.take(AttributeNames.conditionValue);
    const valueOf = attributes.take(AttributeNames.conditionValueOf);
    this.finish(node, attributes);
    const values = childrenOf(node, 'value').map(child => {
      this.finish(child, new NodeAttributes(child));
      return attributeValue(child, AttributeNames.valueInnerText) ?? '';
    });

    const definition = findOperator(operator);
    if (!name || !definition) {
      this.reason(node, !name ? 'The condition has no attribute.'
        : !operator ? 'The condition has no operator.' : `OData has no counterpart of the operator '${operator}'.`);
      return null;
    }
    const target = this.namedEntity(node, entityName, owner.node);
    if (!target) {
      return null;
    }
    let table = owner;
    let place = scope;
    if (target !== owner.node) {
      const linked = this.linkedTable(node, target, scope);
      if (!linked) {
        return null;
      }
      ({ table, scope: place } = linked);
    }
    const column = this.column(node, table, name);
    if (!column) {
      return null;
    }
    this.conditions++;

    if (valueOf !== undefined) {
      if (value !== undefined || values.length) {
        this.reason(node, 'A condition compares with a column or with a value, not with both.');
      }
      return this.comparison(node, table, column, definition, valueOf, place);
    }
    const texts = this.valuesOf(node, definition, value, values);
    return texts && this.operation(node, table, column, definition, texts, place);
  }

  /**
   * The table of a condition that names a link with `entityname`. It is said only for an inner lookup of the main
   * table, where the joined record is the one the path reaches.
   */
  private linkedTable(node: ModelNode, target: ModelNode, scope: Scope): { table: Table; scope: Scope } | null {
    if (scope === MAIN && this.main && this.index.parentOf.get(target.id) === this.index.main && typeOf(target) === 'inner') {
      const found = this.join(target, this.main);
      if (!found) {
        return null;
      }
      if (found.kind === 'lookup') {
        return { table: found.target, scope: { prefix: `${found.nav}/`, behindLookup: true } };
      }
    }
    this.reason(node, 'OData can apply a condition to another entity only from the main filter to an inner lookup.');
    return null;
  }

  private comparison(
    node: ModelNode, table: Table, column: Column, definition: OperatorDefinition, valueOf: string, scope: Scope
  ): Expression | null {
    if (!comparesColumns(definition.value)) {
      this.reason(node, `The operator '${definition.value}' cannot compare two columns.`);
      return null;
    }
    const { alias, column: otherName } = parseColumnReference(valueOf);
    const sameTable = !alias || (table.node === this.index.main && alias === this.tableOf(table.node));
    if (scope !== MAIN || !sameTable) {
      this.reason(node, 'OData compares two columns of the main table only.');
      return null;
    }
    const other = this.column(node, table, otherName);
    if (!other) {
      return null;
    }
    const comparable = COMPARABLE_GROUPS.some(group => group.includes(column.type) && group.includes(other.type))
      && (column.type !== AttributeType.DATE_TIME || this.behaviorOf(table, column) === this.behaviorOf(table, other));
    if (!comparable) {
      this.reason(node, `OData cannot compare '${column.name}' with '${other.name}': it compares two columns of text, `
        + 'of decimal or money, or of date and time.');
      return null;
    }
    return { text: `${column.property} ${COMPARISONS[definition.value]} ${other.property}` };
  }

  private operation(
    node: ModelNode, table: Table, column: Column, definition: OperatorDefinition, texts: string[], scope: Scope
  ): Expression | null {
    const operator = definition.value;
    const path = `${scope.prefix}${column.property}`;
    const multiSelect = column.type === AttributeType.MULTI_SELECT_PICKLIST;

    if (definition.rejected) {
      this.reason(node, `Dataverse rejects the operator '${operator}'.`);
      return null;
    }
    if (operator === 'null') {
      return { text: `${path} eq null` };
    }
    if (operator === 'not-null') {
      if (scope.behindLookup) {
        this.reason(node, `OData cannot ask for a value in '${column.name}' of a related table.`);
        return null;
      }
      return { text: `${path} ne null` };
    }
    if (NOT_COMPARED_TYPES.includes(column.type)) {
      this.reason(node, `OData cannot compare the column '${column.name}' with a value.`);
      return null;
    }
    // A path to a lookup gives rows without a record to `ne null`, so its negations are not trusted either
    if (scope.behindLookup && LOOKUP_TYPES.includes(column.type) && /^(ne|neq|not-)/.test(operator)) {
      this.reason(node, `OData cannot exclude values of the lookup '${column.name}' of a related table.`);
      return null;
    }

    if (operator === 'contain-values' || operator === 'not-contain-values') {
      return multiSelect ? this.queryFunction(node, column, definition, texts, scope)
        : this.unsupportedOn(node, operator, column);
    }
    if (multiSelect) {
      return this.unsupportedOn(node, operator, column);
    }

    if (operator in COMPARISONS) {
      const equality = ['eq', 'ne', 'neq'].includes(operator);
      if (!equality && (TEXT_TYPES.includes(column.type) || ['guid', 'boolean'].includes(kindOfColumn(column.type)))) {
        return this.unsupportedOn(node, operator, column);
      }
      const value = this.literal(node, table, column, texts[0]);
      return value === null ? null : { text: `${path} ${COMPARISONS[operator]} ${value}` };
    }

    if (operator === 'like' || operator === 'not-like' || operator in TEXT_FUNCTIONS) {
      return TEXT_TYPES.includes(column.type) ? this.textMatch(node, path, operator, texts[0])
        : this.unsupportedOn(node, operator, column);
    }

    if (operator === 'in' || operator === 'not-in' || operator === 'between' || operator === 'not-between') {
      // The function reads a date as FetchXML does, whatever its time zone
      if (column.type === AttributeType.DATE_TIME) {
        return this.queryFunction(node, column, definition, texts, scope);
      }
      const literals = texts.map(text => this.literal(node, table, column, text));
      if (literals.some(literal => literal === null)) {
        return null;
      }
      this.conditions += literals.length - 1;
      switch (operator) {
        case 'in':
          return join('or', literals.map(literal => ({ text: `${path} eq ${literal}` })));
        case 'not-in':
          return join('and', literals.map(literal => ({ text: `${path} ne ${literal}` })));
        case 'between':
          return join('and', [{ text: `${path} ge ${literals[0]}` }, { text: `${path} le ${literals[1]}` }]);
        default:
          return join('or', [{ text: `${path} lt ${literals[0]}` }, { text: `${path} gt ${literals[1]}` }]);
      }
    }

    return this.queryFunction(node, column, definition, texts, scope);
  }

  private unsupportedOn(node: ModelNode, operator: string, column: Column): null {
    this.reason(node, `OData has no counterpart of '${operator}' on the column '${column.name}'.`);
    return null;
  }

  private textMatch(node: ModelNode, path: string, operator: string, text: string): Expression | null {
    const negated = operator.startsWith('not-');
    let pattern = { match: TEXT_FUNCTIONS[operator]?.replace('not ', '') ?? 'eq', text };
    if (operator === 'like' || operator === 'not-like') {
      const like = likePattern(text);
      if (!like) {
        this.reason(node, `OData cannot say the pattern '${text}': it takes '%' at the start or at the end of a text.`);
        return null;
      }
      pattern = like;
    }
    if (!pattern.text) {
      this.reason(node, 'A value is empty.');
      return null;
    }
    const value = this.textLiteral(node, pattern.text);
    if (pattern.match === 'eq') {
      return { text: `${path} ${negated ? 'ne' : 'eq'} ${value}` };
    }
    return { text: `${negated ? 'not ' : ''}${pattern.match}(${path},${value})` };
  }

  /** A `Microsoft.Dynamics.CRM` function: the operator of FetchXML itself. */
  private queryFunction(
    node: ModelNode, column: Column, definition: OperatorDefinition, texts: string[], scope: Scope
  ): Expression | null {
    const operator = definition.value;
    const name = CONDITION_OPERATOR_NAMES[operator];
    if (DAY_OPERATORS.includes(operator) && column.type !== AttributeType.DATE_TIME) {
      return this.unsupportedOn(node, operator, column);
    }
    if (scope.behindLookup || scope.inLookupExpand) {
      // Dataverse answers such a path with other rows, or with an error
      this.reason(node, `OData cannot use '${operator}' on a column of a related table.`);
      return null;
    }

    const list = definition.values === 'many' || ['between', 'not-between'].includes(operator);
    const values: string[] = [];
    for (const text of texts) {
      const kind = definition.operand !== 'column' ? definition.operand
        : column.type === AttributeType.DATE_TIME ? 'date' : kindOfColumn(column.type);
      const problem = text.trim() ? checkValueFormat(kind, text) : 'A value is empty.';
      if (problem) {
        this.reason(node, problem);
        return null;
      }
      const whole = !list && !['day', 'date', 'guid', 'text'].includes(kind);
      values.push(whole ? `${BigInt(text.trim())}` : this.textLiteral(node, kind === 'guid' ? recordIdOf(text)! : text.trim()));
    }

    const parameters = [`PropertyName=${quoted(column.name)}`];
    if (list) {
      parameters.push(`PropertyValues=[${values.join(',')}]`);
    } else if (definition.values === 'two') {
      parameters.push(`PropertyValue1=${values[0]}`, `PropertyValue2=${values[1]}`);
    } else if (values.length) {
      parameters.push(`PropertyValue=${values[0]}`);
    }
    return { text: `${scope.prefix}Microsoft.Dynamics.CRM.${name}(${parameters.join(',')})` };
  }

  private behaviorOf(table: Table, column: Column): string | undefined {
    const columns = this.read({ kind: 'dateColumns', entityName: table.name }, this.metadata.dateColumns(table.name));
    return columns?.[column.name.toLowerCase()]?.behavior;
  }

  /** The value in the type of the column, or null with a reason. */
  private literal(node: ModelNode, table: Table, column: Column, text: string): string | null {
    if (TEXT_TYPES.includes(column.type)) {
      return this.textLiteral(node, text);
    }
    let literal: ODataDate;
    if (column.type === AttributeType.DATE_TIME) {
      const columns = this.read({ kind: 'dateColumns', entityName: table.name }, this.metadata.dateColumns(table.name));
      if (!columns) {
        return null;
      }
      literal = odataDate(text, column.name, columns[column.name.toLowerCase()]?.behavior);
    } else {
      literal = odataLiteral(text, column.type === AttributeType.BIG_INT ? 'integer' : kindOfColumn(column.type));
    }
    if ('problem' in literal) {
      // A whole number of 64 bits does not pass the check of 32 bits
      if (column.type === AttributeType.BIG_INT && /^-?\d{1,19}$/.test(text.trim())) {
        return text.trim();
      }
      this.reason(node, literal.problem);
      return null;
    }
    if ('localTime' in literal) {
      return this.localTime(literal.localTime);
    }
    // A `+` of a date offset or of an exponent is written as a `+` of a text is
    return this.options.escapeText?.(literal.text) ?? literal.text;
  }

  /** Null while the rules of the time zone are not loaded. */
  private localTime(time: string): string | null {
    this.localDates = true;
    if (this.options.dateZone !== 'user') {
      return `${time}Z`;
    }
    const rules = this.read({ kind: 'userTimeZone' }, this.metadata.userTimeZone());
    return rules ? utcOfLocalTime(time, rules) : null;
  }

  private textLiteral(node: ModelNode, text: string): string {
    const problem = text.includes('@{') ? `Power Automate reads '@{' as the start of an expression.`
      : text.includes('%') ? `Power Automate may read '%' in a value as the start of an escape.` : null;
    if (problem) {
      addReason(this.listRowsReasons, node, problem);
    }
    return quoted(this.options.escapeText?.(text) ?? text);
  }

  // --- Orders ---

  private orders(table: Table): string[] {
    return childrenOf(table.node, 'order').flatMap(node => {
      const attributes = new NodeAttributes(node);
      const entityName = attributes.take(AttributeNames.orderEntity);
      const name = attributes.take(AttributeNames.orderAttribute);
      const descending = this.flag(node, attributes, AttributeNames.orderDescending);
      this.finish(node, attributes);

      const target = this.namedEntity(node, entityName, table.node);
      if (!target) {
        return [];
      }
      if (target !== table.node) {
        this.reason(node, 'OData cannot sort by a column of a related table.');
        return [];
      }
      if (!name) {
        this.reason(node, 'OData sorts by a column: the order names none.');
        return [];
      }
      const column = this.column(node, table, name);
      if (!column) {
        return [];
      }
      const byLabel = LABEL_SORTED_TYPES.includes(column.type);
      if (byLabel && !this.rawChoiceOrder) {
        this.reason(node, `FetchXML sorts '${column.name}' by its labels, OData by its numbers. `
          + 'Set useraworderby on the fetch, or remove the order.');
        return [];
      }
      if (!byLabel && !SORTABLE_TYPES.includes(column.type)) {
        this.reason(node, `OData cannot sort by the column '${column.name}' as FetchXML does.`);
        return [];
      }
      if (LOOKUP_TYPES.includes(column.type)) {
        addReason(this.listRowsReasons, node, `List rows cannot sort by the lookup '${column.name}'.`);
      }
      return [`${column.property}${descending ? ' desc' : ''}`];
    });
  }
}

const typeOf = (link: ModelNode): string => attributeValue(link, AttributeNames.linkType) || 'inner';

/** A link that brings rows of its own. The others only filter the rows above them. */
const isJoining = (type: string): boolean => type === 'inner' || type === 'outer';

const isOuter = (link: ModelNode): boolean => typeOf(link) === 'outer';

/** A link-entity in a filter of this table, at any depth of its filters. */
function hasLinkInFilter(node: ModelNode): boolean {
  return childrenOf(node, 'filter').some(function inFilter(filter: ModelNode): boolean {
    return filter.children.some(child => child.tag === 'link-entity' || (child.tag === 'filter' && inFilter(child)));
  });
}

function sameRelationship(
  relationship: RelationshipModel, referencing: { table: string; column: string }, referenced: { table: string; column: string }
): boolean {
  return relationship.ReferencingEntityName.toLowerCase() === referencing.table.toLowerCase()
    && relationship.ReferencingAttribute.toLowerCase() === referencing.column
    && relationship.ReferencedEntityName.toLowerCase() === referenced.table.toLowerCase()
    && relationship.ReferencedAttribute.toLowerCase() === referenced.column;
}

function join(word: 'and' | 'or', expressions: readonly (Expression | null)[]): Expression | null {
  const parts = expressions.filter((part): part is Expression => part !== null);
  if (parts.length < 2) {
    return parts[0] ?? null;
  }
  return {
    text: parts.map(part => part.joinedBy && part.joinedBy !== word ? `(${part.text})` : part.text).join(` ${word} `),
    joinedBy: word
  };
}

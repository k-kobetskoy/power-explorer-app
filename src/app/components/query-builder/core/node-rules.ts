/** The rules of a whole node, by the ids of the node type registry. */
import { AttributeModel } from '../../../models/incoming/attrubute/attribute-model';
import { DATE_GROUPING_REQUIRED, DATE_TYPE, aggregateTypeProblem } from '../models/constants/aggregate-column-types';
import { AttributeNames } from '../models/constants/attribute-names';
import { comparesColumns, parseColumnReference, sameColumnType } from '../models/constants/column-comparison';
import { findOperator, isHierarchyOperator, suitsColumn } from '../models/constants/condition-operators';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { CROSS_APPLY_LINK_TYPE } from '../models/constants/ui/link-type-options';
import { checkValueFormat, valueKindFor } from '../models/constants/value-format';
import { isFetchXmlTrue, valueUnlessFalse } from '../models/fetch-xml-boolean';
import { LinkPlace, isFilterLinkType, isFilteringSite, linkTypeFitsPlace } from '../models/filtering-link';
import { isInMainQuery, queriesOf, sharedAliasProblem } from '../models/link-queries';
import { NODE_TYPES, NodeValidatorId } from '../models/node-types';
import { VALUES_FIELD } from '../models/node-errors';
import { Unreachable } from './column-references';
import { multiSelectBaseOf, virtualBaseOf } from './companion-columns';
import { findByName } from './metadata';
import { CHECKING, OK, judge } from './metadata-rules';
import { ModelNode, attributeValue, hasName } from './model-node';
import { Finding, RuleContext } from './rule-context';

export type NodeRule = (node: ModelNode, context: RuleContext) => readonly Finding[];

/** Dataverse rejects an order in these, also when the link is in the main query (sandbox, PER-409). */
const ORDERLESS_LINK_TYPES: readonly string[] = ['exists', 'in', CROSS_APPLY_LINK_TYPE];
/** A nested link of these types stays part of the join of the link around it. */
const JOIN_LINK_TYPES: readonly string[] = ['', 'inner', 'outer', 'natural'];
/** A nested link of these types works as a condition of the link around it. */
const SUBQUERY_CONDITION_TYPES: readonly string[] = ['exists', 'in'];
/** Links of these types open a subquery of their own. */
const SUBQUERY_LINK_TYPES: readonly string[] = [...SUBQUERY_CONDITION_TYPES, CROSS_APPLY_LINK_TYPE];

const valueOf = (node: ModelNode, name: string): string => (attributeValue(node, name) ?? '').trim();

const error = (message: string, field?: string, extra: Partial<Finding> = {}): Finding[] => [{ message, field, ...extra }];

const FILTER_LINK_TYPES_TEXT = 'any, not any, all or not all';

// No `u`: the only column type that starts with it is Uniqueidentifier, which takes "a"
const withArticle = (type: string): string => `${/^[aeio]/i.test(type) ? 'an' : 'a'} ${type}`;

const UNREACHABLE_LINK: Record<Unreachable, (alias: string) => string> = {
  'off': alias => `The link-entity '${alias}' is turned off. Turn it on, or pick another column.`,
  'filtering': alias => `The link-entity '${alias}' only filters the parent rows, so its columns cannot be compared. Pick another column.`,
  'crossApply': alias => `The link-entity '${alias}' has the type ${CROSS_APPLY_LINK_TYPE}, so its columns cannot be compared from outside it. Pick another column.`,
  'inCrossApply': alias => `The link-entity '${alias}' is inside a ${CROSS_APPLY_LINK_TYPE} link, so its columns cannot be compared from outside it. Pick another column.`,
  'elsewhere': alias => `'${alias}' cannot be reached from inside this link-entity. Use the alias of a link-entity around it, or the name of the main entity.`,
  'shared': sharedAliasProblem,
  'own': alias => `The alias '${alias}' cannot be used inside its own link-entity here. Write the column without the alias.`,
  'fromInside': alias => `The columns of the link-entity '${alias}' cannot be compared from inside it. Pick another column.`
};

/**
 * The table of an entity, when its columns can be judged. Null when it is unknown or not valid, 'checking' while
 * its name is being checked.
 */
function tableOf(entity: ModelNode | undefined | null, context: RuleContext): { name: string } | 'checking' | null {
  if (!entity || !hasName(entity)) {
    return null;
  }
  const verdict = context.nameVerdict(entity);
  if (verdict === 'checking') {
    return 'checking';
  }
  return verdict === 'valid' ? { name: attributeValue(entity, AttributeNames.entityName)! } : null;
}

/** A rule about the column of a node. Without a known and valid table it says nothing: the name rules do. */
function withColumnTable(node: ModelNode, context: RuleContext, judgeColumn: (table: string) => readonly Finding[]): readonly Finding[] {
  const table = tableOf(context.columnOwner(node), context);
  if (table === 'checking') {
    return CHECKING;
  }
  return table ? judgeColumn(table.name) : OK;
}

const typeOf = (columns: readonly AttributeModel[], name: string): string | undefined =>
  findByName(columns, name)?.attributeType;

const linkTypeOf = (link: ModelNode): string => valueOf(link, AttributeNames.linkType);

const activeChildren = (node: ModelNode, context: RuleContext): ModelNode[] =>
  node.children.filter(child => !context.index.off.has(child.id));

const childLinks = (node: ModelNode, context: RuleContext): ModelNode[] =>
  activeChildren(node, context).filter(child => child.tag === 'link-entity');

/** The links in the join of a link: nested ones of a join type with theirs, the others without. In XML order. */
const joinedLinks = (node: ModelNode, joinTypes: readonly string[], context: RuleContext): ModelNode[] =>
  childLinks(node, context)
    .flatMap(link => joinTypes.includes(linkTypeOf(link)) ? [link, ...joinedLinks(link, joinTypes, context)] : [link]);

function isBelowSubqueryLink(node: ModelNode, context: RuleContext): boolean {
  const above = context.index.ownerOf.get(node.id);
  return above?.tag === 'link-entity'
    && (SUBQUERY_LINK_TYPES.includes(linkTypeOf(above)) || isBelowSubqueryLink(above, context));
}

/** The conditions and links in the filters of a node, at any depth. */
const filterItems = (node: ModelNode, context: RuleContext): ModelNode[] => activeChildren(node, context)
  .filter(child => child.tag === 'filter')
  .flatMap(filter => [
    ...activeChildren(filter, context).filter(item => item.tag === 'condition' || item.tag === 'link-entity'),
    ...filterItems(filter, context)
  ]);

/** Dataverse rejects an "all" or "not all" link in a filter that starts with a subquery link to another table. */
function firstSubqueryTableProblem(type: string, first: ModelNode, owner: ModelNode | undefined,
  context: RuleContext): readonly Finding[] {
  const ownerTable = tableOf(owner, context);
  const firstTable = tableOf(first, context);
  if (ownerTable === 'checking' || firstTable === 'checking') {
    return CHECKING;
  }
  if (!ownerTable || !firstTable || ownerTable.name.toLowerCase() === firstTable.name.toLowerCase()) {
    return OK;
  }
  return error(
    `A link-entity of type '${type}' cannot start with a nested '${linkTypeOf(first)}' link to '${firstTable.name}', `
    + `a table other than '${ownerTable.name}': Dataverse rejects the query.`,
    undefined, { remedy: 'Change the type of one of the two links.' });
}

export const NODE_RULES: Record<NodeValidatorId, NodeRule> = {
  entityRequiredName: node => attributeValue(node, AttributeNames.entityName) === undefined
    ? error('Entity name is required.', AttributeNames.entityName)
    : OK,

  attributeRequiredName: node => attributeValue(node, AttributeNames.attributeName) === undefined
    ? error(`Attribute 'name' is required.`, AttributeNames.attributeName)
    : OK,

  attributeAggregateRequiredAlias: (node, context) => {
    if (!context.aggregateQuery || valueOf(node, AttributeNames.attributeAlias)) {
      return OK;
    }
    const message = attributeValue(node, AttributeNames.attributeAlias) === undefined
      ? 'Alias attribute is required when using aggregation.'
      : 'Alias is required when using aggregation.';
    return error(message, AttributeNames.attributeAlias, { afterLeave: true });
  },

  attributeAggregateRole: (node, context) => {
    if (!context.aggregateQuery) {
      return OK;
    }
    const aggregate = valueUnlessFalse(attributeValue(node, AttributeNames.attributeAggregate));
    const groupBy = valueUnlessFalse(attributeValue(node, AttributeNames.attributeGroupBy));
    if (aggregate && groupBy) {
      return error('Use either Group by or a function, not both.', AttributeNames.attributeAggregate);
    }
    return aggregate || isFetchXmlTrue(groupBy)
      ? OK
      : error('Choose Group by or a function. Every attribute of an aggregate query needs one.',
        AttributeNames.attributeAggregate, { afterLeave: true });
  },

  // Dataverse rejects Sum on text, Group by on a date without a date grouping, and so on (checked on an environment)
  attributeAggregateColumnType: (node, context) => {
    const column = valueOf(node, AttributeNames.attributeName);
    const aggregate = valueUnlessFalse(attributeValue(node, AttributeNames.attributeAggregate));
    const grouped = isFetchXmlTrue(valueOf(node, AttributeNames.attributeGroupBy));
    const dateGrouping = valueOf(node, AttributeNames.attributeDateGrouping);
    if (!context.aggregateQuery || !column || !(aggregate || grouped)) {
      return OK;
    }

    return withColumnTable(node, context, table =>
      judge('attributeAggregateColumnType', context.metadataFor(node).columns(table), columns => {
        const type = typeOf(columns, column);
        const problem = aggregateTypeProblem(aggregate, type, column);
        if (problem) {
          return error(problem, AttributeNames.attributeAggregate);
        }
        const base = virtualBaseOf(columns, column);
        if (base) {
          return grouped
            ? error(`Dataverse cannot group by '${column}'. Use '${base}' instead.`, AttributeNames.attributeGroupBy)
            : error(`Dataverse cannot apply a function to '${column}'. Use '${base}' instead.`, AttributeNames.attributeAggregate);
        }
        if (grouped && !dateGrouping && type === AttributeType.MULTI_SELECT_PICKLIST) {
          return error(`Dataverse cannot group by the multi-select choice column '${column}'.`, AttributeNames.attributeGroupBy);
        }
        return grouped && !dateGrouping && type === DATE_TYPE
          ? error(DATE_GROUPING_REQUIRED, AttributeNames.attributeDateGrouping, { afterLeave: true })
          : OK;
      }));
  },

  conditionRequiredParts: node => {
    const findings: Finding[] = [];
    const add = (message: string, field: string) => findings.push({ message, field });
    const operator = valueOf(node, AttributeNames.conditionOperator);
    const values = node.children.filter(child => child.tag === 'value');

    if (!valueOf(node, AttributeNames.conditionAttribute)) {
      add(`Attribute 'attribute' is required.`, AttributeNames.conditionAttribute);
    }

    if (!operator) {
      // Dataverse rejects the condition whatever else it holds (checked on an environment)
      add(`Attribute 'operator' is required.`, AttributeNames.conditionOperator);
    } else if (FilterStaticData.isMultiValueOperator(operator)) {
      const filledCount = values.filter(value => valueOf(value, AttributeNames.valueInnerText)).length;
      if (FilterStaticData.isTwoValueOperator(operator)) {
        // An empty <value> still goes into the XML, and Dataverse counts it
        if (values.length !== 2 || filledCount !== 2) add(`Operator '${operator}' needs exactly two values.`, VALUES_FIELD);
      } else if (filledCount === 0) {
        add(`Operator '${operator}' needs at least one value.`, VALUES_FIELD);
      }
    } else if (!FilterStaticData.isValuelessOperator(operator) && values.length > 0) {
      add(`Operator '${operator}' takes one value in the 'value' attribute, not <value> elements.`, AttributeNames.conditionValue);
    } else if (attributeValue(node, AttributeNames.conditionValueOf) !== undefined) {
      // The `valueof` attribute is the Column mode of the form, also while it is empty
      if (comparesColumns(operator) && !valueOf(node, AttributeNames.conditionValueOf)) {
        add(`Operator '${operator}' needs a column to compare with.`, AttributeNames.conditionValueOf);
      }
    } else if (!FilterStaticData.isValuelessOperator(operator) && !valueOf(node, AttributeNames.conditionValue)) {
      add(`Operator '${operator}' needs a value.`, AttributeNames.conditionValue);
    }

    return findings;
  },

  // Dataverse answers with an SQL error on the name column of a multi-select choice (PER-363)
  conditionColumnType: (node, context) => {
    const column = valueOf(node, AttributeNames.conditionAttribute);
    if (!column) {
      return OK;
    }
    return withColumnTable(node, context, table =>
      judge('conditionColumnType', context.metadataFor(node).columns(table), columns => {
        const base = multiSelectBaseOf(columns, column);
        return base
          ? error(`Dataverse cannot filter by '${column}'. Use '${base}' instead.`, AttributeNames.conditionAttribute)
          : OK;
      }));
  },

  // What Dataverse runs is not an error (see value-format.ts)
  conditionValueFormat: (node, context) => {
    const operator = valueOf(node, AttributeNames.conditionOperator);
    const column = valueOf(node, AttributeNames.conditionAttribute);
    const multiValue = FilterStaticData.isMultiValueOperator(operator);
    // With `valueof` the condition compares two columns, and `value` is not read
    const texts = multiValue
      ? node.children.filter(child => child.tag === 'value').map(child => valueOf(child, AttributeNames.valueInnerText))
      : valueOf(node, AttributeNames.conditionValueOf) ? [] : [valueOf(node, AttributeNames.conditionValue)];
    if (!column || !texts.some(text => !!text)) {
      return OK;
    }

    return withColumnTable(node, context, table =>
      judge('conditionValueFormat', context.metadataFor(node).columns(table), columns => {
        const type = typeOf(columns, column);
        const kind = type ? valueKindFor(operator, type) : undefined;
        if (!kind) {
          return OK;
        }
        const field = multiValue ? VALUES_FIELD : AttributeNames.conditionValue;
        return texts.flatMap(text => {
          const problem = checkValueFormat(kind, text);
          return problem ? error(problem, field) : OK;
        });
      }));
  },

  // Under, above and the like stand only on the primary key of a table with a hierarchical relationship
  conditionHierarchyOperator: (node, context) => {
    const operator = valueOf(node, AttributeNames.conditionOperator).toLowerCase();
    const column = valueOf(node, AttributeNames.conditionAttribute);
    const definition = findOperator(operator);
    if (!column || !definition || !isHierarchyOperator(definition)) {
      return OK;
    }

    return withColumnTable(node, context, table => {
      const metadata = context.metadataFor(node);
      return judge('conditionHierarchyOperator', metadata.columns(table), columns => {
        const type = typeOf(columns, column);
        if (!type) {
          return OK;
        }
        const verdict = (hierarchyKeys?: readonly string[]) => suitsColumn(definition, { type, name: column, hierarchyKeys })
          ? OK
          : error(`Operator '${operator}' works only on the primary key of a table with a hierarchy. '${column}' is not one.`,
            AttributeNames.conditionOperator);
        // The keys decide only for an id: any other type is told by its type alone
        return type === AttributeType.UNIQUE_IDENTIFIER
          ? judge('conditionHierarchyOperator', metadata.hierarchyKeys(table), verdict)
          : verdict();
      });
    });
  },

  conditionColumnComparison: (node, context) => {
    if (attributeValue(node, AttributeNames.conditionValueOf) === undefined) {
      return OK;
    }
    const field = AttributeNames.conditionValueOf;
    const operator = valueOf(node, AttributeNames.conditionOperator).toLowerCase();
    // Dataverse does not read `valueof` of an operator without a value, not even the names in it (checked on an environment)
    if (FilterStaticData.isValuelessOperator(operator)) {
      return OK;
    }
    if (operator && !comparesColumns(operator)) {
      return error('Only Equal, Not Equal, Greater Than, Greater Equal, Less Than and Less Equal can compare with a column. '
        + 'Change the operator, or clear the column to type a value.', field);
    }
    const reference = valueOf(node, field);
    const column = valueOf(node, AttributeNames.conditionAttribute);
    if (!reference || !column) {
      return OK;
    }

    return withColumnTable(node, context, ownTable => {
      if (!context.hasEnvironment) {
        return OK;
      }
      const { alias, column: otherColumn } = parseColumnReference(reference);
      let target: ModelNode | undefined;
      if (alias) {
        const reach = context.reachOf(node);
        const main = context.index.main;
        // The alias of a link-entity first, then the name of the main entity
        const isMainName = !!main && alias === (attributeValue(main, AttributeNames.entityName) ?? '');
        target = reach.linkByAlias(alias) ?? (isMainName && reach.whyUnreachable(alias) !== 'shared' ? main! : undefined);
        if (!target) {
          const unreachable = reach.whyUnreachable(alias);
          if (unreachable) {
            return error(UNREACHABLE_LINK[unreachable](alias), field);
          }
          const hint = reach.hasUnnamedLink(alias) ? ' Give the link-entity an alias to compare with its columns.' : '';
          return error(`No link-entity with alias '${alias}'.${hint}`, field);
        }
      }

      const otherTable = target ? tableOf(target, context) : { name: ownTable };
      // Both lists are asked for at once, so that they load side by side
      const metadata = context.metadataFor(node);
      const ownColumns = metadata.columns(ownTable);
      const otherColumns = otherTable && otherTable !== 'checking' ? metadata.columns(otherTable.name) : undefined;

      return judge('conditionColumnComparison', ownColumns, own => {
        if (otherTable === 'checking') {
          return CHECKING;
        }
        if (!otherTable || !otherColumns) {
          return OK;
        }
        return judge('conditionColumnComparison', otherColumns, others => {
          const first = findByName(own, column);
          if (!first) {
            return OK;
          }
          const second = findByName(others, otherColumn);
          if (!second) {
            return error(`'${otherColumn}' is not a column of ${otherTable.name}${alias ? ` (${alias})` : ''}.`, field);
          }
          return sameColumnType(first.attributeType, second.attributeType)
            ? OK
            : error(`'${reference}' is ${withArticle(second.attributeType)} column, '${first.logicalName}' is ${withArticle(first.attributeType)} column. Compare columns of the same type.`, field);
        });
      });
    });
  },

  orderRequiredAttribute: (node, context) => {
    const attribute = valueOf(node, AttributeNames.orderAttribute);
    const alias = valueOf(node, AttributeNames.orderAlias);

    if (!context.aggregateQuery) {
      if (alias) {
        return error(`Sorting by the alias '${alias}' works only in an aggregate query. Choose a column.`, AttributeNames.orderAttribute);
      }
      return attribute ? OK : error('Order needs an attribute.', AttributeNames.orderAttribute, { afterLeave: true });
    }

    if (attribute) {
      return error(`An aggregate query sorts by an alias. Choose one to replace the column '${attribute}'.`, AttributeNames.orderAlias);
    }
    if (!alias) {
      return error('Choose an alias to sort by.', AttributeNames.orderAlias, { afterLeave: true });
    }

    const entityName = valueOf(node, AttributeNames.orderEntity);
    const owner = entityName ? context.names.find(node, entityName) : context.index.ownerOf.get(node.id);
    if (owner && !context.orderAliases(owner).has(alias.toLowerCase())) {
      return error(`No attribute with Group by or a function has the alias '${alias}'.`, AttributeNames.orderAlias);
    }
    return context.sortsByAliasTwice(node)
      ? error(`The alias '${alias}' is already used in another order of this entity.`, AttributeNames.orderAlias)
      : OK;
  },

  // Dataverse cannot sort by a multi-select choice column (PER-215), its name column or an image (PER-363)
  orderColumnType: (node, context) => {
    const column = valueOf(node, AttributeNames.orderAttribute);
    if (context.aggregateQuery || !column) {
      return OK;
    }
    return withColumnTable(node, context, table =>
      judge('orderColumnType', context.metadataFor(node).columns(table), columns => {
        const type = typeOf(columns, column);
        const choices = multiSelectBaseOf(columns, column);
        if (type === AttributeType.MULTI_SELECT_PICKLIST) {
          return error(`Dataverse cannot sort by the multi-select choice column '${column}'.`, AttributeNames.orderAttribute);
        }
        if (type === AttributeType.IMAGE) {
          return error(`Dataverse cannot sort by the image column '${column}'.`, AttributeNames.orderAttribute);
        }
        return choices
          ? error(`Dataverse cannot sort by '${column}', the names of the multi-select choice column '${choices}'.`, AttributeNames.orderAttribute)
          : OK;
      }));
  },

  aliasCollision: (node, context) => {
    const message = context.collisions().get(node.id);
    if (!message) {
      return OK;
    }
    // An attribute is named by its alias when it has one, by its name otherwise
    const byName = node.tag === 'attribute' && !valueOf(node, AttributeNames.attributeAlias);
    return error(message, byName ? AttributeNames.attributeName : AttributeNames.attributeAlias);
  },

  linkPlacement: (node, context) => {
    const parentTag = context.index.parentOf.get(node.id)?.tag;
    const place: LinkPlace | null = parentTag === 'entity' || parentTag === 'link-entity' || parentTag === 'filter' ? parentTag : null;
    const type = valueOf(node, AttributeNames.linkType);

    if (place === 'filter' && !type) {
      return error(`A link inside a filter needs a type: ${FILTER_LINK_TYPES_TEXT}.`, AttributeNames.linkType);
    }
    if (!type || linkTypeFitsPlace(type, place)) {
      return OK;
    }
    return error(place === 'filter'
      ? `Link type '${type}' does not work inside a filter. Use ${FILTER_LINK_TYPES_TEXT}.`
      : `Link type '${type}' does not work under another link-entity. Pick another type, or add the link under a Filter.`,
    AttributeNames.linkType);
  },

  // Dataverse answers these links with an SQL error or with 405. The order of the nested links matters to it
  // (sandbox, PER-420 and PER-429)
  linkOwnCondition: (node, context) => {
    const type = linkTypeOf(node);
    const parentTag = context.index.parentOf.get(node.id)?.tag;
    if (!isFilterLinkType(type) || (parentTag !== 'entity' && parentTag !== 'filter')) {
      return OK;
    }

    // Below an exists, in or cross apply link Dataverse takes a cross apply link as a plain join
    const inSubquery = isBelowSubqueryLink(node, context);
    const joinTypes = inSubquery ? [...JOIN_LINK_TYPES, CROSS_APPLY_LINK_TYPE] : JOIN_LINK_TYPES;
    const nested = joinedLinks(node, joinTypes, context);
    const hasCrossApplyLimits = !inSubquery && nested.some(link => linkTypeOf(link) === CROSS_APPLY_LINK_TYPE);
    if (hasCrossApplyLimits && type === 'all') {
      return error(`A link-entity of type 'all' cannot have a nested '${CROSS_APPLY_LINK_TYPE}' link: Dataverse rejects the query.`,
        undefined, { remedy: 'Change the type of one of the two links.' });
    }

    const [first] = childLinks(node, context);
    const negatedInFilter = parentTag === 'filter' && (type === 'all' || type === 'not all');
    const rejectedFirstTypes = inSubquery ? SUBQUERY_CONDITION_TYPES : SUBQUERY_LINK_TYPES;
    if (negatedInFilter && first && rejectedFirstTypes.includes(linkTypeOf(first))) {
      const problem = firstSubqueryTableProblem(type, first, context.index.ownerOf.get(node.id), context);
      if (problem.length) {
        return problem;
      }
    }

    if (type === 'all') {
      // In a filter, the first nested link may have a link in its filter. The others may not.
      const filtered = nested.find(link => joinTypes.includes(linkTypeOf(link)) && !(negatedInFilter && link === first)
        && filterItems(link, context).some(item => item.tag === 'link-entity' && isFilterLinkType(linkTypeOf(item))));
      if (filtered) {
        const table = valueOf(filtered, AttributeNames.linkEntity);
        return error(
          `A link-entity of type 'all' cannot have a link in a filter of ${table ? `its nested link to '${table}'` : 'this nested link'}: `
          + 'Dataverse rejects the query.',
          undefined, { remedy: 'Remove the link from that filter, or change the type of this link-entity.' });
      }
    }

    // An exists or in link is a condition of the link around it
    const hasFilterContent = (link: ModelNode) => filterItems(link, context).length > 0;
    if (hasFilterContent(node) || nested.some(link => SUBQUERY_CONDITION_TYPES.includes(linkTypeOf(link)))) {
      return OK;
    }
    const firstJoin = negatedInFilter && first && joinTypes.includes(linkTypeOf(first)) ? first : undefined;
    if (firstJoin && hasFilterContent(firstJoin)) {
      return OK;
    }
    // The other types fail only when nothing follows the cross apply link in the join
    const last = nested.at(-1);
    if (type !== 'all' && !(hasCrossApplyLimits && last && linkTypeOf(last) === CROSS_APPLY_LINK_TYPE)) {
      return OK;
    }

    const subject = hasCrossApplyLimits
      ? `A link-entity of type '${type}' with a nested '${CROSS_APPLY_LINK_TYPE}' link`
      : `A link-entity of type '${type}'`;
    const table = firstJoin ? valueOf(firstJoin, AttributeNames.linkEntity) : '';
    return error(`${subject} needs a filter with a condition of its own: Dataverse rejects the query without one.`,
      undefined, {
        remedy: table
          ? `Add a filter with a condition to this link-entity, or to its nested link to '${table}'.`
          : 'Add a filter with a condition to this link-entity.'
      });
  },

  filteringLinkColumns: (node, context) => {
    const link = context.index.parentOf.get(node.id);
    if (!link) {
      return OK;
    }
    const site = context.names.siteOf(link);
    let reason = 'only filters the parent rows';
    if (!isFilteringSite(site)) {
      // An aggregate query runs `<all-attributes/>` in a link of a subquery (sandbox, PER-409)
      const allInAggregate = node.tag === 'all-attributes' && context.aggregateQuery;
      const linkType = site.linkType.toLowerCase();
      if (!isInMainQuery(site) && !allInAggregate) {
        const [queryAround] = queriesOf(site);
        reason = `is inside a link of type '${queryAround!.linkType.toLowerCase()}'`;
      } else if (node.tag === 'order' && ORDERLESS_LINK_TYPES.includes(linkType)) {
        reason = `is of type '${linkType}'`;
      } else {
        // Columns in a cross apply link work only while no link-entity is nested in it (sandbox, PER-411)
        const hasNestedLink = () => link.children.some(child => child.tag === 'link-entity' && !context.index.off.has(child.id));
        if (node.tag === 'order' || allInAggregate || linkType !== CROSS_APPLY_LINK_TYPE || !hasNestedLink()) {
          return OK;
        }
        return error(
          `${NODE_TYPES[node.tag].label} is not allowed here: a link of type '${linkType}' cannot have both columns and a nested link-entity.`,
          undefined, { remedy: 'Delete this node or the nested link-entity.' });
      }
    }
    const table = valueOf(link, AttributeNames.linkEntity);
    return error(
      `${NODE_TYPES[node.tag].label} is not allowed here: ${table ? `the link to '${table}'` : 'this link'} ${reason}.`,
      undefined, { remedy: 'Delete this node.' });
  },

  fetchTopPaging: node => {
    const paged = valueOf(node, AttributeNames.rootRecordsPerPage) || valueOf(node, AttributeNames.rootPage)
      || isFetchXmlTrue(valueOf(node, AttributeNames.rootTotalRecordsCount));
    return valueOf(node, AttributeNames.rootTop) && paged
      ? error("Top can't be used together with Page size, Page or Total record count. Clear Top or those fields.", AttributeNames.rootTop)
      : OK;
  }
};

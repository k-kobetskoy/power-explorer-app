/** The rules of a whole node, by the ids of the node type registry. */
import { AttributeModel } from '../../../models/incoming/attrubute/attribute-model';
import { DATE_GROUPING_REQUIRED, DATE_TYPE, aggregateTypeProblem } from '../models/constants/aggregate-column-types';
import { AttributeNames } from '../models/constants/attribute-names';
import { comparesColumns, parseColumnReference, sameColumnType } from '../models/constants/column-comparison';
import { findOperator, isHierarchyOperator, suitsColumn } from '../models/constants/condition-operators';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { checkValueFormat, valueKindFor } from '../models/constants/value-format';
import { isFetchXmlTrue, valueUnlessFalse } from '../models/fetch-xml-boolean';
import { LinkPlace, isFilteringSite, linkTypeFitsPlace } from '../models/filtering-link';
import { NODE_TYPES, NodeValidatorId } from '../models/node-types';
import { VALUES_FIELD } from '../models/node-errors';
import { Unreachable } from './column-references';
import { findByName } from './metadata';
import { CHECKING, OK, judge } from './metadata-rules';
import { ModelNode, attributeValue, hasName } from './model-node';
import { Finding, RuleContext } from './rule-context';

export type NodeRule = (node: ModelNode, context: RuleContext) => readonly Finding[];

const valueOf = (node: ModelNode, name: string): string => (attributeValue(node, name) ?? '').trim();

const error = (message: string, field?: string, extra: Partial<Finding> = {}): Finding[] => [{ message, field, ...extra }];

const FILTER_LINK_TYPES_TEXT = 'any, not any, all or not all';

// No `u`: the only column type that starts with it is Uniqueidentifier, which takes "a"
const withArticle = (type: string): string => `${/^[aeio]/i.test(type) ? 'an' : 'a'} ${type}`;

const UNREACHABLE_LINK: Record<Unreachable, (alias: string) => string> = {
  'off': alias => `The link-entity '${alias}' is turned off. Turn it on, or pick another column.`,
  'filtering': alias => `The link-entity '${alias}' only filters the parent rows, so its columns cannot be compared. Pick another column.`,
  'elsewhere': alias => `'${alias}' cannot be reached from inside this link-entity. Use the alias of a link-entity around it, or the name of the main entity.`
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
    if (!context.aggregateQuery || !column || !(aggregate || (grouped && !dateGrouping))) {
      return OK;
    }

    return withColumnTable(node, context, table =>
      judge('attributeAggregateColumnType', context.metadataFor(node).columns(table), columns => {
        const type = typeOf(columns, column);
        const problem = aggregateTypeProblem(aggregate, type, column);
        if (problem) {
          return error(problem, AttributeNames.attributeAggregate);
        }
        if (grouped && type === AttributeType.MULTI_SELECT_PICKLIST) {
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
        target = reach.linkByAlias(alias)
          ?? (main && alias === (attributeValue(main, AttributeNames.entityName) ?? '') ? main : undefined);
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

  // Dataverse cannot sort by a multi-select choice column (checked on an environment, PER-215)
  orderColumnType: (node, context) => {
    const column = valueOf(node, AttributeNames.orderAttribute);
    if (context.aggregateQuery || !column) {
      return OK;
    }
    return withColumnTable(node, context, table =>
      judge('orderColumnType', context.metadataFor(node).columns(table), columns =>
        typeOf(columns, column) === AttributeType.MULTI_SELECT_PICKLIST
          ? error(`Dataverse cannot sort by the multi-select choice column '${column}'.`, AttributeNames.orderAttribute)
          : OK));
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

  filteringLinkColumns: (node, context) => {
    const link = context.index.parentOf.get(node.id);
    if (!link || !isFilteringSite(context.names.siteOf(link))) {
      return OK;
    }
    const table = valueOf(link, AttributeNames.linkEntity);
    return error(
      `${NODE_TYPES[node.tag].label} is not allowed here: ${table ? `the link to '${table}'` : 'this link'} only filters the parent rows.`,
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

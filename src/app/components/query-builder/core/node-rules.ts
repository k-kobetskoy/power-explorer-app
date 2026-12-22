/** The rules of a whole node, by the ids of the node type registry. */
import { AttributeNames } from '../models/constants/attribute-names';
import { comparesColumns } from '../models/constants/column-comparison';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { LinkPlace, isFilteringSite, linkTypeFitsPlace } from '../models/filtering-link';
import { NODE_TYPES, NodeValidatorId } from '../models/node-types';
import { VALUES_FIELD } from '../models/node-errors';
import { ModelNode, attributeValue } from './model-node';
import { Finding, RuleContext } from './rule-context';

export type NodeRule = (node: ModelNode, context: RuleContext) => readonly Finding[];

const OK: readonly Finding[] = [];

const valueOf = (node: ModelNode, name: string): string => (attributeValue(node, name) ?? '').trim();

const error = (message: string, field?: string, extra: Partial<Finding> = {}): Finding[] => [{ message, field, ...extra }];

/** These say nothing without metadata, and it is not read yet: they pass, as without an environment. */
const needsMetadata: NodeRule = () => OK;

const FILTER_LINK_TYPES_TEXT = 'any, not any, all or not all';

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
    const aggregate = valueOf(node, AttributeNames.attributeAggregate);
    const groupBy = valueOf(node, AttributeNames.attributeGroupBy);
    if (aggregate && groupBy) {
      return error('Use either Group by or a function, not both.', AttributeNames.attributeAggregate);
    }
    return aggregate || isFetchXmlTrue(groupBy)
      ? OK
      : error('Choose Group by or a function. Every attribute of an aggregate query needs one.',
        AttributeNames.attributeAggregate, { afterLeave: true });
  },

  attributeAggregateColumnType: needsMetadata,

  conditionRequiredParts: node => {
    const findings: Finding[] = [];
    const add = (message: string, field: string) => findings.push({ message, field });
    const operator = valueOf(node, AttributeNames.conditionOperator);
    const values = node.children.filter(child => child.tag === 'value');

    if (!valueOf(node, AttributeNames.conditionAttribute)) {
      add(`Attribute 'attribute' is required.`, AttributeNames.conditionAttribute);
    }

    if (FilterStaticData.isMultiValueOperator(operator)) {
      const filledCount = values.filter(value => valueOf(value, AttributeNames.valueInnerText)).length;
      if (FilterStaticData.isTwoValueOperator(operator)) {
        // An empty <value> still goes into the XML, and Dataverse counts it
        if (values.length !== 2 || filledCount !== 2) add(`Operator '${operator}' needs exactly two values.`, VALUES_FIELD);
      } else if (filledCount === 0) {
        add(`Operator '${operator}' needs at least one value.`, VALUES_FIELD);
      }
    } else if (operator && !FilterStaticData.isValuelessOperator(operator) && values.length > 0) {
      add(`Operator '${operator}' takes one value in the 'value' attribute, not <value> elements.`, AttributeNames.conditionValue);
    } else if (attributeValue(node, AttributeNames.conditionValueOf) !== undefined) {
      // The `valueof` attribute is the Column mode of the form, also while it is empty
      if (comparesColumns(operator) && !valueOf(node, AttributeNames.conditionValueOf)) {
        add(`Operator '${operator}' needs a column to compare with.`, AttributeNames.conditionValueOf);
      }
    } else if (!FilterStaticData.isValuelessOperator(operator) && !valueOf(node, AttributeNames.conditionValue)) {
      // Without an operator the select is the input that is missing, not the value
      add(`Operator '${operator}' needs a value.`, operator ? AttributeNames.conditionValue : AttributeNames.conditionOperator);
    }

    return findings;
  },

  conditionValueFormat: needsMetadata,

  conditionHierarchyOperator: needsMetadata,

  // Only the operator: the column named by `valueof` needs metadata, and so does an alias that names no link-entity
  conditionColumnComparison: node => {
    if (attributeValue(node, AttributeNames.conditionValueOf) === undefined) {
      return OK;
    }
    const operator = valueOf(node, AttributeNames.conditionOperator).toLowerCase();
    if (!operator || comparesColumns(operator) || FilterStaticData.isValuelessOperator(operator)) {
      return OK;
    }
    return error('Only Equal, Not Equal, Greater Than, Greater Equal, Less Than and Less Equal can compare with a column. '
      + 'Change the operator, or clear the column to type a value.', AttributeNames.conditionValueOf);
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

  orderColumnType: needsMetadata,

  // Without the primary key of the main entity, which needs metadata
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

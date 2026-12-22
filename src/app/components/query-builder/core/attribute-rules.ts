/**
 * The rules of one attribute value, by the ids of the node type registry. The rules about names are done in part:
 * whether an entity or a column of that name exists is not checked, it needs metadata.
 */
import { AttributeData } from '../models/constants/attribute-data';
import { AttributeNames } from '../models/constants/attribute-names';
import { LinkTypeOptions } from '../models/constants/ui/link-type-options';
import { findOperator } from '../models/constants/condition-operators';
import { isFetchXmlBoolean, isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { AttributeValidatorId } from '../models/node-types';
import {
  COLUMN_ENTITY_COULD_NOT_BE_CHECKED,
  COLUMN_ENTITY_NOT_VALID,
  LINK_ENTITY_COULD_NOT_BE_CHECKED,
  LINK_ENTITY_NAME_NOT_VALID,
  PARENT_ENTITY_COULD_NOT_BE_CHECKED,
  PARENT_ENTITY_NOT_VALID
} from './consequence-errors';
import { ModelNode, attributeValue } from './model-node';
import { Finding, RuleContext } from './rule-context';

export type AttributeRule = (value: string, node: ModelNode, context: RuleContext) => readonly Finding[];

const OK: readonly Finding[] = [];

const error = (message: string): Finding[] => [{ message }];

const NO_PARENT_ENTITY = 'Please setup a parent entity';

const ALIAS_PATTERN = /^[A-Za-z_][A-Za-z0-9_.]*$/;

const FILTER_TYPES: readonly string[] = ['and', 'or'];

const hasName = (node: ModelNode | undefined): boolean => !!node && attributeValue(node, AttributeNames.entityName) !== undefined;

/** The error that follows from a name of an entity that is not valid, or none. */
function followsFrom(entity: ModelNode, context: RuleContext, notValid: string, notChecked: string): readonly Finding[] {
  const verdict = context.nameVerdict(entity);
  if (verdict === 'valid') {
    return OK;
  }
  return error(verdict === 'couldNotCheck' ? notChecked : notValid);
}

function wholeNumber(max?: number): AttributeRule {
  return value => {
    const text = value.trim();
    if (!text || (/^\d+$/.test(text) && Number(text) >= 1 && (max === undefined || Number(text) <= max))) {
      return OK;
    }
    return error(max === undefined
      ? `Must be a whole number of 1 or more (now "${text}").`
      : `Must be a whole number from 1 to ${max} (now "${text}").`);
  };
}

export const ATTRIBUTE_RULES: Record<AttributeValidatorId, AttributeRule> = {
  entityName: value => value ? OK : error('Entity name is required'),

  alias: value => !value || ALIAS_PATTERN.test(value)
    ? OK
    : error('Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.'),

  attributeName: (value, node, context) => {
    const parent = context.index.ownerOf.get(node.id);
    if (!hasName(parent)) {
      return error(NO_PARENT_ENTITY);
    }
    if (!value) {
      return error('Please enter an attribute name');
    }
    return followsFrom(parent!, context, PARENT_ENTITY_NOT_VALID, PARENT_ENTITY_COULD_NOT_BE_CHECKED);
  },

  nodeColumnName: (value, node, context) => {
    // An empty column is asked for by the node rules of condition and order
    if (!value.trim()) {
      return OK;
    }
    const entityName = attributeValue(node, AttributeNames.conditionEntity);
    const owner = entityName ? context.names.find(node, entityName) : context.index.ownerOf.get(node.id);
    // The error of a name that nothing answers to is on `entityname`
    if (entityName && !owner) {
      return OK;
    }
    if (!hasName(owner ?? undefined)) {
      return error(NO_PARENT_ENTITY);
    }
    return followsFrom(owner!, context, COLUMN_ENTITY_NOT_VALID, COLUMN_ENTITY_COULD_NOT_BE_CHECKED);
  },

  nodeEntityName: (value, node, context) => {
    const problem = context.names.problem(node, value);
    return problem ? error(problem) : OK;
  },

  aggregateFunction: value => !value.trim() || AttributeData.AggregateFuncNames.includes(value.trim())
    ? OK
    : error(`'${value}' is not a valid aggregate function name`),

  conditionOperator: value => {
    const operator = value.trim().toLowerCase();
    if (findOperator(operator)?.rejected) {
      return error(`Dataverse does not support the operator '${operator}'`);
    }
    return !operator || AttributeData.ConditionOperators.includes(operator)
      ? OK
      : error(`'${value}' is not a valid condition operator`);
  },

  aggregateWithFetchAggregate: (value, _node, context) => {
    const hasFunction = !!value.trim() && value.trim() !== 'false';
    return !context.aggregateQuery && hasFunction ? error('Turn on Aggregate on the Fetch node to use an aggregate function') : OK;
  },

  groupBy: (value, _node, context) => !context.aggregateQuery && isFetchXmlTrue(value)
    ? error('Turn on Aggregate on the Fetch node to use Group by')
    : OK,

  dateGrouping: value => !value.trim() || AttributeData.DateGroupingNames.includes(value.trim())
    ? OK
    : error(`'${value}' is not a valid date grouping name`),

  boolean: value => isFetchXmlBoolean(value) ? OK : error('The value must be a boolean.'),

  positiveInteger5000: wholeNumber(5000),

  positiveInteger: wholeNumber(),

  linkFromAttribute: (_value, node, context) => hasName(node)
    ? followsFrom(node, context, LINK_ENTITY_NAME_NOT_VALID, LINK_ENTITY_COULD_NOT_BE_CHECKED)
    : error('Link entity name is required'),

  linkToAttribute: (value, node, context) => {
    const parent = context.index.ownerOf.get(node.id);
    if (!hasName(parent)) {
      return error(NO_PARENT_ENTITY);
    }
    // `to` is optional in FetchXML
    return value ? followsFrom(parent!, context, PARENT_ENTITY_NOT_VALID, PARENT_ENTITY_COULD_NOT_BE_CHECKED) : OK;
  },

  linkType: value => !value.trim() || LinkTypeOptions.includes(value) ? OK : error('Invalid link type.'),

  filterType: value => !value.trim() || FILTER_TYPES.includes(value) ? OK : error(`Invalid filter type. Use 'and' or 'or'.`)
};

/** The rules of one attribute value, by the ids of the node type registry. */
import { AttributeData } from '../models/constants/attribute-data';
import { AttributeNames } from '../models/constants/attribute-names';
import { LinkTypeOptions } from '../models/constants/ui/link-type-options';
import { UNION_HINT } from '../models/constants/ui/sql-options';
import { findOperator } from '../models/constants/condition-operators';
import { isFetchXmlBoolean, isFetchXmlTrue, valueUnlessFalse } from '../models/fetch-xml-boolean';
import { AttributeValidatorId } from '../models/node-types';
import {
  COLUMN_ENTITY_COULD_NOT_BE_CHECKED,
  COLUMN_ENTITY_NOT_VALID,
  LINK_ENTITY_COULD_NOT_BE_CHECKED,
  LINK_ENTITY_NAME_NOT_SET,
  LINK_ENTITY_NAME_NOT_VALID,
  PARENT_ENTITY_COULD_NOT_BE_CHECKED,
  PARENT_ENTITY_NOT_SET,
  PARENT_ENTITY_NOT_VALID
} from './consequence-errors';
import { findByName } from './metadata';
import { CHECKING, MetadataRuleId, OK, judge } from './metadata-rules';
import { ModelNode, attributeValue, hasName } from './model-node';
import { Finding, RuleContext } from './rule-context';

export type AttributeRule = (value: string, node: ModelNode, context: RuleContext) => readonly Finding[];

const error = (message: string): Finding[] => [{ message }];

/** The entity answered with no columns at all: the list did not load, which says nothing about the name. */
const NO_COLUMNS_LOADED = 'No columns loaded';

const ALIAS_PATTERN = /^[A-Za-z_][A-Za-z0-9_.]*$/;

const FILTER_TYPES: readonly string[] = ['and', 'or'];

const nameOf = (entity: ModelNode): string => attributeValue(entity, AttributeNames.entityName)!;

/** What a name that is not yet, or not, valid means for what depends on it. Null when it is valid. */
function followsFrom(entity: ModelNode, context: RuleContext, notValid: string, notChecked: string): readonly Finding[] | null {
  switch (context.nameVerdict(entity)) {
    case 'valid':
      return null;
    case 'checking':
      return CHECKING;
    case 'couldNotCheck':
      return error(notChecked);
    case 'invalid':
      return error(notValid);
  }
}

/** Whether the table has a column of this name, compared exactly, as Dataverse does. */
function columnOf(rule: MetadataRuleId, node: ModelNode, context: RuleContext, table: string, column: string): readonly Finding[] {
  return judge(rule, context.metadataFor(node).columns(table), columns => {
    if (columns.length === 0) {
      return error(NO_COLUMNS_LOADED);
    }
    return findByName(columns, column) ? OK : error(`'${column}' is not a valid attribute.`);
  });
}

/**
 * The same for the `from` or `to` of a link-entity. A column the table has but a join does not support gets its
 * own text: the name is right, the type is the problem.
 */
function joinColumnOf(rule: MetadataRuleId, node: ModelNode, context: RuleContext, table: string, column: string): readonly Finding[] {
  return judge(rule, context.metadataFor(node).joinColumns(table), ({ usable, unsupported }) => {
    if (usable.length === 0 && unsupported.length === 0) {
      return error(NO_COLUMNS_LOADED);
    }
    if (findByName(usable, column)) {
      return OK;
    }
    return error(findByName(unsupported, column)
      ? `'${column}' is a column of ${table}, but this app does not support joins on its type.`
      : `'${column}' is not a column of ${table}.`);
  });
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
  entityName: (value, node, context) => {
    if (!value) {
      return error('Entity name is required');
    }
    return judge('entityName', context.metadataFor(node).entities(),
      entities => findByName(entities, value) ? OK : error(`Entity '${value}' not found.`));
  },

  alias: value => !value || ALIAS_PATTERN.test(value)
    ? OK
    : error('Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.'),

  attributeName: (value, node, context) => {
    const parent = context.index.ownerOf.get(node.id);
    if (!hasName(parent)) {
      return error(PARENT_ENTITY_NOT_SET);
    }
    if (!value) {
      return error('Please enter an attribute name');
    }
    return followsFrom(parent!, context, PARENT_ENTITY_NOT_VALID, PARENT_ENTITY_COULD_NOT_BE_CHECKED)
      ?? columnOf('attributeName', node, context, nameOf(parent!), value);
  },

  nodeColumnName: (value, node, context) => {
    // An empty column is asked for by the node rules of condition and order
    if (!value.trim()) {
      return OK;
    }
    const owner = context.columnOwner(node);
    // The error of a name that nothing answers to is on `entityname`
    if (owner === null) {
      return OK;
    }
    if (!hasName(owner)) {
      return error(PARENT_ENTITY_NOT_SET);
    }
    return followsFrom(owner!, context, COLUMN_ENTITY_NOT_VALID, COLUMN_ENTITY_COULD_NOT_BE_CHECKED)
      ?? columnOf('nodeColumnName', node, context, nameOf(owner!), value);
  },

  nodeEntityName: (value, node, context) => {
    const problem = context.names.problem(node, value);
    return problem ? error(problem) : OK;
  },

  aggregateFunction: value => {
    const name = valueUnlessFalse(value);
    return !name || AttributeData.AggregateFuncNames.includes(name)
      ? OK
      : error(`'${value}' is not a valid aggregate function name`);
  },

  conditionOperator: value => {
    const operator = value.trim().toLowerCase();
    if (findOperator(operator)?.rejected) {
      return error(`Dataverse does not support the operator '${operator}'`);
    }
    return !operator || AttributeData.ConditionOperators.includes(operator)
      ? OK
      : error(`'${value}' is not a valid condition operator`);
  },

  aggregateWithFetchAggregate: (value, _node, context) => !context.aggregateQuery && valueUnlessFalse(value)
    ? error('Turn on Aggregate on the Fetch node to use an aggregate function')
    : OK,

  groupBy: (value, _node, context) => !context.aggregateQuery && isFetchXmlTrue(value)
    ? error('Turn on Aggregate on the Fetch node to use Group by')
    : OK,

  dateGrouping: value => !value.trim() || AttributeData.DateGroupingNames.includes(value.trim())
    ? OK
    : error(`'${value}' is not a valid date grouping name`),

  boolean: value => isFetchXmlBoolean(value) ? OK : error('The value must be a boolean.'),

  positiveInteger5000: wholeNumber(5000),

  positiveInteger: wholeNumber(),

  linkFromAttribute: (value, node, context) => {
    if (!hasName(node)) {
      return error(LINK_ENTITY_NAME_NOT_SET);
    }
    const follows = followsFrom(node, context, LINK_ENTITY_NAME_NOT_VALID, LINK_ENTITY_COULD_NOT_BE_CHECKED);
    // `from` is optional in FetchXML
    return follows ?? (value ? joinColumnOf('linkFromAttribute', node, context, nameOf(node), value) : OK);
  },

  linkToAttribute: (value, node, context) => {
    const parent = context.index.ownerOf.get(node.id);
    if (!hasName(parent)) {
      return error(PARENT_ENTITY_NOT_SET);
    }
    // `to` is optional in FetchXML
    if (!value) {
      return OK;
    }
    return followsFrom(parent!, context, PARENT_ENTITY_NOT_VALID, PARENT_ENTITY_COULD_NOT_BE_CHECKED)
      ?? joinColumnOf('linkToAttribute', node, context, nameOf(parent!), value);
  },

  linkType: value => !value.trim() || LinkTypeOptions.includes(value) ? OK : error('Invalid link type.'),

  filterType: value => !value.trim() || FILTER_TYPES.includes(value) ? OK : error(`Invalid filter type. Use 'and' or 'or'.`),

  filterHint: (value, node, context) => {
    if (!value) {
      return OK;
    }
    if (value !== UNION_HINT) {
      return error(`'${value}' is not a hint Dataverse accepts. Choose Union or remove the hint.`);
    }
    const findings: Finding[] = [];
    if (attributeValue(node, AttributeNames.filterType) !== 'or') {
      findings.push({ message: 'Union works only with the filter type Or.' });
    }
    if (!context.index.off.has(node.id) && context.filtersWithHint(UNION_HINT) > 1) {
      findings.push({ message: 'Only one filter of the query can have the hint Union.' });
    }
    return findings;
  }
};

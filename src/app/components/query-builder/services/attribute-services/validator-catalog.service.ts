import { FilterTypeValidatorService } from './validators/attributes/filter-type-validator.service';
import { Injectable, Injector, Type } from '@angular/core';
import { AttributeValidatorId, NodeValidatorId } from '../../models/node-types';
import { IAttributeValidator } from './abstract/i-attribute-validator';
import { INodeValidator } from './abstract/i-node-validator';
import { AttributeNameWithParentEntityServerValidatorService } from './validators/attributes/attribute-name-with-parent-entity-server-validator.service';
import { AttributeAliasValueValidatorService } from './validators/attributes/attribute-alias-value-validator.service';
import { AttributeAggregateConditionFetchAggregateValidatorService } from './validators/attributes/attribute-aggregate-condition-fetch-aggregate-validator.service';
import { AttributeAggregateGroupByValidatorService } from './validators/attributes/attribute-aggregate-groupby-validator.service';
import { EntityNameServerValidatorService } from './validators/attributes/entity-name-server-validator.service';
import { FromAttributeLinkEntityServerValidatorService } from './validators/attributes/from-attribute-link-entity-server-validator.service';
import { ToAttributeLinkEntityServerValidatorService } from './validators/attributes/to-attribute-link-entity-server-validator.service';
import { LinkTypeValidatorService } from './validators/attributes/link-type-validator.service';
import { AttributeConditionOperatorValidatorService } from './validators/attributes/parser/attribute-condition-operator-validator.service';
import { AttributeAggregateFunctionNameValidatorService } from './validators/attributes/parser/attribute-aggregate-function-name-validator.service';
import { AttributeDateGroupingNameValidatorService } from './validators/attributes/parser/attribute-dategrouping-name-validator.service';
import { PositiveInteger5000ValidatorService, PositiveIntegerValidatorService } from './validators/attributes/parser/type-whole-number-validator.service';
import { TypeBooleanValidatorService } from './validators/attributes/parser/type-boolean-validator.service';
import { NodeEntityNameValidatorService } from './validators/attributes/node-entity-name-validator.service';
import { NodeColumnNameServerValidatorService } from './validators/attributes/node-column-name-server-validator.service';
import { AliasCollisionNodeValidatorService } from './validators/nodes/alias-collision-node-validator.service';
import { AttributeNodeAggregateRequiredAliasValidatorService } from './validators/nodes/attribute-node-aggregate-required-alias-validator.service';
import { AttributeNodeAggregateColumnTypeValidatorService } from './validators/nodes/attribute-node-aggregate-column-type-validator.service';
import { AttributeNodeAggregateRoleValidatorService } from './validators/nodes/attribute-node-aggregate-role-validator.service';
import { AttributeNodeRequiredNameValidatorService } from './validators/nodes/attribute-node-required-name-validator.service';
import { ConditionNodeRequiredPartsValidatorService } from './validators/nodes/condition-node-required-parts-validator.service';
import { ConditionNodeValueFormatValidatorService } from './validators/nodes/condition-node-value-format-validator.service';
import { ConditionNodeHierarchyOperatorValidatorService } from './validators/nodes/condition-node-hierarchy-operator-validator.service';
import { ConditionNodeColumnComparisonValidatorService } from './validators/nodes/condition-node-column-comparison-validator.service';
import { EntityNodeRequiredNameValidatorService } from './validators/nodes/entity-node-required-name-validator.service';
import { LinkPlacementNodeValidatorService } from './validators/nodes/link-placement-node-validator.service';
import { FilteringLinkColumnsNodeValidatorService } from './validators/nodes/filtering-link-columns-node-validator.service';
import { OrderNodeColumnTypeValidatorService } from './validators/nodes/order-node-column-type-validator.service';
import { FetchNodeTopPagingValidatorService } from './validators/nodes/fetch-node-top-paging-validator.service';
import { OrderNodeRequiredAttributeValidatorService } from './validators/nodes/order-node-required-attribute-validator.service';

// The registry (models/node-types.ts) names validators by id; this is where an id becomes a class.
// A new validator is an id there and a line here; the compiler checks that none is missing.

const ATTRIBUTE_VALIDATORS: Record<AttributeValidatorId, Type<IAttributeValidator>> = {
  entityName: EntityNameServerValidatorService,
  alias: AttributeAliasValueValidatorService,
  attributeName: AttributeNameWithParentEntityServerValidatorService,
  nodeColumnName: NodeColumnNameServerValidatorService,
  nodeEntityName: NodeEntityNameValidatorService,
  aggregateFunction: AttributeAggregateFunctionNameValidatorService,
  conditionOperator: AttributeConditionOperatorValidatorService,
  aggregateWithFetchAggregate: AttributeAggregateConditionFetchAggregateValidatorService,
  groupBy: AttributeAggregateGroupByValidatorService,
  dateGrouping: AttributeDateGroupingNameValidatorService,
  boolean: TypeBooleanValidatorService,
  positiveInteger5000: PositiveInteger5000ValidatorService,
  positiveInteger: PositiveIntegerValidatorService,
  linkFromAttribute: FromAttributeLinkEntityServerValidatorService,
  linkToAttribute: ToAttributeLinkEntityServerValidatorService,
  linkType: LinkTypeValidatorService,
  filterType: FilterTypeValidatorService,
};

const NODE_VALIDATORS: Record<NodeValidatorId, Type<INodeValidator>> = {
  entityRequiredName: EntityNodeRequiredNameValidatorService,
  attributeRequiredName: AttributeNodeRequiredNameValidatorService,
  attributeAggregateRequiredAlias: AttributeNodeAggregateRequiredAliasValidatorService,
  attributeAggregateRole: AttributeNodeAggregateRoleValidatorService,
  attributeAggregateColumnType: AttributeNodeAggregateColumnTypeValidatorService,
  conditionRequiredParts: ConditionNodeRequiredPartsValidatorService,
  conditionValueFormat: ConditionNodeValueFormatValidatorService,
  conditionHierarchyOperator: ConditionNodeHierarchyOperatorValidatorService,
  conditionColumnComparison: ConditionNodeColumnComparisonValidatorService,
  orderRequiredAttribute: OrderNodeRequiredAttributeValidatorService,
  orderColumnType: OrderNodeColumnTypeValidatorService,
  aliasCollision: AliasCollisionNodeValidatorService,
  linkPlacement: LinkPlacementNodeValidatorService,
  filteringLinkColumns: FilteringLinkColumnsNodeValidatorService,
  fetchTopPaging: FetchNodeTopPagingValidatorService,
};

@Injectable({ providedIn: 'root' })
export class ValidatorCatalogService {

  constructor(private injector: Injector) { }

  getAttributeValidators(ids: AttributeValidatorId[] = []): IAttributeValidator[] {
    return ids.map(id => this.injector.get(ATTRIBUTE_VALIDATORS[id]));
  }

  getNodeValidators(ids: NodeValidatorId[] = []): INodeValidator[] {
    return ids.map(id => this.injector.get(NODE_VALIDATORS[id]));
  }
}

import { Injectable } from '@angular/core';
import { Observable, combineLatest, distinctUntilChanged, map, takeUntil } from 'rxjs';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { isFetchXmlTrue } from '../../../../models/fetch-xml-boolean';
import { QueryNode } from '../../../../models/query-node';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { invalidAt } from '../../../../models/validation-result';
import { INodeValidator } from '../../abstract/i-node-validator';
import { isAggregateQuery$, valueOf$ } from './node-values';

export const NO_AGGREGATE_ROLE = 'Choose Group by or a function. Every attribute of an aggregate query needs one.';
export const TWO_AGGREGATE_ROLES = 'Use either Group by or a function, not both.';

/**
 * In an aggregate query every attribute is either grouped or aggregated, and not both: Dataverse rejects the others
 * (checked on an environment: a function with groupby="false" is rejected too). An empty value counts as no attribute, as a cleared form field leaves it.
 */
@Injectable({ providedIn: 'root' })
export class AttributeNodeAggregateRoleValidatorService implements INodeValidator {

  validate(node: QueryNode): Observable<ValidationResult> {
    return combineLatest([
      isAggregateQuery$(node),
      valueOf$(node, AttributeNames.attributeAggregate),
      valueOf$(node, AttributeNames.attributeGroupBy)
    ]).pipe(
      map(([isAggregate, aggregate, groupBy]): ValidationResult => {
        if (!isAggregate) {
          return VALID_RESULT;
        }

        const hasFunction = !!aggregate;
        if (hasFunction && groupBy) {
          return invalidAt(TWO_AGGREGATE_ROLES, AttributeNames.attributeAggregate);
        }
        return hasFunction || isFetchXmlTrue(groupBy) ? VALID_RESULT : invalidAt(NO_AGGREGATE_ROLE, AttributeNames.attributeAggregate, { afterLeave: true });
      }),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$)
    );
  }
}

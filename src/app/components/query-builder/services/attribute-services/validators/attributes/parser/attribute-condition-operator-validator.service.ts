import { Injectable } from '@angular/core';
import { NodeAttribute } from 'src/app/components/query-builder/models/node-attribute';
import { ValidationResult } from '../../../../validation.service';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { IAttributeValidator } from '../../../abstract/i-attribute-validator';
import { findOperator } from 'src/app/components/query-builder/models/constants/condition-operators';
import { map, Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
/**
 *  Validates that the condition operator is one FetchXML knows and Dataverse runs. Condition node.
 *  Validation applied on operator attribute of condition node. It checks against the full
 *  operator list, not the per-type UI lists: whether an operator suits a column type needs metadata.
 */
export class AttributeConditionOperatorValidatorService implements IAttributeValidator {

  constructor() { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {

    return attribute.value$.pipe(
      map(value => {
        const operator = (value ?? '').trim().toLowerCase();
        // An empty value is the same as no attribute; case is not checked because Dataverse's rule is unverified
        if (findOperator(operator)?.rejected) {
          return { isValid: false, errors: [`Dataverse does not support the operator '${operator}'`] };
        }
        const isValid = !operator || AttributeData.ConditionOperators.includes(operator);
        return {
          isValid,
          errors: isValid ? [] : [`'${value}' is not a valid condition operator`]
        };
      })
    )
  }
}

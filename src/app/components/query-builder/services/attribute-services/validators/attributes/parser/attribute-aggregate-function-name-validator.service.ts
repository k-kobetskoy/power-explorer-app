import { Injectable } from '@angular/core';
import { NodeAttribute } from 'src/app/components/query-builder/models/node-attribute';
import { ValidationResult } from '../../../../validation.service';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { IAttributeValidator } from '../../../abstract/i-attribute-validator';
import { map, Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
/**
 *  Validates that the aggregate function name is valid. Attribute node.
 *  Validation applied on aggregate attribute of attribute node.

 */
export class AttributeAggregateFunctionNameValidatorService implements IAttributeValidator {

  constructor() { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {

    return attribute.value$.pipe(
      map(value => {
        // An empty value is the same as no attribute: it is not rendered
        const isValid = !(value ?? '').trim() || AttributeData.AggregateFuncNames.includes(value.trim());
        return {
          isValid,
          errors: isValid ? [] : [`'${value}' is not a valid aggregate function name`]
        };
      })
    )
  }
}

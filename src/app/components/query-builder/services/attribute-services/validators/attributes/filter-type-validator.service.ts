import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { NodeAttribute } from 'src/app/components/query-builder/models/node-attribute';
import { VALID_RESULT, ValidationResult } from 'src/app/components/query-builder/models/validation-result';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';

import { FILTER_TYPES } from '../../../../models/constants/ui/filter-static-data';

/** The type of a filter is "and" or "or", lower case: Dataverse does not accept other spellings. */
@Injectable({
  providedIn: 'root'
})
export class FilterTypeValidatorService implements IAttributeValidator {

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    return attribute.value$.pipe(
      map(value => {
        if (value === undefined || value === null || value.trim() === '') { return VALID_RESULT; }

        const isValid = FILTER_TYPES.includes(value);

        return {
          isValid,
          errors: isValid ? [] : [`Invalid filter type. Use 'and' or 'or'.`]
        };
      })
    );
  }
}

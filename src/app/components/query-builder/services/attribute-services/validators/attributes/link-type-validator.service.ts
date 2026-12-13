import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { NodeAttribute } from 'src/app/components/query-builder/models/node-attribute';
import { VALID_RESULT, ValidationResult } from 'src/app/components/query-builder/models/validation-result';
import { LinkTypeOptions } from 'src/app/components/query-builder/models/constants/ui/link-type-options';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';

@Injectable({
  providedIn: 'root'
})
export class LinkTypeValidatorService implements IAttributeValidator {

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    return attribute.value$.pipe(
      map(value => {
        if (value === undefined || value === null || value.trim() === '') { return VALID_RESULT; }

        const isValid = LinkTypeOptions.includes(value);

        return {
          isValid,
          errors: isValid ? [] : [`Invalid link type.`]
        };
      })
    );
  }
}

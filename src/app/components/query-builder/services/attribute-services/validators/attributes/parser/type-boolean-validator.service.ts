import { isFetchXmlBoolean } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { Injectable } from '@angular/core';
import { IAttributeValidator } from '../../../abstract/i-attribute-validator';
import { distinctUntilChanged, map, Observable } from 'rxjs';
import { NodeAttribute } from '../../../../../models/node-attribute';
import { ValidationResult } from '../../../../validation.service';

@Injectable({ providedIn: 'root' })

/**
 * check if attribute's value is a boolean
 *   
 * */ 

export class TypeBooleanValidatorService implements IAttributeValidator {

  constructor() { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    return attribute.value$.pipe(
      distinctUntilChanged(),
      map(value => {
        const isValid = this.isBoolean(String(value || ''));
        return {
          isValid,
          errors: isValid ? [] : [`The value must be a boolean.`]
        };
      })
    );
  }

  private isBoolean(value: string): boolean {
    return isFetchXmlBoolean(value);
  }
}

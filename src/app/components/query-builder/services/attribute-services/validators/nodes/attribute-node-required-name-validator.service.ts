import { Injectable } from '@angular/core';
import { map, Observable, Subject, NEVER, takeUntil, tap } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { invalidAt } from '../../../../models/validation-result';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { INodeValidator } from '../../abstract/i-node-validator';

@Injectable({ providedIn: 'root' })

/**
 *  Validates that the Attribute node has a 'name' attribute.
 */

export class AttributeNodeRequiredNameValidatorService implements INodeValidator {

  constructor() { }

  validate(node: QueryNode, destroyed$?: Subject<void>): Observable<ValidationResult> {
    return node.attributes$.pipe(
      map(attributes => {
        
        const nameAttribute = attributes.find(attr => attr.editorName === 'name');
        if(nameAttribute) {
          return VALID_RESULT;
        }

        return invalidAt(`Attribute 'name' is required.`, 'name');
      }),
      takeUntil(destroyed$ || NEVER),
    );
  }
}
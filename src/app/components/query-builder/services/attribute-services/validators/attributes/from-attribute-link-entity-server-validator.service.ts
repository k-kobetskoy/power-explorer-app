import { Injectable } from '@angular/core';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { NodeAttribute } from '../../../../models/node-attribute';
import { NEVER, Observable, catchError, distinctUntilChanged, map, of, switchMap, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { couldNotCheck } from '../../../../models/validation-result';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';

@Injectable({ providedIn: 'root' })
export class FromAttributeLinkEntityServerValidatorService implements IAttributeValidator {

  constructor(private attributeService: AttributeEntityService) { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    // The lookup runs once per entity, not on every change of the name being typed
    const lookup = sharedLookup((entityName: string) => this.attributeService.getJoinAttributes(entityName), attribute.destroyed$ ?? NEVER);
    const parentNode = attribute.parentNode;

    const entityNameAttribute$ = parentNode.attributes$.pipe(
      map(attributes => attributes.find(attr => attr.editorName === AttributeNames.linkEntity))
    );

    return entityNameAttribute$.pipe(
      switchMap(entityNameAttribute => {
        if (!entityNameAttribute) {
          return of({
            isValid: false,
            errors: ['Link entity name is required']
          });
        }
        return entityNameAttribute.validationResult$.pipe(
          switchMap(validationResult => {
            if (!validationResult.isValid) {
              return of({
                isValid: false,
                errors: ['Link entity name is not valid']
              });
            }

            return attribute.value$.pipe(
              distinctUntilChanged(),
              switchMap(attributeValue => {
                // `from` is optional in FetchXML and an empty one is not rendered
                if (!attributeValue) {
                  return of(VALID_RESULT);
                }
                return lookup(entityNameAttribute.value$.value).pipe(
                  map(attributes => {
                    if (!this.attributeService.hasActiveEnvironment) {
                      return VALID_RESULT;
                    }
                    const entityName = entityNameAttribute.value$.value;
                    const column = (attributes ?? []).find(attr => attr.logicalName.toLowerCase() === attributeValue.toLowerCase());
                    return column ? VALID_RESULT : {
                      isValid: false,
                      errors: [`${attributeValue} is not a column of ${entityName}.`]
                    };
                  }),
                  // A failed load is not a verdict on the column: it is not valid until it can be checked
                  catchError(error => of(couldNotCheck(error)))
                );
              })
            )
          })
        );
      }), takeUntil(attribute?.destroyed$),
      catchError(error => {
        console.error('Error in attribute validation:', error);
        return of({
          isValid: false,
          errors: ['Validation error. Please check your configuration.']
        });
      })
    );

  }

}

import { Injectable } from '@angular/core';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { catchError, distinctUntilChanged, NEVER, Observable, of, switchMap, map, combineLatest, takeUntil, tap } from 'rxjs';
import { NodeAttribute } from '../../../../models/node-attribute';
import { ValidationResult } from '../../../validation.service';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { VALID_RESULT } from '../../../validation.service';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';

@Injectable({ providedIn: 'root' })

export class AttributeNameWithParentEntityServerValidatorService implements IAttributeValidator {

  constructor(private attributeService: AttributeEntityService) { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    // The lookup runs once per entity, not on every change of the name being typed
    const lookup = sharedLookup((entityName: string) => this.attributeService.getAttributes(entityName), attribute.destroyed$ ?? NEVER);
    const parentEntity = attribute.parentNode.getParentEntity();
    if (!parentEntity) {
      return of({
        isValid: false,
        errors: ['Please setup a parent entity']
      });
    }

    return parentEntity.attributes$.pipe(
      switchMap((attributes: NodeAttribute[]) => {
        const entityNameAttr = attributes.find(attr => attr.editorName === 'name');

        if (!entityNameAttr) {
          return of({
            isValid: false,
            errors: ['Please setup a parent entity']
          });
        }

        // The name is read when its validation result arrives, so the two always belong together
        const parentName$ = entityNameAttr.validationResult$.pipe(
          map(isValid => ({ isValid, entityLogicalName: entityNameAttr.value$.value }))
        );

        return combineLatest([
          attribute.value$.pipe(distinctUntilChanged()),
          parentName$
        ]).pipe(
          switchMap(([attributeName, { isValid, entityLogicalName }]) => {
            if (!attributeName) {
              return of({
                isValid: false,
                errors: ['Please enter an attribute name']
              });
            }

            if (!isValid.isValid) {
              return of({
                isValid: false,
                errors: ['Parent entity is not valid']
              });
            }

            const attrName = attributeName.toString().trim();
            const entityName = entityLogicalName.toString().trim();

            return lookup(entityName).pipe(
              map((attributes: AttributeModel[]) => {
                if (!this.attributeService.hasActiveEnvironment) {
                  return VALID_RESULT;
                }
                if (!attributes || attributes.length === 0) {
                  return {
                    isValid: false,
                    errors: [`Please verify the entity name.`]
                  };
                }

                const attributeWithProvidedName = attributes.find(attr =>
                  attr.logicalName.toLowerCase() === attrName.toLowerCase());

                return attributeWithProvidedName
                  ? VALID_RESULT
                  : {
                    isValid: false,
                    errors: [`'${attrName}' is not a valid attribute.`]
                  };
              }),
              catchError(error => {
                console.error('Error fetching attributes:', error);
                return of({
                  isValid: false,
                  errors: ['Error validating attribute. Please check attribute and entity configuration.']
                });
              })
            );
          })
        );
      }),
      takeUntil(attribute?.destroyed$),      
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

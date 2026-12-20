import { Injectable } from '@angular/core';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { NEVER, catchError, combineLatest, distinctUntilChanged, map, Observable, of, switchMap, takeUntil } from 'rxjs';
import { NodeAttribute } from 'src/app/components/query-builder/models/node-attribute';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { PARENT_ENTITY_NOT_VALID } from '../consequence-errors';
import { retryAfterChange } from '../../../entity-services/abstract/retry-after-change';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';

@Injectable({
  providedIn: 'root'
})
export class ToAttributeLinkEntityServerValidatorService implements IAttributeValidator {

constructor(private attributeService: AttributeEntityService) { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    // The lookup runs once per entity, not on every change of the name being typed
    const lookup = sharedLookup((entityName: string) => this.attributeService.getJoinAttributes(entityName), attribute.destroyed$ ?? NEVER);

    // The parent changes when a link is put above this one
    return attribute.parentNode.parentEntity$().pipe(switchMap(parentEntity => !parentEntity
      ? of({
        isValid: false,
        errors: ['Please setup a parent entity']
      })
      : parentEntity.attributes$.pipe(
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
            // `to` is optional in FetchXML and an empty one is not rendered
            if (!attributeName) {
              return of(VALID_RESULT);
            }
  
            if (!isValid.isValid) {
              return of({
                isValid: false,
                errors: [PARENT_ENTITY_NOT_VALID]
              });
            }
  
            const attrName = attributeName.toString();
            const entityName = entityLogicalName.toString();
  
            return retryAfterChange(() => lookup(entityName).pipe(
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
                  attr.logicalName === attrName);
  
                return attributeWithProvidedName
                  ? VALID_RESULT
                  : {
                    isValid: false,
                    errors: [`'${attrName}' is not a valid attribute.`]
                  };
              })
            ), this.attributeService.changes$);
          })
        );
      }))),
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

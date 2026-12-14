import { Injectable } from '@angular/core';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { catchError, distinctUntilChanged, map, NEVER, Observable, of, shareReplay, switchMap, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult, couldNotCheck } from '../../../../models/validation-result';
import { NodeAttribute } from '../../../../models/node-attribute';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';

@Injectable({ providedIn: 'root' })

export class EntityNameServerValidatorService implements IAttributeValidator {

  constructor(private entityService: EntityEntityService) { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {

    return this.entityService.getEntities().pipe(
      switchMap(entities => {
        return attribute.value$.pipe(
          distinctUntilChanged(),
          map((value) => {
            if (!value) return {
              isValid: false,
              errors: ['Entity name is required']
            };

            if (!this.entityService.hasActiveEnvironment) return VALID_RESULT;

            const entity = entities.find(e => e.logicalName === value);

            if (entity) {
              return VALID_RESULT;
            }

            return {
              isValid: false,
              errors: [`Entity '${value}' not found.`]
            };
          })
        );
      }),
      // A failed request of the entity list is not a verdict on the name: the entity is not valid until it can be checked
      catchError(error => of(couldNotCheck(error))),
      takeUntil(attribute?.destroyed$ || NEVER),
      //We need shareReplay because this validation is also called to check if the attribute name is valid. !Not sure about that.
      shareReplay({
        refCount: true,
        bufferSize: 1,
      })
    );
  }
}

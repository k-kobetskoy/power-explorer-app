import { Injectable } from '@angular/core';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { distinctUntilChanged, map, NEVER, Observable, shareReplay, switchMap, takeUntil, tap } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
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
      takeUntil(attribute?.destroyed$ || NEVER),
      //We need shareReplay because this validation is also called to check if the attribute name is valid. !Not sure about that.
      shareReplay({
        refCount: true,
        bufferSize: 1,
      })
    );
  }
}

import { Injectable } from '@angular/core';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { distinctUntilChanged, map, merge, NEVER, Observable, shareReplay, skip, switchMap, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../../models/validation-result';
import { NodeAttribute } from '../../../../models/node-attribute';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { retryAfterChange } from '../../../entity-services/abstract/retry-after-change';

@Injectable({ providedIn: 'root' })

export class EntityNameServerValidatorService implements IAttributeValidator {

  constructor(private entityService: EntityEntityService) { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {

    // A failed request of the entity list is not a verdict on the name: the entity is not valid until it
    // can be checked, and the check is made again when the metadata changes or the name is edited
    const retryOn$ = merge(this.entityService.changes$, attribute.value$.pipe(distinctUntilChanged(), skip(1)));

    return retryAfterChange(() => this.entityService.getEntities().pipe(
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
      })
    ), retryOn$).pipe(
      takeUntil(attribute?.destroyed$ || NEVER),
      //We need shareReplay because this validation is also called to check if the attribute name is valid. !Not sure about that.
      shareReplay({
        refCount: true,
        bufferSize: 1,
      })
    );
  }
}

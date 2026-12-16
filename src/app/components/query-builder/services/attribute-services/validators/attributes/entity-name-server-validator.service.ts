import { Injectable } from '@angular/core';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { catchError, combineLatest, concat, defer, distinctUntilChanged, map, merge, NEVER, Observable, of, shareReplay, switchMap, take, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult, couldNotCheck } from '../../../../models/validation-result';
import { NodeAttribute } from '../../../../models/node-attribute';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';

@Injectable({ providedIn: 'root' })

export class EntityNameServerValidatorService implements IAttributeValidator {

  constructor(private entityService: EntityEntityService) { }

  /**
   * The entity list, or why there is none. Never ends: a failed load is a value, and the load is tried
   * again when the environment, the cache or the sign-in changes. A change also drops the verdict
   * of the previous list until the new one is there.
   */
  private entitiesState$(): Observable<EntitiesState> {
    const attempt = (): Observable<EntitiesState> => this.entityService.getEntities().pipe(
      map((entities): EntitiesState => ({ entities })),
      catchError(error => concat(
        of<EntitiesState>({ error }),
        this.entityService.changes$.pipe(take(1), switchMap(attempt))
      ))
    );
    return merge(
      this.entityService.changes$.pipe(map((): EntitiesState => ({ checking: true }))),
      defer(attempt)
    );
  }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {

    return combineLatest([
      attribute.value$.pipe(distinctUntilChanged()),
      this.entitiesState$()
    ]).pipe(
      map(([value, state]): ValidationResult => {
        if (!value) return {
          isValid: false,
          errors: ['Entity name is required']
        };

        if (!this.entityService.hasActiveEnvironment) return VALID_RESULT;

        // A failed request of the entity list is not a verdict on the name: the entity is not valid until it can be checked
        if ('error' in state) return couldNotCheck(state.error);
        if ('checking' in state) return { isValid: false, errors: [] };

        if (state.entities.some(e => e.logicalName === value)) {
          return VALID_RESULT;
        }

        return {
          isValid: false,
          errors: [`Entity '${value}' not found.`]
        };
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

type EntitiesState = { entities: EntityModel[] } | { error: unknown } | { checking: true };

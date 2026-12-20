import { Injectable, Injector, inject } from '@angular/core';
import { Observable, combineLatest, distinctUntilChanged, NEVER, of, switchMap, takeUntil } from 'rxjs';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';
import { NodeTreeService } from '../../../node-tree.service';
import { NodeAttribute } from '../../../../models/node-attribute';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { COLUMN_ENTITY_COULD_NOT_BE_CHECKED, COLUMN_ENTITY_NOT_VALID } from '../consequence-errors';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { columnNameCheck$ } from './column-name-check';
import { columnOwnerState$ } from './column-owner-state';

/**
 * Checks the column named by `attribute` of a condition or an order against the metadata of its entity.
 * An empty column is valid here: the node validators of condition and order ask for it. So is a column
 * of an `entityname` that nothing answers to: the error is on `entityname` (NodeEntityNameValidatorService).
 */
@Injectable({ providedIn: 'root' })
export class NodeColumnNameServerValidatorService implements IAttributeValidator {

  private readonly attributeService = inject(AttributeEntityService);
  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    const lookup = sharedLookup((entityName: string) => this.attributeService.getAttributes(entityName), attribute.destroyed$ ?? NEVER);
    const node = attribute.parentNode;

    return combineLatest([
      attribute.value$.pipe(distinctUntilChanged()),
      columnOwnerState$(node, this.injector.get(NodeTreeService))
    ]).pipe(
      switchMap(([column, owner]): Observable<ValidationResult> => {
        if (!column.trim()) {
          return of(VALID_RESULT);
        }
        if ('unresolved' in owner) {
          return of(VALID_RESULT);
        }
        if ('problem' in owner) {
          return of({ isValid: false, errors: [owner.problem] });
        }
        if (!owner.isValid) {
          return of({ isValid: false, errors: [owner.couldNotCheck ? COLUMN_ENTITY_COULD_NOT_BE_CHECKED : COLUMN_ENTITY_NOT_VALID] });
        }
        return columnNameCheck$(this.attributeService, lookup, column, owner.entityLogicalName);
      }),
      takeUntil(attribute.destroyed$ ?? NEVER)
    );
  }
}

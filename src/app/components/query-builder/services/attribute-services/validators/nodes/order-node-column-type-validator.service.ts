import { Injectable, Injector, inject } from '@angular/core';
import { Observable, catchError, combineLatest, concat, distinctUntilChanged, map, of, switchMap, take, takeUntil } from 'rxjs';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { AttributeType } from '../../../../models/constants/dataverse/attribute-types';
import { QueryNode } from '../../../../models/query-node';
import { invalidAt } from '../../../../models/validation-result';
import { INodeValidator } from '../../abstract/i-node-validator';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';
import { NodeTreeService } from '../../../node-tree.service';
import { columnOwnerState$ } from '../attributes/column-owner-state';
import { isAggregateQuery$, valueOf$ } from './node-values';

/**
 * Checks that an order sorts by a column Dataverse can sort by: it rejects a multi-select choice column ("GroupBy or
 * OrderBy Query is not supported", checked on an environment, PER-215). The form does not offer such a column, but
 * the XML can name it. A column that is not known, or not loaded, is not an error here: the name check says so.
 */
@Injectable({ providedIn: 'root' })
export class OrderNodeColumnTypeValidatorService implements INodeValidator {

  private readonly attributeService = inject(AttributeEntityService);
  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const lookup = sharedLookup((entityName: string) => this.attributeService.getAttributes(entityName), node.destroyed$);

    return combineLatest([
      isAggregateQuery$(node),
      valueOf$(node, AttributeNames.orderAttribute),
      columnOwnerState$(node, this.injector.get(NodeTreeService))
    ]).pipe(
      switchMap(([isAggregate, column, owner]): Observable<ValidationResult> => {
        if (isAggregate || !column || !('entityLogicalName' in owner) || !owner.isValid || !this.attributeService.hasActiveEnvironment) {
          return of(VALID_RESULT);
        }

        // Not loaded is not an error: it asks again after a change
        const attempt = (): Observable<ValidationResult> => lookup(owner.entityLogicalName).pipe(
          map(columns => columns?.find(candidate => candidate.logicalName === column)?.attributeType === AttributeType.MULTI_SELECT_PICKLIST
            ? invalidAt(`Dataverse cannot sort by the multi-select choice column '${column}'.`, AttributeNames.orderAttribute)
            : VALID_RESULT),
          catchError(() => concat(of(VALID_RESULT), this.attributeService.changes$.pipe(take(1), switchMap(attempt))))
        );
        return attempt();
      }),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$)
    );
  }
}

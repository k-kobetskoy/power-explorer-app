import { Injectable, Injector, inject } from '@angular/core';
import { Observable, catchError, combineLatest, concat, distinctUntilChanged, map, of, switchMap, take, takeUntil } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { AttributeType } from '../../../../models/constants/dataverse/attribute-types';
import { DATE_GROUPING_REQUIRED, DATE_TYPE, aggregateTypeProblem } from '../../../../models/constants/aggregate-column-types';
import { isFetchXmlTrue } from '../../../../models/fetch-xml-boolean';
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
 * In an aggregate query, checks the column against its function and Group by (checked on an environment): Dataverse
 * rejects Sum on text, Group by on a date without a date grouping, and so on. A column that is not known, or not
 * loaded, is not an error here: the name check says so.
 */
@Injectable({ providedIn: 'root' })
export class AttributeNodeAggregateColumnTypeValidatorService implements INodeValidator {

  private readonly attributeService = inject(AttributeEntityService);
  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const lookup = sharedLookup((entityName: string) => this.attributeService.getAttributes(entityName), node.destroyed$);

    return combineLatest([
      isAggregateQuery$(node),
      valueOf$(node, AttributeNames.attributeName),
      valueOf$(node, AttributeNames.attributeAggregate),
      valueOf$(node, AttributeNames.attributeGroupBy),
      valueOf$(node, AttributeNames.attributeDateGrouping),
      columnOwnerState$(node, this.injector.get(NodeTreeService))
    ]).pipe(
      switchMap(([isAggregate, column, aggregate, groupBy, dateGrouping, owner]): Observable<ValidationResult> => {
        const needsType = isAggregate && !!column && (!!aggregate || (isFetchXmlTrue(groupBy) && !dateGrouping));
        if (!needsType || !('entityLogicalName' in owner) || !owner.isValid) {
          return of(VALID_RESULT);
        }
        return this.typeOf$(lookup, owner.entityLogicalName, column).pipe(
          map(type => this.check(type, column, aggregate, isFetchXmlTrue(groupBy), dateGrouping))
        );
      }),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$)
    );
  }

  private typeOf$(lookup: (entityName: string) => Observable<AttributeModel[]>, entityName: string, column: string): Observable<string | null> {
    const attempt = (): Observable<string | null> => lookup(entityName).pipe(
      map(columns => this.attributeService.hasActiveEnvironment ? columns?.find(candidate => candidate.logicalName === column)?.attributeType ?? null : null),
      // Not loaded is not a type error. It asks again after a change.
      catchError(() => concat(of(null), this.attributeService.changes$.pipe(take(1), switchMap(attempt))))
    );
    return attempt();
  }

  private check(type: string | null, column: string, aggregate: string, grouped: boolean, dateGrouping: string): ValidationResult {
    const problem = aggregateTypeProblem(aggregate, type, column);
    if (problem) {
      return invalidAt(problem, AttributeNames.attributeAggregate);
    }
    if (grouped && type === AttributeType.MULTI_SELECT_PICKLIST) {
      return invalidAt(`Dataverse cannot group by the multi-select choice column '${column}'.`, AttributeNames.attributeGroupBy);
    }
    if (grouped && !dateGrouping && type === DATE_TYPE) {
      return invalidAt(DATE_GROUPING_REQUIRED, AttributeNames.attributeDateGrouping, { afterLeave: true });
    }
    return VALID_RESULT;
  }
}

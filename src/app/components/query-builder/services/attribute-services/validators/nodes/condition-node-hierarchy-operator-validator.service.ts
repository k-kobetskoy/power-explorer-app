import { Injectable, Injector, inject } from '@angular/core';
import { Observable, catchError, combineLatest, concat, distinctUntilChanged, map, of, switchMap, take, takeUntil } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { QueryNode } from '../../../../models/query-node';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { AttributeType } from '../../../../models/constants/dataverse/attribute-types';
import { findOperator, isHierarchyOperator, suitsColumn } from '../../../../models/constants/condition-operators';
import { INodeValidator } from '../../abstract/i-node-validator';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';
import { NodeTreeService } from '../../../node-tree.service';
import { columnOwnerState$ } from '../attributes/column-owner-state';

/**
 * Checks that a hierarchy operator (under, above and the like) stands on a column that Dataverse accepts it on: the
 * primary key of a table with a hierarchical relationship. The rule is the one of the operator select
 * (`isHierarchyKey` in condition-operators.ts). Without metadata, and for a column or an entity that is unknown,
 * there is no error here (see NodeColumnNameServerValidatorService). The error is on the operator.
 */
@Injectable({ providedIn: 'root' })
export class ConditionNodeHierarchyOperatorValidatorService implements INodeValidator {

  private readonly attributeService = inject(AttributeEntityService);
  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);
    const columnsOf = sharedLookup((entityName: string) => this.attributeService.getAttributes(entityName), node.destroyed$);
    const hierarchyKeysOf = sharedLookup((entityName: string) => this.attributeService.getHierarchyKeys(entityName), node.destroyed$);

    const operatorAndColumn$ = node.attributes$.pipe(
      switchMap(attributes => combineLatest([
        this.valueOf$(attributes.find(attribute => attribute.editorName === AttributeNames.conditionOperator)),
        this.valueOf$(attributes.find(attribute => attribute.editorName === AttributeNames.conditionAttribute))
      ])),
      map(([operator, column]) => ({ operator: operator.trim().toLowerCase(), column: column.trim() })),
      distinctUntilChanged((a, b) => a.operator === b.operator && a.column === b.column)
    );

    return combineLatest([operatorAndColumn$, columnOwnerState$(node, nodeTree)]).pipe(
      switchMap(([{ operator, column }, owner]): Observable<ValidationResult> => {
        const definition = findOperator(operator);
        if (!column || !definition || !isHierarchyOperator(definition) || !('entityLogicalName' in owner) || !owner.isValid) {
          return of(VALID_RESULT);
        }
        return this.check$(columnsOf, hierarchyKeysOf, owner.entityLogicalName, operator, column);
      }),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$)
    );
  }

  private valueOf$(attribute: { value$: Observable<string> } | undefined): Observable<string> {
    return attribute ? attribute.value$.pipe(map(value => value ?? '')) : of('');
  }

  private check$(
    columnsOf: (entityName: string) => Observable<AttributeModel[]>,
    hierarchyKeysOf: (entityName: string) => Observable<string[] | undefined>,
    entityName: string, operator: string, column: string
  ): Observable<ValidationResult> {
    if (!this.attributeService.hasActiveEnvironment) {
      return of(VALID_RESULT);
    }

    // Not loaded is not an error: it asks again after a change
    const attempt = (): Observable<ValidationResult> => columnsOf(entityName).pipe(
      switchMap(columns => {
        const type = columns?.find(candidate => candidate.logicalName === column)?.attributeType;
        if (!type) {
          return of(VALID_RESULT);
        }
        // The keys decide only for an id: any other type is told by its type alone
        const hierarchyKeys$ = type === AttributeType.UNIQUE_IDENTIFIER ? hierarchyKeysOf(entityName) : of(undefined);
        return hierarchyKeys$.pipe(map(hierarchyKeys => this.verdict(operator, column, type, hierarchyKeys)));
      }),
      catchError(() => concat(of(VALID_RESULT), this.attributeService.changes$.pipe(take(1), switchMap(attempt))))
    );
    return attempt();
  }

  private verdict(operator: string, column: string, type: string, hierarchyKeys: readonly string[] | undefined): ValidationResult {
    if (suitsColumn(findOperator(operator)!, { type, name: column, hierarchyKeys })) {
      return VALID_RESULT;
    }
    return {
      isValid: false,
      errors: [`Operator '${operator}' works only on the primary key of a table with a hierarchy. '${column}' is not one.`],
      targets: [{ field: AttributeNames.conditionOperator }]
    };
  }
}

import { Injectable, Injector, inject } from '@angular/core';
import { Observable, catchError, combineLatest, concat, distinctUntilChanged, map, merge, of, switchMap, take, takeUntil } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { ErrorTarget } from '../../../../models/validation-result';
import { VALUES_FIELD } from '../../../../models/node-errors';
import { QueryNode } from '../../../../models/query-node';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { ValueAttributeData } from '../../../../models/constants/attribute-data';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { checkValueFormat, valueKindFor } from '../../../../models/constants/value-format';
import { INodeValidator } from '../../abstract/i-node-validator';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';
import { MultiValueNodesService } from '../../../multi-value-nodes.service';
import { NodeTreeService } from '../../../node-tree.service';
import { columnOwnerState$ } from '../attributes/column-owner-state';

/** What the check reads from the condition. */
interface ConditionValues {
  operator: string;
  column: string;
  /** `value`, for an operator with one value. Absent when `valueof` is there: it compares two columns. */
  value: string | null;
  /** The `<value>` nodes, for an operator with several values. */
  values: string[];
}

/**
 * Checks that the values of a condition have the format of the column: `abc` in a whole number column, a broken
 * GUID. A missing value, an unknown column or entity, an operator the form does not offer for the column type, and
 * columns that are not loaded are not an error here (see ConditionNodeRequiredPartsValidatorService and
 * NodeColumnNameServerValidatorService). What Dataverse runs is not an error either (see value-format.ts).
 */
@Injectable({ providedIn: 'root' })
export class ConditionNodeValueFormatValidatorService implements INodeValidator {

  private readonly attributeService = inject(AttributeEntityService);
  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);
    const multiValues = this.injector.get(MultiValueNodesService);
    const lookup = sharedLookup((entityName: string) => this.attributeService.getAttributes(entityName), node.destroyed$);

    // The <value> children are other nodes: only the tree reports that one is added, removed or edited
    const values$ = merge(node.attributes$, nodeTree.treeChanged$).pipe(
      map(() => this.read(node, multiValues)),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b))
    );

    return combineLatest([values$, columnOwnerState$(node, nodeTree)]).pipe(
      switchMap(([values, owner]): Observable<ValidationResult> => {
        if (!this.hasValueToCheck(values) || !('entityLogicalName' in owner) || !owner.isValid) {
          return of(VALID_RESULT);
        }
        return this.checkAgainstColumns$(lookup, owner.entityLogicalName, values);
      }),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$)
    );
  }

  private read(node: QueryNode, multiValues: MultiValueNodesService): ConditionValues {
    const operator = this.textOf(node, AttributeNames.conditionOperator);
    const hasValueOf = !!this.textOf(node, AttributeNames.conditionValueOf);

    return {
      operator,
      column: this.textOf(node, AttributeNames.conditionAttribute),
      value: hasValueOf ? null : this.textOf(node, AttributeNames.conditionValue),
      values: multiValues.getValueNodes(node).map(valueNode => this.textOf(valueNode, ValueAttributeData.InnerText.EditorName))
    };
  }

  private hasValueToCheck({ operator, column, value, values }: ConditionValues): boolean {
    if (!column) {
      return false;
    }
    return FilterStaticData.isMultiValueOperator(operator) ? values.some(text => !!text) : !!value;
  }

  private checkAgainstColumns$(
    lookup: (entityName: string) => Observable<AttributeModel[]>, entityName: string, values: ConditionValues
  ): Observable<ValidationResult> {
    const attempt = (): Observable<ValidationResult> => lookup(entityName).pipe(
      map(columns => this.check(columns, values)),
      // Not loaded is not a format error: the name check says "Could not check". It asks again after a change.
      catchError(() => concat(of(VALID_RESULT), this.attributeService.changes$.pipe(take(1), switchMap(attempt))))
    );
    return attempt();
  }

  private check(columns: AttributeModel[], { operator, column, value, values }: ConditionValues): ValidationResult {
    if (!this.attributeService.hasActiveEnvironment) {
      return VALID_RESULT;
    }
    const attributeType = columns?.find(candidate => candidate.logicalName === column)?.attributeType;
    const kind = attributeType ? valueKindFor(operator, attributeType) : undefined;
    if (!kind) {
      return VALID_RESULT;
    }

    const errors: string[] = [];
    const targets: ErrorTarget[] = [];
    const examine = (text: string | null, field: string) => {
      const problem = text === null ? null : checkValueFormat(kind, text);
      if (problem) {
        errors.push(problem);
        targets.push({ field });
      }
    };

    if (FilterStaticData.isMultiValueOperator(operator)) {
      values.forEach(text => examine(text, VALUES_FIELD));
    } else {
      examine(value, AttributeNames.conditionValue);
    }

    return errors.length ? { isValid: false, errors, targets } : VALID_RESULT;
  }

  private textOf(node: QueryNode, attributeName: string): string {
    return (node.findAttribute(attributeName)?.value$.value ?? '').trim();
  }
}

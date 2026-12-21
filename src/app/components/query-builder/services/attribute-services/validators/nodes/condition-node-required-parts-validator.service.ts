import { Injectable, Injector, inject } from '@angular/core';
import { Observable, distinctUntilChanged, map, merge, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { ErrorTarget } from '../../../../models/validation-result';
import { VALUES_FIELD } from '../../../../models/node-errors';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { ValueAttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { FilterStaticData } from 'src/app/components/query-builder/models/constants/ui/filter-static-data';
import { comparesColumns } from 'src/app/components/query-builder/models/constants/column-comparison';
import { INodeValidator } from '../../abstract/i-node-validator';
import { NodeTreeService } from '../../../node-tree.service';
import { MultiValueNodesService } from '../../../multi-value-nodes.service';

/**
 * Validates that a condition has a column, and a number of values that fits its operator.
 * A value of an operator without values is only a warning (see query-warnings.ts).
 */
@Injectable({ providedIn: 'root' })
export class ConditionNodeRequiredPartsValidatorService implements INodeValidator {

  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);
    const multiValueNodes = this.injector.get(MultiValueNodesService);

    // The <value> children are other nodes: only the tree reports that one is added, removed or edited
    return merge(node.attributes$, nodeTree.treeChanged$).pipe(
      map(() => this.check(node, multiValueNodes)),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$),
    );
  }

  private check(node: QueryNode, multiValueNodes: MultiValueNodesService): ValidationResult {
    const errors: string[] = [];
    const targets: ErrorTarget[] = [];
    const add = (message: string, field: string) => { errors.push(message); targets.push({ field }); };
    const operator = this.textOf(node, AttributeNames.conditionOperator);

    if (!this.textOf(node, AttributeNames.conditionAttribute)) {
      add(`Attribute 'attribute' is required.`, AttributeNames.conditionAttribute);
    }

    if (FilterStaticData.isMultiValueOperator(operator)) {
      const valueNodes = multiValueNodes.getValueNodes(node);
      const filledCount = valueNodes
        .filter(valueNode => this.textOf(valueNode, ValueAttributeData.InnerText.EditorName)).length;

      if (FilterStaticData.isTwoValueOperator(operator)) {
        // An empty <value> still goes into the XML, and Dataverse counts it
        if (valueNodes.length !== 2 || filledCount !== 2) add(`Operator '${operator}' needs exactly two values.`, VALUES_FIELD);
      } else if (filledCount === 0) {
        add(`Operator '${operator}' needs at least one value.`, VALUES_FIELD);
      }
    } else if (operator && !FilterStaticData.isValuelessOperator(operator) && multiValueNodes.getValueNodes(node).length > 0) {
      // PER-146: XML can carry <value> under a single value operator. The form only edits the attribute
      add(`Operator '${operator}' takes one value in the 'value' attribute, not <value> elements.`, AttributeNames.conditionValue);
    } else if (node.findAttribute(AttributeNames.conditionValueOf)) {
      // The `valueof` attribute is the Column mode of the form, also while it is empty. Another operator is told by ConditionNodeColumnComparisonValidatorService
      if (comparesColumns(operator) && !this.textOf(node, AttributeNames.conditionValueOf)) {
        add(`Operator '${operator}' needs a column to compare with.`, AttributeNames.conditionValueOf);
      }
    } else if (!FilterStaticData.isValuelessOperator(operator)
      && !this.textOf(node, AttributeNames.conditionValue)) {
      // Without an operator the select is the input that is missing, not the value
      add(`Operator '${operator}' needs a value.`, operator ? AttributeNames.conditionValue : AttributeNames.conditionOperator);
    }

    return errors.length ? { isValid: false, errors, targets } : VALID_RESULT;
  }

  private textOf(node: QueryNode, attributeName: string): string {
    return (node.findAttribute(attributeName)?.value$.value ?? '').trim();
  }
}

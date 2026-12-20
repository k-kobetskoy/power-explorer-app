import { Injectable, Injector, inject } from '@angular/core';
import { Observable, distinctUntilChanged, map, merge, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { ValueAttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { FilterStaticData } from 'src/app/components/query-builder/models/constants/ui/filter-static-data';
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
    const operator = this.textOf(node, AttributeNames.conditionOperator);

    if (!this.textOf(node, AttributeNames.conditionAttribute)) {
      errors.push(`Attribute 'attribute' is required.`);
    }

    if (FilterStaticData.isMultiValueOperator(operator)) {
      const valueNodes = multiValueNodes.getValueNodes(node);
      const filledCount = valueNodes
        .filter(valueNode => this.textOf(valueNode, ValueAttributeData.InnerText.EditorName)).length;

      if (FilterStaticData.isTwoValueOperator(operator)) {
        // An empty <value> still goes into the XML, and Dataverse counts it
        if (valueNodes.length !== 2 || filledCount !== 2) errors.push(`Operator '${operator}' needs exactly two values.`);
      } else if (filledCount === 0) {
        errors.push(`Operator '${operator}' needs at least one value.`);
      }
    } else if (!FilterStaticData.isValuelessOperator(operator)
      && !this.textOf(node, AttributeNames.conditionValue)
      && !this.textOf(node, AttributeNames.conditionValueOf)) {
      errors.push(`Operator '${operator}' needs a value.`);
    }

    return errors.length ? { isValid: false, errors } : VALID_RESULT;
  }

  private textOf(node: QueryNode, attributeName: string): string {
    return (node.findAttribute(attributeName)?.value$.value ?? '').trim();
  }
}

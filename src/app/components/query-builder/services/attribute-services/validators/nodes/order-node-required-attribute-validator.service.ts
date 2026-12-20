import { Injectable } from '@angular/core';
import { Observable, combineLatest, distinctUntilChanged, map, of, switchMap, takeUntil } from 'rxjs';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { invalidAt } from '../../../../models/validation-result';
import { INodeValidator } from '../../abstract/i-node-validator';

/**
 * Validates that an order has a column. In an aggregate query an alias is enough: it orders by a result column.
 * The value counts, not the attribute: a cleared field stays on the node with an empty value.
 */
@Injectable({ providedIn: 'root' })
export class OrderNodeRequiredAttributeValidatorService implements INodeValidator {

  validate(node: QueryNode): Observable<ValidationResult> {
    return combineLatest([
      this.valueOf$(node, AttributeNames.orderAttribute),
      this.valueOf$(node, AttributeNames.orderAlias),
      this.isAggregate$(node)
    ]).pipe(
      map(([attribute, alias, isAggregate]): ValidationResult => {
        if (attribute || (isAggregate && alias)) {
          return VALID_RESULT;
        }
        return invalidAt(isAggregate ? 'Order needs an attribute or an alias in an aggregate query.' : 'Order needs an attribute.', AttributeNames.orderAttribute);
      }),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$)
    );
  }

  private isAggregate$(node: QueryNode): Observable<boolean> {
    return this.valueOf$(node.getRootNode(), AttributeNames.rootAggregate).pipe(map(isFetchXmlTrue));
  }

  /** The trimmed value of an attribute of the node; empty while the node has no such attribute. */
  private valueOf$(node: QueryNode, attributeName: string): Observable<string> {
    return node.attributes$.pipe(
      map(attributes => attributes.find(attribute => attribute.editorName === attributeName)),
      distinctUntilChanged(),
      switchMap(attribute => attribute ? attribute.value$ : of('')),
      map(value => (value ?? '').trim()),
      distinctUntilChanged()
    );
  }
}

import { activeDescendants } from '../../../../models/active-nodes';
import { Injectable, Injector, inject } from '@angular/core';
import { Observable, combineLatest, distinctUntilChanged, map, merge, switchMap, takeUntil } from 'rxjs';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { QueryNodeData } from 'src/app/components/query-builder/models/constants/query-node-data';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { invalidAt } from '../../../../models/validation-result';
import { INodeValidator } from '../../abstract/i-node-validator';
import { NodeTreeService } from '../../../node-tree.service';
import { orderAliasChoices } from '../../../aggregate-aliases';
import { isAggregateQuery$, valueOf$ } from './node-values';

/**
 * Validates what an order sorts by. An ordinary query sorts by a column (`attribute`), an aggregate query by an
 * alias of a grouped or aggregated attribute (`alias`): Dataverse rejects the other one in both (checked on an
 * environment, PER-68). The value counts, not the attribute: a cleared field stays on the node with an empty value.
 * An alias is looked up case-insensitively, among the attributes of the entity the order belongs to; two orders
 * must not sort by the same alias.
 */
@Injectable({ providedIn: 'root' })
export class OrderNodeRequiredAttributeValidatorService implements INodeValidator {

  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);

    // The attributes that carry the aliases and the other orders are other nodes: only the tree reports their changes
    const tree$ = merge(node.attributes$, nodeTree.treeChanged$);

    return combineLatest([
      valueOf$(node, AttributeNames.orderAttribute),
      valueOf$(node, AttributeNames.orderAlias),
      isAggregateQuery$(node)
    ]).pipe(
      switchMap(([attribute, alias, isAggregate]) => tree$.pipe(map(() => isAggregate ? this.aggregateResult(node, attribute, alias) : this.ordinaryResult(attribute, alias)))),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$)
    );
  }

  private ordinaryResult(attribute: string, alias: string): ValidationResult {
    if (alias) {
      return invalidAt(`Sorting by the alias '${alias}' works only in an aggregate query. Choose a column.`, AttributeNames.orderAttribute);
    }
    return attribute ? VALID_RESULT : invalidAt('Order needs an attribute.', AttributeNames.orderAttribute, { afterLeave: true });
  }

  private aggregateResult(node: QueryNode, attribute: string, alias: string): ValidationResult {
    if (attribute) {
      return invalidAt(`An aggregate query sorts by an alias. Choose one to replace the column '${attribute}'.`, AttributeNames.orderAlias);
    }
    if (!alias) {
      return invalidAt('Choose an alias to sort by.', AttributeNames.orderAlias, { afterLeave: true });
    }

    const choices = orderAliasChoices(node);
    if (choices && !choices.some(choice => choice.alias.toLowerCase() === alias.toLowerCase())) {
      return invalidAt(`No attribute with Group by or a function has the alias '${alias}'.`, AttributeNames.orderAlias);
    }
    return this.sortsByAliasTwice(node, alias)
      ? invalidAt(`The alias '${alias}' is already used in another order of this entity.`, AttributeNames.orderAlias)
      : VALID_RESULT;
  }

  /** Dataverse rejects an order list that names a column twice, whatever the direction. */
  private sortsByAliasTwice(node: QueryNode, alias: string): boolean {
    const entityName = valueOf(node, AttributeNames.orderEntity);
    let count = 0;
    for (const other of activeDescendants(node.getRootNode())) {
      if (other.tagName === QueryNodeData.Order.TagName && other.parent === node.parent
        && valueOf(other, AttributeNames.orderEntity) === entityName
        && valueOf(other, AttributeNames.orderAlias).toLowerCase() === alias.toLowerCase()) {
        count++;
      }
    }
    return count > 1;
  }
}

function valueOf(node: QueryNode, attributeName: string): string {
  return (node.findAttribute(attributeName)?.value$.value ?? '').trim();
}

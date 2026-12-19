import { Injectable, Injector, inject } from '@angular/core';
import { Observable, distinctUntilChanged, map, merge, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { INodeValidator } from '../../abstract/i-node-validator';
import { NodeTreeService } from '../../../node-tree.service';
import { findAliasCollisions } from '../../../query-warnings';

/**
 * Validates that the alias of a link-entity and the result column name of an attribute are not used by another
 * node. Dataverse rejects such a query. Every node of the colliding group gets the error.
 */
@Injectable({ providedIn: 'root' })
export class AliasCollisionNodeValidatorService implements INodeValidator {

  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);

    // The other nodes of the group change without this node changing: only the tree reports it
    return merge(node.attributes$, nodeTree.treeChanged$).pipe(
      map(() => findAliasCollisions(node.getRootNode()).get(node) ?? null),
      distinctUntilChanged(),
      map(message => message ? { isValid: false, errors: [message] } : VALID_RESULT),
      takeUntil(node.destroyed$),
    );
  }
}

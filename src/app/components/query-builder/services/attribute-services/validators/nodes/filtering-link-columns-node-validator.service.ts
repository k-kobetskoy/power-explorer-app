import { Injectable, Injector, inject } from '@angular/core';
import { Observable, distinctUntilChanged, map, merge, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { INodeValidator } from '../../abstract/i-node-validator';
import { NodeTreeService } from '../../../node-tree.service';
import { columnInFilteringLinkError } from '../../../../models/filtering-link';

/**
 * Validates that an Attribute, All Attributes or Order node is not inside a link-entity that only filters the
 * parent rows. Dataverse rejects such a query (0x80041121). The error is not tied to an input of the node.
 */
@Injectable({ providedIn: 'root' })
export class FilteringLinkColumnsNodeValidatorService implements INodeValidator {

  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);

    // The type of the link above changes without this node changing: only the tree reports it
    return merge(node.attributes$, nodeTree.treeChanged$).pipe(
      map(() => columnInFilteringLinkError(node)),
      distinctUntilChanged(),
      map(message => message ? { isValid: false, errors: [message] } : VALID_RESULT),
      takeUntil(node.destroyed$),
    );
  }
}

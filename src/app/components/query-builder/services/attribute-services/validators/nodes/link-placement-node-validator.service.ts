import { Injectable, Injector, inject } from '@angular/core';
import { Observable, distinctUntilChanged, map, merge, takeUntil } from 'rxjs';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { INodeValidator } from '../../abstract/i-node-validator';
import { NodeTreeService } from '../../../node-tree.service';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { linkTypeError } from '../../../../models/filtering-link';
import { invalidAt } from '../../../../models/validation-result';

/**
 * Validates that the link type of a link-entity works where the link sits: only any, not any, all and not all
 * inside a filter, none of them under another link-entity. Dataverse rejects the other cases (0x8004111c).
 */
@Injectable({ providedIn: 'root' })
export class LinkPlacementNodeValidatorService implements INodeValidator {

  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);

    // The parent changes its type or is replaced without this node changing: only the tree reports it
    return merge(node.attributes$, nodeTree.treeChanged$).pipe(
      map(() => linkTypeError(node)),
      distinctUntilChanged(),
      map(message => message ? invalidAt(message, AttributeNames.linkType) : VALID_RESULT),
      takeUntil(node.destroyed$),
    );
  }
}

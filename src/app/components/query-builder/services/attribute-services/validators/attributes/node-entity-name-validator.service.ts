import { Injectable, Injector, inject } from '@angular/core';
import { Observable, distinctUntilChanged, map, merge, takeUntil, NEVER } from 'rxjs';
import { NodeTreeService } from '../../../node-tree.service';
import { NodeAttribute } from '../../../../models/node-attribute';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { findEntityNamedBy } from './column-owner';

/**
 * Checks that the `entityname` of a condition or an order names an entity of the query.
 * An empty value is valid: it means the parent entity.
 */
@Injectable({ providedIn: 'root' })
export class NodeEntityNameValidatorService implements IAttributeValidator {

  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);

    // The link-entity is another node: only the tree reports that it is added, removed or renamed
    return merge(attribute.value$, nodeTree.treeChanged$).pipe(
      map((): ValidationResult => {
        const entityName = attribute.value$.value;
        return !entityName || findEntityNamedBy(attribute.parentNode, entityName)
          ? VALID_RESULT
          : { isValid: false, errors: [`No link-entity with alias or name '${entityName}'.`] };
      }),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(attribute.destroyed$ ?? NEVER)
    );
  }
}

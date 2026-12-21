import { Injectable, Injector, inject } from '@angular/core';
import { Observable, catchError, combineLatest, concat, distinctUntilChanged, map, merge, of, startWith, switchMap, take, takeUntil } from 'rxjs';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { INodeValidator } from '../../abstract/i-node-validator';
import { NodeTreeService } from '../../../node-tree.service';
import { findAliasCollisions } from '../../../query-warnings';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { invalidAt } from '../../../../models/validation-result';

/**
 * Validates that the alias of a link-entity and the result column name of an attribute are not used by another
 * node. Dataverse rejects such a query. Every node of the colliding group gets the error. The primary key of the
 * main entity is part of the check for `matchfirstrowusingcrossapply` columns (see findAliasCollisions): it comes
 * from the entity metadata, and until that is loaded, or without an environment, the key is not checked.
 */
@Injectable({ providedIn: 'root' })
export class AliasCollisionNodeValidatorService implements INodeValidator {

  private readonly entityService = inject(EntityEntityService);
  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);

    // The other nodes of the group change without this node changing: only the tree reports it
    const change$ = merge(node.attributes$, nodeTree.treeChanged$);

    return combineLatest([change$, this.primaryKeys$()]).pipe(
      map(([, primaryKeyOf]) => findAliasCollisions(node.getRootNode(), primaryKeyOf).get(node) ?? null),
      distinctUntilChanged(),
      map(message => message ? invalidAt(message, this.fieldOf(node)) : VALID_RESULT),
      takeUntil(node.destroyed$),
    );
  }

  /** The primary key of a table by its name. Empty until the entity list is loaded, and when it cannot be loaded. */
  private primaryKeys$(): Observable<(entityName: string) => string | undefined> {
    const attempt = (): Observable<EntityModel[]> => this.entityService.getEntities().pipe(
      catchError(() => concat(of([] as EntityModel[]), this.entityService.changes$.pipe(take(1), switchMap(attempt))))
    );

    return attempt().pipe(
      map(entities => {
        const keys = new Map(entities.map(entity => [entity.logicalName.toLowerCase(), entity.primaryIdAttribute] as const));
        return (entityName: string) => keys.get(entityName.toLowerCase()) || undefined;
      }),
      startWith(() => undefined as string | undefined)
    );
  }

  /** The alias of a link-entity. An attribute is named by its alias when it has one, by its name otherwise. */
  private fieldOf(node: QueryNode): string {
    const hasAlias = !!node.findAttribute(AttributeNames.attributeAlias)?.value$.value?.trim();
    return node.tagName === QueryNodeData.Attribute.TagName && !hasAlias ? AttributeNames.attributeName : AttributeNames.attributeAlias;
  }
}

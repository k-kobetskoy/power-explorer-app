import { Injectable, Injector, inject } from '@angular/core';
import { Observable, combineLatest, distinctUntilChanged, map, merge, NEVER, of, switchMap, takeUntil } from 'rxjs';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';
import { NodeTreeService } from '../../../node-tree.service';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { NodeAttribute } from '../../../../models/node-attribute';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { QueryNode } from '../../../../models/query-node';
import { findLinkEntityByEntityName } from '../../../../control-panel/query-forms/helpers/entity-metadata';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { columnNameCheck$ } from './column-name-check';

/** The entity a column belongs to: the one `entityname` names, or the parent entity when there is no `entityname`. */
interface ColumnOwner {
  entity: QueryNode | null;
  /** The `entityname` that no link-entity answers to. */
  unknownName?: string;
}

type OwnerState =
  | { problem: string }
  | { isValid: boolean; entityLogicalName: string };

/**
 * Checks the column named by `attribute` of a condition or an order against the metadata of its entity.
 * An empty column is valid here: the node validators of condition and order ask for it.
 */
@Injectable({ providedIn: 'root' })
export class NodeColumnNameServerValidatorService implements IAttributeValidator {

  private readonly attributeService = inject(AttributeEntityService);
  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    const lookup = sharedLookup((entityName: string) => this.attributeService.getAttributes(entityName), attribute.destroyed$ ?? NEVER);
    const node = attribute.parentNode;

    return combineLatest([
      attribute.value$.pipe(distinctUntilChanged()),
      this.ownerState$(node)
    ]).pipe(
      switchMap(([column, owner]): Observable<ValidationResult> => {
        if (!column.trim()) {
          return of(VALID_RESULT);
        }
        if ('problem' in owner) {
          return of({ isValid: false, errors: [owner.problem] });
        }
        if (!owner.isValid) {
          return of({ isValid: false, errors: ['The entity of this column is not valid'] });
        }
        return columnNameCheck$(this.attributeService, lookup, column, owner.entityLogicalName);
      }),
      takeUntil(attribute.destroyed$ ?? NEVER)
    );
  }

  /** Follows the owner of the column. The owner is found again on every tree change, but acted on only when it is another one. */
  private ownerState$(node: QueryNode): Observable<OwnerState> {
    const nodeTree = this.injector.get(NodeTreeService);
    const entityNameValue$ = node.attributes$.pipe(
      map(attributes => attributes.find(attribute => attribute.editorName === AttributeNames.conditionEntity)),
      distinctUntilChanged(),
      switchMap(entityNameAttribute => entityNameAttribute ? entityNameAttribute.value$ : of(''))
    );

    // The link-entity is another node: only the tree reports that it is added, removed or renamed
    return merge(entityNameValue$, nodeTree.treeChanged$).pipe(
      map((): ColumnOwner => this.findOwner(node)),
      distinctUntilChanged((a, b) => a.entity === b.entity && a.unknownName === b.unknownName),
      switchMap(owner => this.stateOf$(owner))
    );
  }

  private findOwner(node: QueryNode): ColumnOwner {
    const entityName = node.findAttribute(AttributeNames.conditionEntity)?.value$.value;
    if (!entityName) {
      return { entity: node.getParentEntity() };
    }
    const entity = findLinkEntityByEntityName(node, entityName) ?? this.findEntityByName(node, entityName);
    return entity ? { entity } : { entity: null, unknownName: entityName };
  }

  /** Dataverse also runs an `entityname` that is the name of the main entity, or of a link-entity that has an alias. */
  private findEntityByName(node: QueryNode, entityName: string): QueryNode | null {
    for (let candidate = node.getRootNode(); candidate; candidate = candidate.next) {
      const isEntity = candidate.nodeName === QueryNodeData.Entity.NodeName || candidate.nodeName === QueryNodeData.Link.NodeName;
      if (isEntity && candidate.findAttribute(AttributeNames.entityName)?.value$.value === entityName) {
        return candidate;
      }
    }
    return null;
  }

  private stateOf$(owner: ColumnOwner): Observable<OwnerState> {
    if (owner.unknownName !== undefined) {
      return of({ problem: `No link-entity with alias or name '${owner.unknownName}'.` });
    }
    if (!owner.entity) {
      return of({ problem: 'Please setup a parent entity' });
    }

    return owner.entity.attributes$.pipe(
      switchMap(attributes => {
        const nameAttribute = attributes.find(attribute => attribute.editorName === AttributeNames.entityName);
        if (!nameAttribute) {
          return of({ problem: 'Please setup a parent entity' });
        }
        // The name is read when its validation result arrives, so the two always belong together
        return nameAttribute.validationResult$.pipe(
          map(result => ({ isValid: result.isValid, entityLogicalName: nameAttribute.value$.value }))
        );
      })
    );
  }
}

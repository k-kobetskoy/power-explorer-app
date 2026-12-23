import { Injectable } from '@angular/core';
import { QueryNode } from '../../models/query-node';
import { NodeAttribute } from '../../models/node-attribute';
import { INodeData, QueryNodeData } from '../../models/constants/query-node-data';
import { NODE_TYPES, findNodeTypeByLabel } from '../../models/node-types';
import { AttributeNames } from '../../models/constants/attribute-names';
import { switchMap, of, map, takeUntil, distinctUntilChanged, startWith, catchError } from 'rxjs';
import { EntityEntityService } from '../entity-services/entity-entity.service';
import { AttributeFactoryService } from './attribute-factory.service';

/** Creates nodes and their attributes from the node type registry (models/node-types.ts). */
@Injectable({ providedIn: 'root' })
export class NodeFactoryService {

  constructor(
    private attributeFactory: AttributeFactoryService,
    private entityService: EntityEntityService,
  ) { }

  createNode(nodeName: string, rootNode: QueryNode | null): QueryNode {
    const nodeData: INodeData = QueryNodeData.getNodeData(nodeName);
    const nodeType = findNodeTypeByLabel(nodeName);

    const node = new QueryNode(nodeData, this.attributeFactory, rootNode);

    if (nodeType && (nodeType.tag === NODE_TYPES.entity.tag || nodeType.tag === NODE_TYPES['link-entity'].tag)) {
      this.trackEntitySetName(node);
    }

    return node;
  }

  createAttribute(node: QueryNode, attributeName: string, value?: string): NodeAttribute {
    return this.attributeFactory.createAttribute(attributeName, node, value);
  }

  /**
   * Keeps node.entitySetName$ in step with the entity name: null while the name is missing or is not an
   * entity of the environment. Independent of validation.
   */
  private trackEntitySetName(node: QueryNode): void {
    node.attributes$.pipe(
      map(attributes => attributes.find(attr => attr.editorName === AttributeNames.entityName)),
      distinctUntilChanged(),
      switchMap(nameAttribute => nameAttribute ? nameAttribute.value$ : of<string | null>(null)),
      distinctUntilChanged(),
      switchMap(entityName => !entityName ? of<string | null>(null) : this.entityService.getEntities().pipe(
        map(entities => entities.find(entity => entity.logicalName === entityName)?.entitySetName ?? null),
        // Drops the previous name's value while the entity list is still loading
        startWith<string | null>(null),
        // A failed request is reported by the checks of the name; the next name change asks again
        catchError(() => of<string | null>(null))
      )),
      takeUntil(node.destroyed$)
    ).subscribe(entitySetName => node.entitySetName$.next(entitySetName));
  }

}

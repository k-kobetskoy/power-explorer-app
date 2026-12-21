import { Injectable } from '@angular/core';
import { LabelPart, QueryNode } from '../../models/query-node';
import { NodeAttribute } from '../../models/node-attribute';
import { INodeData, QueryNodeData } from '../../models/constants/query-node-data';
import { NODE_TYPES, findNodeTypeByLabel } from '../../models/node-types';
import { AttributeTreeViewDisplayStyle } from '../../models/constants/attribute-tree-view-display-style';
import { AttributeNames } from '../../models/constants/attribute-names';
import { ValidationService } from '../../services/validation.service';
import { Observable, switchMap, of, combineLatest, map, takeUntil, distinctUntilChanged, startWith, catchError } from 'rxjs';
import { EntityEntityService } from '../entity-services/entity-entity.service';
import { AttributeFactoryService } from './attribute-factory.service';
import { ValidatorCatalogService } from './validator-catalog.service';

/** Creates nodes and their attributes from the node type registry (models/node-types.ts). */
@Injectable({ providedIn: 'root' })
export class NodeFactoryService {

  constructor(
    private attributeFactory: AttributeFactoryService,
    private validatorCatalog: ValidatorCatalogService,
    private validationService: ValidationService,
    private entityService: EntityEntityService,
  ) { }

  createNode(nodeName: string, rootNode: QueryNode | null): QueryNode {
    const nodeData: INodeData = QueryNodeData.getNodeData(nodeName);
    const nodeType = findNodeTypeByLabel(nodeName);

    const node = new QueryNode(
      nodeData,
      this.attributeFactory,
      this.validatorCatalog.getNodeValidators(nodeType?.validators),
      rootNode
    );

    node.nodeDisplayValue$ = this.createNodeDisplayValueObservable(node);
    node.nodeLabelParts$ = this.createNodeLabelPartsObservable(node);

    node.validationResult$ = this.validationService.setupNodeValidation(node);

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
   * entity of the environment. Independent of validation, so it does not depend on who subscribes to it.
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
        // A failed request is reported by the name validation; the next name change asks again
        catchError(() => of<string | null>(null))
      )),
      takeUntil(node.destroyed$)
    ).subscribe(entitySetName => node.entitySetName$.next(entitySetName));
  }


  private createNodeDisplayValueObservable(node: QueryNode): Observable<string> {
    // A node whose only tree label is an attribute with a default (a filter's type) shows that default
    const defaultLabel = findNodeTypeByLabel(node.nodeName)?.attributes
      .find(attribute => attribute.defaultValue && attribute.treeViewStyle === AttributeTreeViewDisplayStyle.onlyValue)?.defaultValue
      ?? node.nodeName;

    return node.attributes$.pipe(
      map(attributes => {
        // When no attributes exist, return node name
        if (attributes.length === 0) {
          return defaultLabel;
        }

        const displayableAttributes = attributes.filter(attr =>
          attr.attributeDisplayValues.displayOnTreeView
        );

        // When no displayable attributes exist, return node name
        if (displayableAttributes.length === 0) {
          return defaultLabel;
        }

        // When we have displayable attributes, return their combined display values
        const displayValues$ = displayableAttributes.map(attr =>
          attr.attributeDisplayValues.treeViewDisplayValue$
        );

        // Return an observable that will emit the combined display values
        return combineLatest(displayValues$).pipe(
          map(values => this.joinDisplayValues(node, displayableAttributes, values)),
          distinctUntilChanged(),
          switchMap(combinedValue => 
            combinedValue ? of(combinedValue) : of(defaultLabel)
          )
        );
      }),
      distinctUntilChanged(),
      switchMap(valueOrObservable => 
        typeof valueOrObservable === 'string' 
          ? of(valueOrObservable) 
          : valueOrObservable
      ),
      map(value => value || defaultLabel),
      takeUntil(node.destroyed$)
    );
  }

  /** The labels of the attributes with a space between them; the entity and the column of a condition or an order are `c.lastname`. */
  private joinDisplayValues(node: QueryNode, attributes: NodeAttribute[], values: string[]): string {
    if (node.tagName === QueryNodeData.Attribute.TagName) {
      return attributeLabel(attributes);
    }

    const ownerIndex = this.hasColumnOwner(node) ? attributes.findIndex(attr => attr.editorName === AttributeNames.conditionEntity) : -1;
    if (ownerIndex < 0 || !values[ownerIndex]) {
      return values.join(' ');
    }

    // An order of an aggregate query names an alias, not a column
    const columnNames = node.tagName === QueryNodeData.Order.TagName ? [AttributeNames.conditionAttribute, AttributeNames.orderAlias] : [AttributeNames.conditionAttribute];
    const columnIndex = columnNames.map(name => attributes.findIndex(attr => attr.editorName === name)).find(index => index >= 0 && !!values[index])
      ?? attributes.findIndex(attr => attr.editorName === AttributeNames.conditionAttribute);
    const joined = [...values];
    joined[ownerIndex] = `${values[ownerIndex]}.${columnIndex >= 0 && values[columnIndex] ? values[columnIndex] : '?'}`;
    if (columnIndex >= 0) {
      joined.splice(columnIndex, 1);
    }
    return joined.join(' ');
  }

  private createNodeLabelPartsObservable(node: QueryNode): Observable<LabelPart[]> {
    return combineLatest([node.nodeDisplayValue$, this.createNodeOwnerObservable(node), node.attributes$]).pipe(
      map(([label, owner, attributes]) => this.labelParts(node, label, owner, attributes)),
      takeUntil(node.destroyed$)
    );
  }

  private labelParts(node: QueryNode, label: string, owner: string, attributes: NodeAttribute[]): LabelPart[] {
    if (node.tagName === QueryNodeData.Attribute.TagName) {
      const parts = attributeLabelParts(attributes);
      if (parts.map(part => part.text).join('') === label) {
        return parts;
      }
    }
    if (owner && label.startsWith(owner)) {
      return [{ text: owner, kind: 'owner' }, { text: label.slice(owner.length), kind: 'rest' }];
    }
    return [{ text: label }];
  }

  private createNodeOwnerObservable(node: QueryNode): Observable<string> {
    if (!this.hasColumnOwner(node)) {
      return of('');
    }

    return node.attributes$.pipe(
      map(attributes => attributes.find(attr => attr.editorName === AttributeNames.conditionEntity && attr.attributeDisplayValues.displayOnTreeView)),
      distinctUntilChanged(),
      switchMap(owner => owner ? owner.attributeDisplayValues.treeViewDisplayValue$ : of('')),
      distinctUntilChanged(),
      takeUntil(node.destroyed$)
    );
  }

  private hasColumnOwner(node: QueryNode): boolean {
    return node.tagName === QueryNodeData.Condition.TagName || node.tagName === QueryNodeData.Order.TagName;
  }
}

const DATE_GROUPING_NAMES: Record<string, string> = { 'fiscal-period': 'fiscal period', 'fiscal-year': 'fiscal year' };

/**
 * The label of an attribute node: the column, its role in an aggregate query and the alias, as in
 * `revenue · sum (revenue_sum)`, `createdon · by month (created_month)`, `accountid · countcolumn distinct (accounts)`.
 * Without a role it is `name (alias)`, as before.
 */
export function attributeLabel(attributes: NodeAttribute[]): string {
  return attributeLabelParts(attributes).map(part => part.text).join('');
}

/** The parts of the label of an attribute node: the column, its role (muted) and the alias. */
export function attributeLabelParts(attributes: NodeAttribute[]): LabelPart[] {
  const valueOf = (name: string): string => (attributes.find(attribute => attribute.editorName === name)?.value$.value ?? '').trim();
  const isTrue = (name: string): boolean => ['true', '1'].includes(valueOf(name));

  const dateGrouping = valueOf(AttributeNames.attributeDateGrouping);
  const dateGroupingText = DATE_GROUPING_NAMES[dateGrouping] ?? dateGrouping;
  const aggregate = valueOf(AttributeNames.attributeAggregate);
  const distinct = isTrue(AttributeNames.attributeDistinct);

  const role: string[] = [];
  if (dateGrouping) {
    role.push(`by ${dateGroupingText}`);
  } else if (isTrue(AttributeNames.attributeGroupBy)) {
    role.push('grouped');
  }
  if (aggregate) {
    role.push(distinct ? `${aggregate} distinct` : aggregate);
  } else if (distinct) {
    role.push('distinct');
  }
  if (dateGrouping && ['false', '0'].includes(valueOf(AttributeNames.attributeUserTimeZone))) {
    role.push('UTC');
  }

  const name = valueOf(AttributeNames.attributeName);
  const alias = valueOf(AttributeNames.attributeAlias);
  const parts: LabelPart[] = [];
  if (name) {
    parts.push({ text: name });
  }
  if (role.length) {
    parts.push({ text: name ? ` · ${role.join(' ')}` : role.join(' '), kind: 'muted' });
  }
  if (alias) {
    parts.push({ text: parts.length ? ` (${alias})` : `(${alias})` });
  }
  return parts;
}

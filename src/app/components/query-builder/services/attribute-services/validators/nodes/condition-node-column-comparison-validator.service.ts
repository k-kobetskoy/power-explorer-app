import { Injectable, Injector, inject } from '@angular/core';
import { Observable, catchError, combineLatest, concat, distinctUntilChanged, map, merge, of, switchMap, take, takeUntil } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { invalidAt } from '../../../../models/validation-result';
import { QueryNode } from '../../../../models/query-node';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { comparesColumns, parseColumnReference, sameColumnType } from '../../../../models/constants/column-comparison';
import { INodeValidator } from '../../abstract/i-node-validator';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { sharedLookup } from '../../../entity-services/abstract/shared-lookup';
import { NodeTreeService } from '../../../node-tree.service';
import { columnOwnerState$, ownerStateOf$ } from '../attributes/column-owner-state';
import { findLinkByAlias, hasUnreachableLink, linksWithoutAlias, mainEntityName, mainEntityNode, referenceSignature, tableOfLink } from '../attributes/column-reference';

const FIELD = AttributeNames.conditionValueOf;

/** What the check reads from the condition. `valueOf` is null when the condition has no `valueof` attribute. */
interface Comparison {
  operator: string;
  column: string;
  valueOf: string | null;
  /** The names of the main entity and the link-entities: a change of one asks for another check. */
  links: string[];
}

/**
 * Checks a condition that compares its column with another column (`valueof`): only the operators that Dataverse
 * lets do it, an alias that names a link-entity, a column that exists and one of the same type. The error is on the
 * `valueof` field. A missing column is told by ConditionNodeRequiredPartsValidatorService. Without metadata, and for
 * an entity or a column that is unknown, there is no error here (see NodeColumnNameServerValidatorService).
 */
@Injectable({ providedIn: 'root' })
export class ConditionNodeColumnComparisonValidatorService implements INodeValidator {

  private readonly attributeService = inject(AttributeEntityService);
  // Looked up on first use: NodeTreeService creates nodes, and so validators, while it is being constructed
  private readonly injector = inject(Injector);

  validate(node: QueryNode): Observable<ValidationResult> {
    const nodeTree = this.injector.get(NodeTreeService);
    const columnsOf = sharedLookup((entityName: string) => this.attributeService.getAttributes(entityName), node.destroyed$);

    // The link-entities are other nodes: only the tree reports that one is added, removed, renamed or given an alias
    const comparison$ = merge(node.attributes$, nodeTree.treeChanged$).pipe(
      map(() => this.read(node)),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b))
    );

    return combineLatest([comparison$, columnOwnerState$(node, nodeTree)]).pipe(
      switchMap(([comparison, owner]): Observable<ValidationResult> => {
        if (comparison.valueOf === null) {
          return of(VALID_RESULT);
        }
        const operatorProblem = this.operatorProblem(comparison);
        if (operatorProblem) {
          return of(invalidAt(operatorProblem, FIELD));
        }
        if (!comparison.valueOf || !comparison.column || !('entityLogicalName' in owner) || !owner.isValid) {
          return of(VALID_RESULT);
        }
        return this.check$(node, columnsOf, owner.entityLogicalName, comparison);
      }),
      distinctUntilChanged((a, b) => a.errors.join('\n') === b.errors.join('\n')),
      takeUntil(node.destroyed$)
    );
  }

  private read(node: QueryNode): Comparison {
    const textOf = (name: string) => (node.findAttribute(name)?.value$.value ?? '').trim();
    return {
      operator: textOf(AttributeNames.conditionOperator).toLowerCase(),
      column: textOf(AttributeNames.conditionAttribute),
      valueOf: node.findAttribute(FIELD) ? textOf(FIELD) : null,
      links: referenceSignature(node)
    };
  }

  private operatorProblem({ operator }: Comparison): string | null {
    if (!operator || comparesColumns(operator) || FilterStaticData.isValuelessOperator(operator)) {
      return null;
    }
    return 'Only Equal, Not Equal, Greater Than, Greater Equal, Less Than and Less Equal can compare with a column. '
      + 'Change the operator, or clear the column to type a value.';
  }

  private check$(
    node: QueryNode,
    columnsOf: (entityName: string) => Observable<AttributeModel[]>,
    ownEntity: string,
    { column, valueOf }: Comparison
  ): Observable<ValidationResult> {
    if (!this.attributeService.hasActiveEnvironment) {
      return of(VALID_RESULT);
    }

    const { alias, column: otherColumn } = parseColumnReference(valueOf);
    // The alias of a link-entity first, then the name of the main entity
    const target = alias ? findLinkByAlias(node, alias) ?? (alias === mainEntityName(node) ? mainEntityNode(node) : undefined) : undefined;
    if (alias && !target) {
      return of(invalidAt(this.unknownAliasMessage(node, alias), FIELD));
    }

    // Not loaded is not an error: it asks again after a change
    const attempt = (): Observable<ValidationResult> => {
      const otherEntity$: Observable<string | null> = target
        ? ownerStateOf$({ entity: target }).pipe(map(state => 'entityLogicalName' in state && state.isValid ? state.entityLogicalName : null))
        : of(ownEntity);

      return combineLatest([columnsOf(ownEntity), otherEntity$.pipe(switchMap(entity => entity ? combineLatest([of(entity), columnsOf(entity)]) : of(null)))]).pipe(
        map(([ownColumns, other]) => {
          const first = ownColumns?.find(candidate => candidate.logicalName === column);
          if (!first || !other) {
            return VALID_RESULT;
          }
          return this.verdict(first, other[1], other[0], alias, otherColumn, valueOf);
        }),
        catchError(() => concat(of(VALID_RESULT), this.attributeService.changes$.pipe(take(1), switchMap(attempt))))
      );
    };
    return attempt();
  }

  private verdict(
    first: AttributeModel, otherColumns: AttributeModel[], otherEntity: string, alias: string, otherColumn: string, valueOf: string | null
  ): ValidationResult {
    const second = otherColumns?.find(candidate => candidate.logicalName === otherColumn);
    if (!second) {
      return invalidAt(`'${otherColumn}' is not a column of ${otherEntity}${alias ? ` (${alias})` : ''}.`, FIELD);
    }
    if (!sameColumnType(first.attributeType, second.attributeType)) {
      return invalidAt(
        `'${valueOf}' is a ${second.attributeType} column, '${first.logicalName}' is a ${first.attributeType} column. Compare columns of the same type.`, FIELD);
    }
    return VALID_RESULT;
  }

  private unknownAliasMessage(node: QueryNode, alias: string): string {
    if (hasUnreachableLink(node, alias)) {
      return `'${alias}' cannot be reached from inside this link-entity. Use the alias of a link-entity around it, or the name of the main entity.`;
    }
    const unnamed = linksWithoutAlias(node).some(link => tableOfLink(link) === alias);
    return `No link-entity with alias '${alias}'.${unnamed ? ' Give the link-entity an alias to compare with its columns.' : ''}`;
  }
}

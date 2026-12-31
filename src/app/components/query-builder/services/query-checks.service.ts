import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable, combineLatest } from 'rxjs';
import { distinctUntilChanged, filter, map, shareReplay } from 'rxjs/operators';
import { companionWarnings } from '../core/companion-columns';
import { ModelNode, attributeValue } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { Checking, Problem } from '../core/validate';
import { NodeWarnings, QueryWarnings, findWarnings, warningMessages } from '../core/warnings';
import { treeJoinWarnings } from '../control-panel/query-forms/helpers/join-type-warnings';
import { AttributeNames } from '../models/constants/attribute-names';
import { NodeError, NodeErrors } from '../models/node-errors';
import { QueryStore } from '../store/query-store';
import { MetadataSnapshotService } from './metadata-snapshot.service';
import { TreeLabeller, TreeLabelsService } from './tree-labels.service';
import { TreeValidation, TreeValidationService } from './tree-validation.service';

export interface NodeChecks {
  /** Also the problems of a node in a turned-off branch. */
  readonly problems: readonly Problem[];
  /** The messages of `problems`. */
  readonly errors: readonly string[];
  /** The fields of the checks that wait for metadata. */
  readonly checkingFields: ReadonlySet<string | null>;
}

/** The entity name of a node and its verdict, both of one tree. */
export interface EntityNameState {
  /** '' while the node has no name. */
  readonly name: string;
  readonly isValid: boolean;
  /** Not valid because the check failed, not because the name is wrong. */
  readonly couldNotCheck: boolean;
}

/** The validation of one tree. */
export interface QueryChecks {
  readonly tree: ModelNode;
  readonly problems: readonly Problem[];
  /** No problem and no unfinished check outside the turned-off branches. */
  readonly canExecute: boolean;
  /** A list that failed is asked for again: its "Could not check" may go away. */
  readonly retrying: boolean;
  /** Every node of the tree, by id. A node that is not here is not checked yet. */
  readonly byNode: ReadonlyMap<string, NodeChecks>;
  /** Entities and link-entities, by id. A name that waits for its first verdict is not here. */
  readonly entityNames: ReadonlyMap<string, EntityNameState>;
  /** Link-entities that join columns of different types (see treeJoinWarnings). */
  readonly joinWarnings: QueryWarnings;
  /** Attributes that Dataverse returns no value for (see companionWarnings). */
  readonly companionWarnings: NodeWarnings;
}

/** The validation and the warnings of the query. */
@Injectable()
export class QueryChecksService implements OnDestroy {
  private readonly store = inject(QueryStore);
  private readonly metadata = inject(MetadataSnapshotService);
  private readonly treeLabels = inject(TreeLabelsService);

  /** Names that had a verdict: when they are checked again they are not valid, not unknown. */
  private readonly judgedNames = new Set<string>();
  private readonly latest$ = new BehaviorSubject<QueryChecks | null>(null);
  private readonly subscription = inject(TreeValidationService).validate$(this.store.tree$)
    .subscribe(validation => this.latest$.next(this.checksOf(validation)));

  /** The latest result, then each new one. A handler that decides something about the query of this moment calls `current()`. */
  readonly checks$: Observable<QueryChecks> = this.latest$.pipe(filter((checks): checks is QueryChecks => !!checks));

  /** The errors that keep the query from running, per node, in tree order. Consequence errors are left out. */
  readonly executeErrors$: Observable<NodeErrors[]> = combineLatest([this.checks$, this.treeLabels.labeller$]).pipe(
    map(([checks, labellerOf]) => this.executeErrorsOf(checks, labellerOf)));

  /** The warnings with the field each is about: a form shows a warning under its field. */
  readonly fieldWarnings$: Observable<NodeWarnings> = this.checks$.pipe(
    map(({ tree, companionWarnings }) => mergeWarnings(findWarnings(tree), companionWarnings)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /** Warnings never keep the query from running. Column types come from the metadata, so their warnings come later. */
  readonly warnings$: Observable<QueryWarnings> = this.checks$.pipe(
    map(({ tree, joinWarnings, companionWarnings }) => mergeWarnings(
      mergeWarnings(warningMessages(findWarnings(tree)), joinWarnings), warningMessages(companionWarnings))),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /** The result for the query as it is now, or null when there is none. */
  current(): QueryChecks | null {
    const { tree } = this.store.state;
    const latest = this.latest$.value;
    return latest?.tree === tree ? latest : null;
  }

  /** Silent until the node is checked. */
  nodeErrors$(nodeId: string): Observable<NodeError[]> {
    return this.checks$.pipe(
      map(checks => checks.byNode.get(nodeId)),
      filter((node): node is NodeChecks => !!node),
      map(node => node.problems.map(nodeErrorOf))
    );
  }

  /** Silent until the name gets its first verdict. While it is checked again it is not valid. */
  entityName$(nodeId: string): Observable<EntityNameState> {
    return this.checks$.pipe(
      map(checks => checks.entityNames.get(nodeId)),
      filter((state): state is EntityNameState => !!state),
      distinctUntilChanged((a, b) => a.name === b.name && a.isValid === b.isValid && a.couldNotCheck === b.couldNotCheck)
    );
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }

  private checksOf({ tree, problems, checking, retrying }: TreeValidation): QueryChecks {
    const byNode = byNodeOf(tree, problems, checking);
    return {
      tree,
      problems,
      canExecute: problems.every(problem => problem.off) && checking.every(check => check.off),
      retrying,
      byNode,
      entityNames: this.entityNamesOf(tree, byNode),
      // The snapshot the result was computed with: the validation emits before anything can change it
      joinWarnings: treeJoinWarnings({ tree, byNode }, this.metadata.current),
      companionWarnings: companionWarnings(tree, this.metadata.current)
    };
  }

  private entityNamesOf(tree: ModelNode, byNode: ReadonlyMap<string, NodeChecks>): Map<string, EntityNameState> {
    const names = new Map<string, EntityNameState>();

    for (const node of indexOf(tree).nodes) {
      if (node.tag !== 'entity' && node.tag !== 'link-entity') continue;

      const name = attributeValue(node, AttributeNames.entityName);
      if (name === undefined) {
        names.set(node.id, { name: '', isValid: false, couldNotCheck: false });
        continue;
      }

      const { problems, checkingFields } = byNode.get(node.id)!;
      const waiting = checkingFields.has(AttributeNames.entityName);
      if (waiting && !this.judgedNames.has(node.id)) continue;

      this.judgedNames.add(node.id);
      const ofName = problems.filter(problem => problem.field === AttributeNames.entityName);
      names.set(node.id, {
        name,
        isValid: !waiting && ofName.length === 0,
        couldNotCheck: ofName.some(problem => problem.kind === 'couldNotCheck')
      });
    }

    return names;
  }

  private executeErrorsOf({ tree, problems }: QueryChecks, labellerOf: TreeLabeller): NodeErrors[] {
    const byNodeId = new Map<string | null, NodeError[]>();
    for (const problem of problems.filter(isListedByExecute)) {
      const errors = byNodeId.get(problem.nodeId);
      if (errors) errors.push(nodeErrorOf(problem));
      else byNodeId.set(problem.nodeId, [nodeErrorOf(problem)]);
    }

    if (!byNodeId.size) return [];

    const { byId } = indexOf(tree);
    const labelOf = labellerOf(tree);
    return [...byNodeId].map(([id, errors]) => {
      const node = id === null ? null : byId.get(id)!;
      return { node, label: node ? labelOf(node).text : '', errors };
    });
  }
}

/** Execute leaves out a turned-off node and an error that only follows from another one. */
export function isListedByExecute({ off, consequence }: Problem): boolean {
  return !off && !consequence;
}

/** A problem as the forms and the Execute hint read it. */
export function nodeErrorOf({ message, field, afterLeave, remedy }: Problem): NodeError {
  return { message, field: field ?? '', afterLeave: !!afterLeave, ...(remedy && { remedy }) };
}

function byNodeOf(tree: ModelNode, problems: readonly Problem[], checking: readonly Checking[]): Map<string, NodeChecks> {
  const nodes = new Map(indexOf(tree).nodes.map(node =>
    [node.id, { problems: [] as Problem[], errors: [] as string[], checkingFields: new Set<string | null>() }]));

  for (const problem of problems) {
    if (problem.nodeId === null) continue;
    const node = nodes.get(problem.nodeId)!;
    node.problems.push(problem);
    node.errors.push(problem.message);
  }
  checking.forEach(check => nodes.get(check.nodeId)!.checkingFields.add(check.field));

  return nodes;
}

function mergeWarnings<T>(first: ReadonlyMap<string, readonly T[]>, second: ReadonlyMap<string, readonly T[]>): ReadonlyMap<string, readonly T[]> {
  if (!second.size) return first;
  const merged = new Map(first);
  second.forEach((messages, id) => merged.set(id, [...(merged.get(id) ?? []), ...messages]));
  return merged;
}

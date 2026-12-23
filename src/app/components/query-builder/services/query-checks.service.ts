import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, filter, map, shareReplay } from 'rxjs/operators';
import { ModelNode, attributeValue } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { labelOf } from '../core/node-label';
import { Checking, Problem } from '../core/validate';
import { NodeWarnings, QueryWarnings, findWarnings, warningMessages } from '../core/warnings';
import { treeJoinWarnings } from '../control-panel/query-forms/helpers/join-type-warnings';
import { AttributeNames } from '../models/constants/attribute-names';
import { NodeError, NodeErrors } from '../models/node-errors';
import { QueryStore } from '../store/query-store';
import { MetadataSnapshotService } from './metadata-snapshot.service';
import { NodeTreeService } from './node-tree.service';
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
}

/**
 * The validation and the warnings of the query. It sits above the store, which depends on NodeTreeService, so
 * NodeTreeService cannot hold them.
 */
@Injectable({ providedIn: 'root' })
export class QueryChecksService implements OnDestroy {
  private readonly store = inject(QueryStore);
  private readonly nodeTree = inject(NodeTreeService);
  private readonly metadata = inject(MetadataSnapshotService);

  /** Names that had a verdict: when they are checked again they are not valid, not unknown. */
  private readonly judgedNames = new Set<string>();
  private readonly latest$ = new BehaviorSubject<QueryChecks | null>(null);
  private readonly subscription = inject(TreeValidationService).validate$(this.store.tree$)
    .subscribe(validation => this.latest$.next(this.checksOf(validation)));

  /**
   * The latest result, then each new one. It comes a microtask after a write of a form: a handler that decides
   * something about the query of this moment calls `current()`.
   */
  readonly checks$: Observable<QueryChecks> = this.latest$.pipe(filter((checks): checks is QueryChecks => !!checks));

  /** The errors that keep the query from running, per node, in tree order. Consequence errors are left out. */
  readonly executeErrors$: Observable<NodeErrors[]> = this.checks$.pipe(map(checks => this.executeErrorsOf(checks)));

  /** The structural warnings with the field each is about: a form shows a warning under its field. */
  readonly fieldWarnings$: Observable<NodeWarnings> = this.store.tree$.pipe(
    map(tree => findWarnings(tree)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /** Warnings never keep the query from running. Column types come from the metadata, so their warnings come later. */
  readonly warnings$: Observable<QueryWarnings> = this.checks$.pipe(
    map(({ tree, joinWarnings }) => mergeWarnings(warningMessages(findWarnings(tree)), joinWarnings)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /**
   * The result for the query as it is now, or null when there is none. Reads a waiting change of the tree first,
   * which emits on the streams: call it from event handlers, never from a template.
   */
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
      joinWarnings: treeJoinWarnings({ tree, byNode }, this.metadata.current)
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

  private executeErrorsOf({ tree, problems }: QueryChecks): NodeErrors[] {
    const byNodeId = new Map<string | null, NodeError[]>();
    for (const problem of problems.filter(isListedByExecute)) {
      const errors = byNodeId.get(problem.nodeId);
      if (errors) errors.push(nodeErrorOf(problem));
      else byNodeId.set(problem.nodeId, [nodeErrorOf(problem)]);
    }

    if (!byNodeId.size) return [];

    const nodes = new Map([...this.nodeTree.getNodeTree().value].map(node => [node.id, node] as const));
    const { byId } = indexOf(tree);
    return [...byNodeId].flatMap(([id, errors]) => {
      const node = id === null ? null : nodes.get(id);
      const label = id === null ? '' : labelOf(byId.get(id)!).text;
      // A node removed just now: the result of the new tree is on its way
      return node === undefined ? [] : [{ node, label, errors }];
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

function mergeWarnings(first: QueryWarnings, second: QueryWarnings): QueryWarnings {
  if (!second.size) return first;
  const merged = new Map(first);
  second.forEach((messages, id) => merged.set(id, [...(merged.get(id) ?? []), ...messages]));
  return merged;
}

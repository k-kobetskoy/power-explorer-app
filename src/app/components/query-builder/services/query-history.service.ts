import { Injectable, InjectionToken, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { NodeTreeService } from './node-tree.service';
import { QueryRenderService } from './query-render.service';
import { QueryTreeBuilderService } from './query-tree-builder.service';
import { snapshotOf } from './query-snapshot-reader';
import { DefaultTopService } from 'src/app/services/default-top.service';
import { AttributeNames } from '../models/constants/attribute-names';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { NodeSnapshot, QuerySnapshot, expansionOf, newNodeId, nodeToSelect, sameQuery, singleAttributeChange, withExpansionOf } from '../models/query-snapshot';

/** Most steps that can be undone. */
export const HISTORY_LIMIT = 100;

/** After a restore the forms of the new nodes may write by themselves (a default, a normalised value): that is not the user's step. */
export const HISTORY_SETTLE_MS = new InjectionToken<number>('HISTORY_SETTLE_MS', { providedIn: 'root', factory: () => 300 });

/**
 * The history of the query: the present snapshot, and what Undo and Redo go back and forward to.
 *
 * Nothing registers with it. Every change of the tree reaches `treeChanged$`, so the history takes a new snapshot
 * after each one; Parse and Reset do not emit it, so they call `captureNow`. The changes of one action (a filter
 * with its first condition, the three fields of a relationship) arrive in one task and make one step.
 * Typing in a field makes one step for the word, not one per letter.
 */
@Injectable({ providedIn: 'root' })
export class QueryHistoryService implements OnDestroy {
  private present: QuerySnapshot;
  private undoSteps: QuerySnapshot[] = [];
  private redoSteps: QuerySnapshot[] = [];
  private readonly availability$ = new BehaviorSubject({ canUndo: false, canRedo: false });
  private readonly subscriptions = new Subscription();

  private scheduled = false;
  private depth = 0;
  private pendingInTransaction = false;
  private settleUntil = 0;
  private inputSinceRestore = false;
  /** The attribute that was typed into, while its field keeps the focus: more changes of it join the same step. */
  private mergeKey: string | null = null;

  readonly canUndo$: Observable<boolean> = this.availability$.pipe(map(state => state.canUndo), distinctUntilChanged());
  readonly canRedo$: Observable<boolean> = this.availability$.pipe(map(state => state.canRedo), distinctUntilChanged());

  private readonly nodeTree = inject(NodeTreeService);
  private readonly builder = inject(QueryTreeBuilderService);
  private readonly render = inject(QueryRenderService);
  private readonly defaultTop = inject(DefaultTopService);
  private readonly settleMs = inject(HISTORY_SETTLE_MS);

  constructor() {
    this.present = this.take();

    this.subscriptions.add(this.nodeTree.treeChanged$.subscribe(() => this.changed()));

    const forget = () => { this.mergeKey = null; };
    const input = () => { this.inputSinceRestore = true; };
    document.addEventListener('focusout', forget, true);
    document.addEventListener('keydown', input, true);
    document.addEventListener('pointerdown', input, true);
    this.subscriptions.add(new Subscription(() => {
      document.removeEventListener('focusout', forget, true);
      document.removeEventListener('keydown', input, true);
      document.removeEventListener('pointerdown', input, true);
    }));
  }

  get canUndo(): boolean {
    return this.undoSteps.length > 0;
  }

  get canRedo(): boolean {
    return this.redoSteps.length > 0;
  }

  /** What the nodes the history knows are made of, for code that wants to put a node of the present snapshot into the tree. */
  get snapshot(): QuerySnapshot {
    return this.present;
  }

  /** Changes made inside `action`, also by nested calls, are one step. */
  transaction<T>(action: () => T): T {
    this.depth++;
    try {
      return action();
    } finally {
      this.depth--;
      if (this.depth === 0 && this.pendingInTransaction) {
        this.pendingInTransaction = false;
        this.captureNow();
      }
    }
  }

  /** Takes the snapshot now: for a change that does not emit `treeChanged$` (Parse), or when the history has to be exact (Undo). */
  captureNow(): void {
    this.scheduled = false;
    this.capture();
  }

  /** Goes one step back. False when there is nothing to undo. */
  undo(): boolean {
    this.captureNow();
    const target = this.undoSteps.pop();

    if (!target) {
      return false;
    }

    this.redoSteps.push(this.present);
    this.restore(target);
    return true;
  }

  redo(): boolean {
    this.captureNow();
    const target = this.redoSteps.pop();

    if (!target) {
      return false;
    }

    this.undoSteps.push(this.present);
    this.restore(target);
    return true;
  }

  /** The query as it starts: a fetch with the default top and an empty entity. One step, so it can be undone. False when it already is so. */
  reset(): boolean {
    this.captureNow();
    const initial = this.initialSnapshot();

    if (sameQuery(initial.root, this.present.root)) {
      return false;
    }

    this.push(this.present);
    this.redoSteps = [];
    this.restore(initial, initial.root.children[0]?.id);
    this.nodeTree.markNew(this.nodeTree.selectedNode);
    return true;
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  private changed(): void {
    if (this.depth > 0) {
      this.pendingInTransaction = true;
      return;
    }

    if (!this.scheduled) {
      this.scheduled = true;
      queueMicrotask(() => {
        if (this.scheduled) {
          this.scheduled = false;
          this.capture();
        }
      });
    }
  }

  private capture(): void {
    const root = this.nodeTree.getNodeTree().value?.root;

    if (!root) {
      return;
    }

    const next = this.take();

    if (sameQuery(next.root, this.present.root)) {
      this.present = next;
      return;
    }

    // What a form wrote when it opened after a restore belongs to the restored state
    if (performance.now() < this.settleUntil && !this.inputSinceRestore) {
      this.present = next;
      return;
    }

    const key = singleAttributeChange(this.present, next);
    const typing = key !== null && key === this.mergeKey && isTypingInField();

    if (!typing) {
      this.push(this.present);
    }

    this.redoSteps = [];
    this.mergeKey = key !== null && isTypingInField() ? key : null;
    this.present = next;
    this.publish();
  }

  private take(): QuerySnapshot {
    return snapshotOf(this.nodeTree.getNodeTree().value.root, this.nodeTree.selectedNode);
  }

  private push(snapshot: QuerySnapshot): void {
    this.undoSteps.push(snapshot);

    if (this.undoSteps.length > HISTORY_LIMIT) {
      this.undoSteps.shift();
    }
  }

  /** Puts the query of the snapshot in place of the tree: the expansion of the nodes that are there stays as the user left it. */
  private restore(target: QuerySnapshot, selectId?: string): void {
    const live = this.take();
    const wanted = selectId ?? nodeToSelect(live, target);
    const shown: NodeSnapshot = withExpansionOf(target.root, expansionOf(live));
    const tree = this.builder.build(shown);
    const selected = findNode(tree.root, wanted) ?? tree.root;

    this.nodeTree.replaceNodeTree(tree, selected);
    this.render.renderXmlRequest();

    this.present = { root: shown, selectedId: selected.id };
    this.mergeKey = null;
    this.inputSinceRestore = false;
    this.settleUntil = performance.now() + this.settleMs;
    this.publish();
  }

  private initialSnapshot(): QuerySnapshot {
    const top = this.defaultTop.top;

    const entity: NodeSnapshot = { id: newNodeId(), nodeName: QueryNodeData.Entity.NodeName, attributes: [], isExpanded: true, children: [] };
    const root: NodeSnapshot = {
      id: newNodeId(),
      nodeName: QueryNodeData.Fetch.NodeName,
      attributes: top !== null ? [{ name: AttributeNames.rootTop, value: String(top) }] : [],
      isExpanded: true,
      children: [entity]
    };

    return { root, selectedId: entity.id };
  }

  private publish(): void {
    this.availability$.next({ canUndo: this.undoSteps.length > 0, canRedo: this.redoSteps.length > 0 });
  }
}

function isTypingInField(): boolean {
  return document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
}

function findNode(root: QueryNode, id: string | null): QueryNode | null {
  for (let node: QueryNode | null | undefined = root; node; node = node.next) {
    if (node.id === id) {
      return node;
    }
  }

  return null;
}

import { Injectable, inject } from '@angular/core';
import { Observable, merge } from 'rxjs';
import { BuilderState } from '../core/command';
import { reconcile } from '../core/reconcile';
import { QueryNodeTree } from '../models/query-node-tree';
import { NodeTreeService } from '../services/node-tree.service';
import { readOldTree } from './old-tree-reader';

/** Old tree to new state, while the old tree is the source of the query (until NDM 4.1). */
@Injectable({ providedIn: 'root' })
export class OldTreeBridge {
  private readonly nodeTree = inject(NodeTreeService);

  private lastTree: QueryNodeTree | null = null;

  /** The old tree may differ from what was read. A closed or opened node is not reported. */
  readonly changes$: Observable<unknown> = merge(this.nodeTree.treeChanged$, this.nodeTree.getNodeTree(), this.nodeTree.selectedNode$);

  /**
   * The state of the old tree, sharing what did not change with `previous`; `previous` itself when nothing did.
   * Null while the tree is being replaced and the selection is still in the old one.
   */
  read(previous: BuilderState | null): BuilderState | null {
    const oldTree = this.nodeTree.getNodeTree().value;
    const { tree, ids, collapsedIds } = readOldTree(oldTree.root);
    const selectedId = this.nodeTree.selectedNode.id;
    if (!ids.has(selectedId)) return null;

    // Parse, Undo, Redo and reset put a new tree object in place
    const replaced = !!this.lastTree && this.lastTree !== oldTree;
    this.lastTree = oldTree;

    if (!previous) return { tree, selectedId, collapsedIds, epoch: 0 };

    const next: BuilderState = {
      tree: reconcile(previous.tree, tree),
      selectedId,
      collapsedIds: sameSet(previous.collapsedIds, collapsedIds) ? previous.collapsedIds : collapsedIds,
      epoch: previous.epoch + (replaced ? 1 : 0)
    };

    return next.tree === previous.tree && next.selectedId === previous.selectedId
      && next.collapsedIds === previous.collapsedIds && next.epoch === previous.epoch ? previous : next;
  }
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every(item => b.has(item));
}

import { Injectable, OnDestroy, inject } from '@angular/core';
import { EMPTY, Observable, asapScheduler, combineLatest, of } from 'rxjs';
import { auditTime, map, shareReplay, switchMap } from 'rxjs/operators';
import { TreeNameModeService } from 'src/app/services/tree-name-mode.service';
import { ModelNode } from '../core/model-node';
import { NodeLabel, labelOf } from '../core/node-label';
import { labellerOf, treeNamesOf } from '../core/tree-names';
import { QueryStore } from '../store/query-store';
import { MetadataSnapshotService } from './metadata-snapshot.service';

export type TreeLabeller = (tree: ModelNode) => (node: ModelNode) => NodeLabel;

/**
 * The labels of the nodes as the setting "Names in the tree" has them. With the names of the environment it asks for
 * the lists that the validation did not load, such as those of a turned-off branch. With logical names it asks for nothing.
 */
@Injectable()
export class TreeLabelsService implements OnDestroy {
  private readonly settings = inject(TreeNameModeService);
  private readonly metadata = inject(MetadataSnapshotService);
  private readonly store = inject(QueryStore);

  /** A new value after a change of the setting and, with the names of the environment, of the metadata. */
  readonly labeller$: Observable<TreeLabeller> = this.settings.mode$.pipe(
    switchMap(mode => mode === 'logical'
      ? of<TreeLabeller>(() => labelOf)
      : this.metadata.metadata$.pipe(map((metadata): TreeLabeller => tree => labellerOf(tree, metadata, mode)))),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  // Asked for after the change that needs the lists has gone through: an answer can come at once
  private readonly requests = this.settings.mode$.pipe(
    switchMap(mode => mode === 'logical' ? EMPTY : combineLatest([this.store.tree$, this.metadata.metadata$])),
    auditTime(0, asapScheduler)
  ).subscribe(([tree, metadata]) => this.metadata.load(treeNamesOf(tree, metadata).needs()));

  ngOnDestroy(): void {
    this.requests.unsubscribe();
  }
}

import { TestBed } from '@angular/core/testing';
import { entitySetNameOf } from '../core/entity-set-name';
import { ModelNode } from '../core/model-node';
import { render } from '../core/render';
import { QueryNode } from '../models/query-node';
import { readOldTree } from '../store/old-tree-reader';
import { QueryStore } from '../store/query-store';
import { MetadataSnapshotService } from './metadata-snapshot.service';
import { TestNode } from './query-testing';

/** The query of the store, or what hangs under `root`: a node of the store, or of the old tree in a spec of the old model. */
export function modelOf(root?: TestNode | QueryNode): ModelNode {
  if (!root) return TestBed.inject(QueryStore).state.tree;
  return root instanceof TestNode ? root.model : readOldTree(root).tree;
}

export function queryText(root?: TestNode | QueryNode): string {
  return render(modelOf(root)).text;
}

/** What Execute would address the query to. */
export function entitySetName(): string | null {
  return entitySetNameOf(modelOf(), TestBed.inject(MetadataSnapshotService).current);
}

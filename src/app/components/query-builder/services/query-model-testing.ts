import { TestBed } from '@angular/core/testing';
import { entitySetNameOf } from '../core/entity-set-name';
import { ModelNode } from '../core/model-node';
import { render } from '../core/render';
import { QueryStore } from '../store/query-store';
import { MetadataSnapshotService } from './metadata-snapshot.service';
import type { TestNode } from './query-testing';

/** The query of the store, or what hangs under `root`. */
export function modelOf(root?: TestNode): ModelNode {
  return root ? root.model : TestBed.inject(QueryStore).state.tree;
}

export function queryText(root?: TestNode): string {
  return render(modelOf(root)).text;
}

/** What Execute would address the query to. */
export function entitySetName(): string | null {
  return entitySetNameOf(modelOf(), TestBed.inject(MetadataSnapshotService).current);
}

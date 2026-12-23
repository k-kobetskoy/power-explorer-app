import { TestBed } from '@angular/core/testing';
import { entitySetNameOf } from '../core/entity-set-name';
import { ModelNode } from '../core/model-node';
import { render } from '../core/render';
import { QueryNode } from '../models/query-node';
import { readOldTree } from '../store/old-tree-reader';
import { MetadataSnapshotService } from './metadata-snapshot.service';
import { NodeTreeService } from './node-tree.service';

/** The old tree as it is now in the new model, without waiting for the store to read it. */
export function modelOf(root: QueryNode = TestBed.inject(NodeTreeService).getNodeTree().value.root): ModelNode {
  return readOldTree(root).tree;
}

export function queryText(root?: QueryNode): string {
  return render(modelOf(root)).text;
}

/** What Execute would address the query of the old tree to. */
export function entitySetName(): string | null {
  return entitySetNameOf(modelOf(), TestBed.inject(MetadataSnapshotService).current);
}

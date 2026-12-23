import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Metadata, MetadataNeed, metadataKeyId } from '../core/metadata';
import { ModelNode } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { Validation, validate } from '../core/validate';
import { MetadataSnapshotService } from './metadata-snapshot.service';

export interface TreeValidation extends Validation {
  /** The tree the result was computed for. */
  readonly tree: ModelNode;
  /** A list that failed is asked for again: its "Could not check" may go away. */
  readonly retrying: boolean;
}

/** For each list the rules lack, the nodes that asked for it, as they were then. */
type Asked = ReadonlyMap<string, ReadonlyMap<string, ModelNode>>;

/** Whether the two hold the same for the rules of the node. The values of a condition are nodes of their own. */
function sameInputs(before: ModelNode | undefined, now: ModelNode): boolean {
  return !!before && before.attributes === now.attributes && (now.tag !== 'condition' || before.children === now.children);
}

/** The validation of a stream of trees, with the metadata it needs loaded on the way. */
@Injectable({ providedIn: 'root' })
export class TreeValidationService {
  private readonly metadata = inject(MetadataSnapshotService);

  /**
   * The result for each tree, and again after each change of the metadata. With the lists at hand it comes at
   * once. A list that failed is asked for again when a node that needs it is new or was edited.
   */
  validate$(tree$: Observable<ModelNode>): Observable<TreeValidation> {
    return new Observable(subscriber => {
      let tree: ModelNode | undefined;
      let asked: Asked = new Map();
      let evaluating = false;

      const evaluate = () => {
        // A list that is there at once changes the snapshot in the middle: the loop below reads it again
        if (!tree || evaluating) {
          return;
        }
        evaluating = true;
        let snapshot: Metadata;
        let result: TreeValidation;
        try {
          do {
            snapshot = this.metadata.current;
            const validation = validate(tree, snapshot);
            asked = this.ask(tree, validation.needs, asked);
            result = { ...validation, tree, retrying: this.metadata.retrying };
          } while (snapshot !== this.metadata.current);
        } finally {
          evaluating = false;
        }
        subscriber.next(result);
      };

      const subscription = this.metadata.metadata$.subscribe(evaluate);
      subscription.add(tree$.subscribe({
        next: next => {
          tree = next;
          evaluate();
        },
        error: error => subscriber.error(error),
        complete: () => subscriber.complete()
      }));
      return subscription;
    });
  }

  private ask(tree: ModelNode, needs: readonly MetadataNeed[], before: Asked): Asked {
    const { byId } = indexOf(tree);
    const asked = new Map<string, Map<string, ModelNode>>();
    const again = needs.filter(need => {
      const id = metadataKeyId(need);
      const nodes = new Map(need.nodeIds.map(nodeId => [nodeId, byId.get(nodeId)!]));
      asked.set(id, nodes);
      return [...nodes].some(([nodeId, node]) => !sameInputs(before.get(id)?.get(nodeId), node));
    });
    this.metadata.retry(again);
    this.metadata.load(needs);
    return asked;
  }
}

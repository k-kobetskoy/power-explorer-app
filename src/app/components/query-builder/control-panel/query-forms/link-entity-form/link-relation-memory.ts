import { Injectable } from '@angular/core';
import { QueryNode } from '../../../models/query-node';
import { RelationOption } from './link-join';

/**
 * The relationship a link-entity node was last on, so the form can tell that From and To were edited away
 * from it and offer to restore them. Form state only: it is not part of the FetchXML. Keyed by the node,
 * so it follows the node when another one is selected, and a query read again from XML (new nodes) starts empty.
 */
@Injectable({ providedIn: 'root' })
export class LinkRelationMemory {
  private readonly relations = new WeakMap<QueryNode, RelationOption>();

  get(node: QueryNode): RelationOption | null {
    return this.relations.get(node) ?? null;
  }

  remember(node: QueryNode, option: RelationOption) {
    this.relations.set(node, option);
  }

  forget(node: QueryNode) {
    this.relations.delete(node);
  }
}

import { Injectable } from '@angular/core';
import { RelationOption } from './link-join';

/**
 * The relationship a link-entity node was last on, so the form can tell that From and To were edited away
 * from it and offer to restore them. Form state only: it is not part of the FetchXML. Keyed by the id of the node,
 * so it follows the node when another one is selected and when Undo builds the node again, and a query read
 * again from XML (new ids) starts empty.
 */
@Injectable({ providedIn: 'root' })
export class LinkRelationMemory {
  private readonly relations = new Map<string, RelationOption>();

  get(nodeId: string): RelationOption | null {
    return this.relations.get(nodeId) ?? null;
  }

  remember(nodeId: string, option: RelationOption) {
    this.relations.set(nodeId, option);
  }

  forget(nodeId: string) {
    this.relations.delete(nodeId);
  }
}

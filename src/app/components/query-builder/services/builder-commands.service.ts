import { Injectable, Injector, inject } from '@angular/core';
import { NodeTreeService } from './node-tree.service';
import { QueryNode } from '../models/query-node';
import { QueryHistoryService } from './query-history.service';
import { UnparsedEditsService } from './unparsed-edits.service';

/**
 * What the user can do to the query as a whole. Every command that changes the query goes through
 * UnparsedEditsService.run, because it redraws the editor and would wipe text that was not parsed.
 * The buttons and the shortcut table call these and nothing else.
 */
@Injectable({ providedIn: 'root' })
export class BuilderCommandsService {
  private readonly injector = inject(Injector);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly nodeTree = inject(NodeTreeService);

  // Looked up on first use: the history starts recording when the strip or a shortcut asks for it, so a form that only
  // turns a node off does not start it (and the renderer it needs) in code that never shows the strip
  private get history(): QueryHistoryService {
    return this.injector.get(QueryHistoryService);
  }

  get canUndo$() {
    return this.history.canUndo$;
  }

  get canRedo$() {
    return this.history.canRedo$;
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  undo(): void {
    this.unparsedEdits.run(() => this.history.undo());
  }

  redo(): void {
    this.unparsedEdits.run(() => this.history.redo());
  }

  reset(): void {
    this.unparsedEdits.run(() => this.history.reset());
  }

  /** Turns the node off, or on when it is off. */
  toggleOff(node: QueryNode): void {
    this.unparsedEdits.run(() => this.nodeTree.setDisabled(node, !node.disabled));
  }
}

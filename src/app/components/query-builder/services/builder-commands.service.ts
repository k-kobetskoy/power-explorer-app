import { Injectable, inject } from '@angular/core';
import { QueryHistoryService } from './query-history.service';
import { UnparsedEditsService } from './unparsed-edits.service';

/**
 * What the user can do to the query as a whole. Every command that changes the query goes through
 * UnparsedEditsService.run, because it redraws the editor and would wipe text that was not parsed.
 * The buttons and the shortcut table call these and nothing else.
 */
@Injectable({ providedIn: 'root' })
export class BuilderCommandsService {
  private readonly history = inject(QueryHistoryService);
  private readonly unparsedEdits = inject(UnparsedEditsService);

  readonly canUndo$ = this.history.canUndo$;
  readonly canRedo$ = this.history.canRedo$;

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
}

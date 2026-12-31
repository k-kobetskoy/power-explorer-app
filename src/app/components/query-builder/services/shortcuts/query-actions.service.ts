import { Injectable } from '@angular/core';
import type { ShortcutOutcome } from './shortcut-registry.service';

/** What a query action did. It can finish later: Execute waits for the form fields to apply their text. */
export type QueryActionResult = ShortcutOutcome | void | Promise<ShortcutOutcome | void>;

export type QueryActionName = 'execute' | 'parse' | 'open' | 'open-saved' | 'save' | 'filter-rows';

export interface QueryAction {
  /** False when the button of the action is not on the screen: the key then passes on. */
  canRun?: () => boolean;
  run: () => QueryActionResult;
}

/**
 * Lets the shortcut table run Execute, Parse, Open, Save and the result filter without knowing the components that own them.
 * A button registers the code it already runs on a click, so a key and a click go the same way.
 */
@Injectable()
export class QueryActionsService {
  private readonly actions = new Map<string, QueryAction>();

  register(name: QueryActionName, action: QueryAction): () => void {
    this.actions.set(name, action);
    return () => {
      if (this.actions.get(name) === action) this.actions.delete(name);
    };
  }

  get(name: QueryActionName): QueryAction | undefined {
    return this.actions.get(name);
  }
}

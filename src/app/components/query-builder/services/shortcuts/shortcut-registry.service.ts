import { Injectable, inject } from '@angular/core';
import { nodeOf } from '../../core/command';
import { ModelNode } from '../../core/model-node';
import { QueryStore } from '../../store/query-store';
import { BuilderCommandsService } from '../builder-commands.service';
import { UnparsedEditsService } from '../unparsed-edits.service';
import { canBeTurnedOff } from '../../models/node-types';
import { SettingsLauncherService } from './settings-launcher.service';
import { BuilderUiEventsService } from '../builder-ui-events.service';
import { ActivePaneService } from '../active-pane.service';
import { QueryActionName, QueryActionResult, QueryActionsService } from './query-actions.service';
import { TabActions, TabCommands } from '../../../../tabs/tab-commands';
import { ListFilterDialogService } from '../../list-filter/list-filter-dialog.service';

const OPEN_OVERLAY = '.cdk-overlay-container :is([role="dialog"], [role="alertdialog"], [role="menu"])';

/** What a shortcut did, for the hint and for the screen reader. A refusal is muted. */
export interface ShortcutOutcome {
  text: string;
  muted?: boolean;
}

export interface ShortcutHandler {
  /** False lets the key pass on as if the table had no row for it. */
  canRun?: () => boolean;
  run: () => QueryActionResult;
}

/** Binds the ids of SHORTCUT_TABLE to the commands. A new shortcut is a row in the table plus a handler here. */
@Injectable()
export class ShortcutRegistryService {
  private readonly commands = inject(BuilderCommandsService);
  private readonly store = inject(QueryStore);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly settings = inject(SettingsLauncherService);
  private readonly uiEvents = inject(BuilderUiEventsService);
  private readonly activePane = inject(ActivePaneService);
  private readonly queryActions = inject(QueryActionsService);
  private readonly tabCommands = inject(TabCommands);
  private readonly listFilterDialog = inject(ListFilterDialogService);

  private readonly handlers: Record<string, ShortcutHandler> = {
    'new-tab': this.tabAction(actions => actions.newTab()),
    'close-tab': this.tabAction(actions => actions.closeActive(), actions => actions.canClose()),
    'reopen-tab': this.tabAction(actions => actions.reopen(), actions => actions.canReopen()),
    'next-tab': this.tabAction(actions => actions.step(1)),
    'previous-tab': this.tabAction(actions => actions.step(-1)),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map(place => [`tab-${place}`, this.tabAction(actions => actions.activate(place))])),
    'tab-last': this.tabAction(actions => actions.activate('last')),
    // The buttons register the code a click runs: a key does the same
    'execute': this.queryAction('execute'),
    'execute-in-editor': this.queryAction('execute'),
    'parse': this.queryAction('parse'),
    'parse-in-editor': this.queryAction('parse'),
    // Not over a dialog or a menu
    'open': this.queryAction('open', () => !document.querySelector(OPEN_OVERLAY)),
    'open-saved': this.queryAction('open-saved', () => !document.querySelector(OPEN_OVERLAY)),
    'save': this.save(),
    'filter-rows': this.queryAction('filter-rows', () => !document.querySelector(OPEN_OVERLAY)),
    'undo': { run: () => this.undo('Undo') },
    'redo': { run: () => this.redo('Redo') },
    // The editor keeps its own text history: these run only when it has none to give
    'undo-in-editor': { run: () => this.undoFromEditor() },
    'redo-in-editor': { run: () => this.redoFromEditor() },
    'toggle-off': { run: () => this.toggleOff() },
    'duplicate': { run: () => this.duplicate() },
    'move-up': { run: () => this.move(-1) },
    'move-down': { run: () => this.move(1) },
    'delete-node': { run: () => this.deleteSelected() },
    'tree-next': { run: () => this.commands.navigate('next') },
    'tree-previous': { run: () => this.commands.navigate('previous') },
    'tree-first': { run: () => this.commands.navigate('first') },
    'tree-last': { run: () => this.commands.navigate('last') },
    'tree-right': { run: () => this.commands.navigate('right') },
    'tree-left': { run: () => this.commands.navigate('left') },
    'tree-to-form': { run: () => this.uiEvents.requestFormFocus() },
    'tree-row-menu': { run: () => this.uiEvents.requestRowMenu() },
    // Esc closes a list or a dialog first; it leaves the form only when nothing else is open
    'form-to-tree': { canRun: () => !this.activePane.inTree && !document.querySelector('.cdk-overlay-pane'), run: () => this.unparsedEdits.focusTree$.next() },
    'metadata': { run: () => this.uiEvents.requestMetadata('toggle') },
    'open-settings': { run: () => this.settings.open() },
    // Over the Open view dialog too, which has a list of tables of its own
    'list-filter': {
      canRun: () => [...document.querySelectorAll(OPEN_OVERLAY)].every(overlay => !!overlay.querySelector('app-open-view-dialog')),
      run: () => this.listFilterDialog.open()
    }
  };

  handlerFor(id: string): ShortcutHandler | undefined {
    return this.handlers[id];
  }

  // The key is taken also over a dialog, where it does nothing: the browser would save the page instead
  private save(): ShortcutHandler {
    const action = this.queryAction('save');
    return { canRun: action.canRun, run: () => document.querySelector(OPEN_OVERLAY) ? undefined : action.run() };
  }

  /** The tab keys wait while a dialog or a menu is open */
  private tabAction(run: (actions: TabActions) => void, possible: (actions: TabActions) => boolean = () => true): ShortcutHandler {
    return {
      canRun: () => {
        const { actions } = this.tabCommands;
        return !!actions && !document.querySelector(OPEN_OVERLAY) && possible(actions);
      },
      run: () => run(this.tabCommands.actions!)
    };
  }

  private queryAction(name: QueryActionName, possible: () => boolean = () => true): ShortcutHandler {
    return {
      canRun: () => {
        const action = this.queryActions.get(name);
        return !!action && action.canRun?.() !== false && possible();
      },
      run: () => this.queryActions.get(name)?.run()
    };
  }

  /**
   * The outcome of a command that was just called. With unparsed edits the command waits for an answer, and this waits
   * behind it: the outcome comes after "Discard edits" and never after "Cancel" or "Parse edits".
   */
  private whenDone(outcome: () => ShortcutOutcome): QueryActionResult {
    if (!this.unparsedEdits.hasEdits) return outcome();
    return new Promise(resolve => this.unparsedEdits.run(() => resolve(outcome())));
  }

  private undo(text: string): QueryActionResult {
    if (!this.commands.canUndo) return { text: 'Nothing to undo', muted: true };
    this.keepFormFocus(() => this.commands.undo());
    return this.whenDone(() => ({ text }));
  }

  private redo(text: string): QueryActionResult {
    if (!this.commands.canRedo) return { text: 'Nothing to redo', muted: true };
    this.keepFormFocus(() => this.commands.redo());
    return this.whenDone(() => ({ text }));
  }

  // The form is built again for the restored node, so a field that had the focus loses it: put it back on the field with the
  // same id, or on the tree when the form has no such field. With unparsed edits this waits for the answer, as the change does
  private keepFormFocus(change: () => void): void {
    const field = document.activeElement;
    const inForm = !!field?.closest('app-control-panel');
    const asks = this.unparsedEdits.hasEdits;
    change();
    if (!field || !inForm) return;

    const focusBack = () => {
      if (field.id) this.uiEvents.requestFormFocus({ id: field.id });
      else this.unparsedEdits.focusTree$.next();
    };
    if (asks) this.unparsedEdits.run(focusBack);
    else focusBack();
  }

  // Text that was typed and not parsed is not in the query, so the builder has nothing to undo for it
  private undoFromEditor(): QueryActionResult {
    return this.unparsedEdits.hasEdits ? { text: 'Nothing to undo', muted: true } : this.undo('Undo in builder');
  }

  private redoFromEditor(): QueryActionResult {
    return this.unparsedEdits.hasEdits ? { text: 'Nothing to redo', muted: true } : this.redo('Redo in builder');
  }

  private get selectedNode(): ModelNode {
    const { state } = this.store;
    return nodeOf(state, state.selectedId)!;
  }

  private duplicate(): QueryActionResult {
    const node = this.selectedNode;
    if (!this.commands.duplicate(node.id)) {
      return { text: `Can't duplicate ${node.tag}`, muted: true };
    }
    return this.whenDone(() => ({ text: 'Duplicate' }));
  }

  private move(offset: -1 | 1): QueryActionResult {
    if (!this.commands.move(this.selectedNode.id, offset)) {
      return { text: offset < 0 ? 'Already first' : 'Already last', muted: true };
    }
    return this.whenDone(() => ({ text: offset < 0 ? 'Move up' : 'Move down' }));
  }

  private deleteSelected(): QueryActionResult {
    const node = this.selectedNode;
    if (node.id === this.store.state.tree.id) {
      return { text: `Can't delete ${node.tag}`, muted: true };
    }
    this.commands.remove(node.id, 'next');
    return this.whenDone(() => ({ text: 'Delete' }));
  }

  private toggleOff(): QueryActionResult {
    const { id, tag } = this.selectedNode;
    if (!canBeTurnedOff(tag)) {
      return { text: `Can't turn off ${tag}`, muted: true };
    }
    this.commands.toggleOff(id);
    // Read after the command: before it, the text would be the other way round
    return this.whenDone(() => ({ text: nodeOf(this.store.state, id)!.disabled ? 'Turn off' : 'Turn on' }));
  }
}

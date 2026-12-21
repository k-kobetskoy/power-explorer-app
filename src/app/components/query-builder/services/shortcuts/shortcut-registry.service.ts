import { Injectable, inject } from '@angular/core';
import { BuilderCommandsService } from '../builder-commands.service';
import { NodeTreeService } from '../node-tree.service';
import { UnparsedEditsService } from '../unparsed-edits.service';
import { NodeTag, canBeTurnedOff } from '../../models/node-types';
import { SettingsLauncherService } from './settings-launcher.service';

/** What a shortcut did, for the hint and for the screen reader. A refusal is muted. */
export interface ShortcutOutcome {
  text: string;
  muted?: boolean;
}

export interface ShortcutHandler {
  /** False lets the key pass on as if the table had no row for it. */
  canRun?: () => boolean;
  run: () => ShortcutOutcome | void;
}

/** Binds the ids of SHORTCUT_TABLE to the commands. A new shortcut is a row in the table plus a handler here. */
@Injectable({ providedIn: 'root' })
export class ShortcutRegistryService {
  private readonly commands = inject(BuilderCommandsService);
  private readonly nodeTree = inject(NodeTreeService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly settings = inject(SettingsLauncherService);

  private readonly handlers: Record<string, ShortcutHandler> = {
    'undo': { run: () => this.undo('Undo') },
    'redo': { run: () => this.redo('Redo') },
    // The editor keeps its own text history: these run only when it has none to give
    'undo-in-editor': { run: () => this.undoFromEditor() },
    'redo-in-editor': { run: () => this.redoFromEditor() },
    'toggle-off': { canRun: () => !!this.nodeTree.selectedNode, run: () => this.toggleOff() },
    'open-settings': { run: () => this.settings.open() }
  };

  handlerFor(id: string): ShortcutHandler | undefined {
    return this.handlers[id];
  }

  private undo(text: string): ShortcutOutcome {
    if (!this.commands.canUndo) return { text: 'Nothing to undo', muted: true };
    this.commands.undo();
    return { text };
  }

  private redo(text: string): ShortcutOutcome {
    if (!this.commands.canRedo) return { text: 'Nothing to redo', muted: true };
    this.commands.redo();
    return { text };
  }

  // Text that was typed and not parsed is not in the query, so the builder has nothing to undo for it
  private undoFromEditor(): ShortcutOutcome {
    return this.unparsedEdits.hasEdits ? { text: 'Nothing to undo', muted: true } : this.undo('Undo in builder');
  }

  private redoFromEditor(): ShortcutOutcome {
    return this.unparsedEdits.hasEdits ? { text: 'Nothing to redo', muted: true } : this.redo('Redo in builder');
  }

  private toggleOff(): ShortcutOutcome {
    const node = this.nodeTree.selectedNode;
    if (!canBeTurnedOff(node.tagName as NodeTag)) {
      return { text: `Can't turn off ${node.tagName}`, muted: true };
    }
    this.commands.toggleOff(node);
    return { text: node.disabled ? 'Turn off' : 'Turn on' };
  }
}

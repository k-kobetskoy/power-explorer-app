import { Injectable, OnDestroy, inject } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TabActivity } from 'src/app/tabs/tab-activity';
import { ActivePane, ActivePaneService } from '../active-pane.service';
import { ShortcutHintService } from './shortcut-hint.service';
import { ShortcutKeysService } from './shortcut-keys.service';
import { ShortcutHandler, ShortcutOutcome, ShortcutRegistryService } from './shortcut-registry.service';
import { UnappliedTextService } from './unapplied-text.service';
import { SHORTCUT_TABLE, ShortcutDefinition, isMacPlatform, isReservedKey, keysLabel, matchesKeys, shortcutById } from './shortcut-table';

/** The document-level key handler of a tab. It finds the row of SHORTCUT_TABLE for the key (as the user set it) and the focused pane, and runs it. */
@Injectable()
export class ShortcutDispatcherService implements OnDestroy {
  private readonly tab = inject(TabActivity);
  private readonly registry = inject(ShortcutRegistryService);
  private readonly activePane = inject(ActivePaneService);
  private readonly hints = inject(ShortcutHintService);
  private readonly keys = inject(ShortcutKeysService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly unappliedText = inject(UnappliedTextService);
  private readonly isMac = isMacPlatform();
  private readonly listener = (event: KeyboardEvent) => {
    if (this.tab.active) this.handle(event);
  };

  constructor() {
    document.addEventListener('keydown', this.listener);
  }

  ngOnDestroy(): void {
    document.removeEventListener('keydown', this.listener);
  }

  /** Returns the row that took the key, if any. */
  handle(event: KeyboardEvent): ShortcutDefinition | undefined {
    // A handler closer to the focus (the editor, a menu, a field) has already taken the key
    if ((event.defaultPrevented && !isEnterInAutocomplete(event)) || event.isComposing || isReservedKey(event)) return undefined;

    const pane = this.activePane.pane;
    for (const shortcut of SHORTCUT_TABLE) {
      if (!this.appliesHere(shortcut, pane)) continue;
      const pressed = this.keys.keysOf(shortcut.id).find(keys => matchesKeys(keys, event, this.isMac));
      if (!pressed) continue;
      if (shortcut.yieldsToTypedText && this.unappliedText.pending) continue;
      const handler = this.registry.handlerFor(shortcut.id);
      if (!handler || handler.canRun?.() === false) continue;

      event.preventDefault();
      this.runAndReport(shortcut, pressed, handler, pane);
      return shortcut;
    }
    return undefined;
  }

  private appliesHere(shortcut: ShortcutDefinition, pane: ActivePane): boolean {
    switch (shortcut.pane) {
      case 'any': return true;
      case 'builder': return pane === 'builder';
      case 'tree': return this.activePane.inTree;
      case 'editor': return false;
    }
  }

  /** The CodeMirror keymap calls this for the rows that are in the editor. */
  runFromEditor(id: string, pressed: string): boolean {
    const shortcut = SHORTCUT_TABLE.find(row => row.id === id);
    const handler = shortcut && this.registry.handlerFor(id);
    if (!handler || handler.canRun?.() === false) return false;
    this.runAndReport(shortcut, pressed, handler, 'editor');
    return true;
  }

  /** What a command of the builder that did not come through `handle` did, shown and read as after its key. */
  reportCommand(id: string, outcome: ShortcutOutcome): void {
    this.report(shortcutById(id), this.keys.keysOf(id)[0], outcome, 'builder');
  }

  private runAndReport(shortcut: ShortcutDefinition, pressed: string, handler: ShortcutHandler, pane: 'builder' | 'editor' | null): void {
    const result = handler.run();
    if (result instanceof Promise) {
      void result.then(outcome => this.report(shortcut, pressed, outcome, pane));
    } else {
      this.report(shortcut, pressed, result, pane);
    }
  }

  private report(shortcut: ShortcutDefinition, pressed: string, outcome: ShortcutOutcome | void, pane: 'builder' | 'editor' | null): void {
    if (!outcome) return;
    this.announcer.announce(outcome.text);
    if (shortcut.silent) return;
    this.hints.show({
      id: shortcut.id,
      keys: keysLabel(pressed, this.isMac),
      text: outcome.text,
      muted: !!outcome.muted,
      pane
    });
  }
}

/** The autocomplete input takes every Enter, also with Ctrl or Cmd: it picks the option and stops the key. */
function isEnterInAutocomplete(event: KeyboardEvent): boolean {
  return event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target instanceof HTMLInputElement && event.target.getAttribute('role') === 'combobox';
}

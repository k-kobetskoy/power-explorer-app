import type { MockedObject } from 'vitest';
import { TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NodeTreeService } from '../node-tree.service';
import { QueryRenderService } from '../query-render.service';
import { QueryHistoryService, HISTORY_SETTLE_MS } from '../query-history.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { ShortcutHintsService } from 'src/app/services/shortcut-hints.service';
import { ActivePaneService } from '../active-pane.service';
import { ShortcutDispatcherService } from './shortcut-dispatcher.service';
import { HINT_VISIBLE_MS, ShortcutHint, ShortcutHintService } from './shortcut-hint.service';
import { SettingsLauncherService } from './settings-launcher.service';
import { QueryActionsService } from './query-actions.service';
import { SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from './shortcut-keys.service';
import { UnparsedEditsService } from '../unparsed-edits.service';
import { BuilderUiEventsService } from '../builder-ui-events.service';
import { AttributeAttriubuteData } from '../../models/constants/attribute-data';

describe('ShortcutDispatcherService', () => {
  let dispatcher: ShortcutDispatcherService;
  let tree: NodeTreeService;
  let hint: ShortcutHint | null;
  let builder: HTMLElement;
  let editor: HTMLElement;
  let outside: HTMLElement;
  let announcer: MockedObject<LiveAnnouncer>;

  const entity = () => tree.getNodeTree().value.root.next;

  function press(init: KeyboardEventInit & { key: string }): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { cancelable: true, bubbles: true, ...init });
    dispatcher.handle(event);
    return event;
  }

  const ctrl = (key: string, init: KeyboardEventInit = {}) => press({ key, ctrlKey: true, ...init });

  /** The element has to exist in the page: the focus can only go to what is in the document. */
  function pane(name: 'builder' | 'editor' | null): HTMLElement {
    const host = document.createElement('div');
    if (name) host.dataset['pane'] = name;
    const button = document.createElement('button');
    host.appendChild(button);
    document.body.appendChild(host);
    return button;
  }

  beforeEach(() => {
    localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
    announcer = {
      announce: vi.fn().mockName('LiveAnnouncer.announce')
    } as unknown as MockedObject<LiveAnnouncer>;
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: HISTORY_SETTLE_MS, useValue: 0 }, { provide: LiveAnnouncer, useValue: announcer }]
    });
    tree = TestBed.inject(NodeTreeService);
    TestBed.inject(QueryRenderService);
    TestBed.inject(QueryHistoryService);
    dispatcher = TestBed.inject(ShortcutDispatcherService);
    TestBed.inject(ShortcutHintService).hint$.subscribe(value => hint = value);
    hint = null;
    builder = pane('builder');
    editor = pane('editor');
    outside = pane(null);
  });

  afterEach(() => {
    localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
    [builder, editor, outside].forEach(element => element.parentElement!.remove());
  });

  it('runs a builder shortcut when the focus is in the builder, and takes the key', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();

    const event = ctrl('z');

    expect(event.defaultPrevented).toBe(true);
    expect(entity()!.next).toBeNull();
    expect(hint?.text).toBe('Undo');
    flush();
  }));

  it('leaves a builder shortcut alone when the focus is in the editor or nowhere', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();

    editor.focus();
    expect(ctrl('z').defaultPrevented).toBe(false);

    outside.focus();
    expect(ctrl('z').defaultPrevented).toBe(false);

    expect(entity()!.next).not.toBeNull();
    flush();
  }));

  it('skips an event that something closer to the focus has already taken', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
    event.preventDefault();

    expect(dispatcher.handle(event)).toBeUndefined();
    expect(entity()!.next).not.toBeNull();
    flush();
  }));

  it('takes Ctrl+Z on a Russian layout by the place of the key', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();

    ctrl('я', { code: 'KeyZ' });

    expect(entity()!.next).toBeNull();
    flush();
  }));

  it('does not take the keys of Electron', () => {
    builder.focus();

    expect(ctrl('r').defaultPrevented).toBe(false);
    expect(ctrl('-').defaultPrevented).toBe(false);
    expect(press({ key: 'F5' }).defaultPrevented).toBe(false);
  });

  it('shows a muted refusal when there is nothing to undo', () => {
    builder.focus();

    ctrl('z');

    expect(hint?.text).toBe('Nothing to undo');
    expect(hint?.muted).toBe(true);
    expect(announcer.announce).toHaveBeenCalledWith('Nothing to undo');
  });

  it('redoes with Ctrl+Y and with Ctrl+Shift+Z', fakeAsync(() => {
    const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();

    ctrl('z');
    ctrl('y');
    expect(entity()!.next).not.toBeNull();

    ctrl('z');
    ctrl('Z', { shiftKey: true });
    expect(entity()!.next!.id).toBe(attribute.id);
    flush();
  }));

  it('shows the keys that were pressed, not the first keys of the row', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();

    ctrl('z');
    ctrl('Z', { shiftKey: true });

    expect(hint?.keys).toBe('Ctrl+Shift+Z');
    flush();
  }));

  describe('Undo in a text field', () => {
    let field: HTMLInputElement;

    beforeEach(() => {
      field = document.createElement('input');
      builder.parentElement!.appendChild(field);
    });

    it('is left to the browser while the text is not in the query, and goes to the builder after it is applied', fakeAsync(() => {
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      flushMicrotasks();
      field.focus();
      field.value = 'accountxyz';

      const typed = ctrl('z');

      expect(typed.defaultPrevented).toBe(false);
      expect(entity()!.next).not.toBeNull();
      expect(hint).toBeNull();

      // The field applies its text: the query changes
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      flushMicrotasks();
      const applied = ctrl('z');

      expect(applied.defaultPrevented).toBe(true);
      expect(hint?.text).toBe('Undo');
      flush();
    }));

    it('goes to the builder again once the browser has taken back everything that was typed', fakeAsync(() => {
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      flushMicrotasks();
      field.value = 'account';
      field.focus();
      field.value = 'accountxyz';
      expect(ctrl('z').defaultPrevented).toBe(false);

      field.value = 'account';

      expect(ctrl('z').defaultPrevented).toBe(true);
      flush();
    }));

    it('puts the focus back on the field with the same id after the builder took the step, or on the tree when it has no id', fakeAsync(() => {
      const panel = document.createElement('app-control-panel');
      builder.parentElement!.appendChild(panel);
      const inPanel = document.createElement('input');
      panel.appendChild(inPanel);
      const requests: unknown[] = [];
      TestBed.inject(BuilderUiEventsService).formFocus$.subscribe(target => requests.push(target));
      const focusTree = vi.fn().mockName('focusTree');
      TestBed.inject(UnparsedEditsService).focusTree$.subscribe(focusTree);
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      flushMicrotasks();

      inPanel.id = 'condition-attribute';
      inPanel.focus();
      ctrl('z');
      expect(requests).toEqual([{ id: 'condition-attribute' }]);

      inPanel.removeAttribute('id');
      inPanel.focus();
      ctrl('y');
      expect(focusTree).toHaveBeenCalledTimes(1);

      // A button of the strip is not in the form: it keeps the focus it has
      builder.focus();
      ctrl('z');
      expect(requests.length).toBe(1);
      expect(focusTree).toHaveBeenCalledTimes(1);
      flush();
    }));

    it('is left to the browser for Redo as well', fakeAsync(() => {
      field.focus();
      field.value = 'x';

      expect(ctrl('y').defaultPrevented).toBe(false);
      flush();
    }));
  });

  it('turns the selected node off and on with Ctrl+/', fakeAsync(() => {
    const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    tree.selectedNode$ = attribute;
    builder.focus();

    ctrl('/');
    expect(attribute.disabled).toBe(true);
    expect(hint?.text).toBe('Turn off');

    ctrl('/');
    expect(attribute.disabled).toBeFalsy();
    expect(hint?.text).toBe('Turn on');
    flush();
  }));

  it('does not turn off the entity and says why', () => {
    tree.selectedNode$ = entity()!;
    builder.focus();

    ctrl('/');

    expect(entity()!.disabled).toBeFalsy();
    expect(hint?.text).toBe("Can't turn off entity");
    expect(hint?.muted).toBe(true);
  });

  it('opens Settings from any pane, with no hint', () => {
    const open = vi.fn().mockName('open');
    TestBed.inject(SettingsLauncherService).register(open);

    [builder, editor, outside].forEach(element => {
      element.focus();
      expect(ctrl(',').defaultPrevented).toBe(true);
    });

    expect(open).toHaveBeenCalledTimes(3);
    expect(hint).toBeNull();
  });

  describe('Execute and Parse (PER-126)', () => {
    let actions: QueryActionsService;
    const execute = vi.fn().mockName('execute');
    const parse = vi.fn().mockName('parse');

    beforeEach(() => {
      execute.mockReset().mockReturnValue({ text: 'Execute' });
      parse.mockReset().mockReturnValue({ text: 'Parse' });
      actions = TestBed.inject(QueryActionsService);
      actions.register('execute', { run: execute });
      actions.register('parse', { run: parse });
    });

    it('run from the tree and the form with Ctrl+Enter and Ctrl+Shift+Enter, and take the key', () => {
      builder.focus();

      expect(ctrl('Enter').defaultPrevented).toBe(true);
      expect(ctrl('Enter', { shiftKey: true }).defaultPrevented).toBe(true);

      expect(execute).toHaveBeenCalledTimes(1);
      expect(parse).toHaveBeenCalledTimes(1);
    });

    it('do not run on the Result tab or in a dialog, where no pane has the focus', () => {
      outside.focus();

      expect(ctrl('Enter').defaultPrevented).toBe(false);
      expect(ctrl('Enter', { shiftKey: true }).defaultPrevented).toBe(false);
      expect(execute).not.toHaveBeenCalled();
      expect(parse).not.toHaveBeenCalled();
    });

    it('run from an autocomplete field, which takes every Enter, and leave a plain Enter alone', () => {
      const field = document.createElement('input');
      field.setAttribute('role', 'combobox');
      field.addEventListener('keydown', event => event.preventDefault());
      builder.appendChild(field);
      field.focus();

      const withCtrl = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true, bubbles: true });
      field.dispatchEvent(withCtrl);
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true }));

      expect(execute).toHaveBeenCalledTimes(1);
    });

    it('leave the key alone when the button is not there to run it', () => {
      actions.register('parse', { canRun: () => false, run: parse });
      builder.focus();

      expect(ctrl('Enter', { shiftKey: true }).defaultPrevented).toBe(false);
      expect(parse).not.toHaveBeenCalled();
    });

    it('are run from the editor by the keymap of CodeMirror', () => {
      expect(TestBed.inject(ShortcutDispatcherService).runFromEditor('execute-in-editor', 'Mod+Enter')).toBe(true);
      expect(TestBed.inject(ShortcutDispatcherService).runFromEditor('parse-in-editor', 'Mod+Shift+Enter')).toBe(true);

      expect(execute).toHaveBeenCalledTimes(1);
      expect(parse).toHaveBeenCalledTimes(1);
      expect(hint?.text).toBe('Parse');
    });

    it('wait for an answer that comes later, and show it then', fakeAsync(() => {
      execute.mockReturnValue(new Promise(resolve => setTimeout(() => resolve({ text: 'Execute' }), 100)));
      builder.focus();

      ctrl('Enter');
      expect(hint).toBeNull();

      tick(100);
      expect(hint?.text).toBe('Execute');
      expect(hint?.keys).toMatch(/^(Ctrl|Cmd)\+Enter$/);
      flush();
    }));

    it('show a refusal as muted', () => {
      execute.mockReturnValue({ text: 'Execute is off', muted: true });
      builder.focus();

      ctrl('Enter');

      expect(hint?.muted).toBe(true);
    });
  });

  describe('keys the user changed (PER-126)', () => {
    let keys: ShortcutKeysService;
    const execute = vi.fn().mockName('execute');

    beforeEach(() => {
      execute.mockReset().mockReturnValue({ text: 'Execute' });
      TestBed.inject(QueryActionsService).register('execute', { run: execute });
      keys = TestBed.inject(ShortcutKeysService);
      builder.focus();
    });

    it('run the command by the new key at once, and no longer by the old one', () => {
      keys.assign('execute', 0, 'Mod+E');

      expect(ctrl('Enter').defaultPrevented).toBe(false);
      expect(execute).not.toHaveBeenCalled();

      expect(ctrl('e').defaultPrevented).toBe(true);
      expect(execute).toHaveBeenCalledTimes(1);
    });

    it('show the key that was pressed in the hint', () => {
      keys.assign('execute', 0, 'Mod+E');

      ctrl('e');

      expect(hint?.keys).toMatch(/^(Ctrl|Cmd)\+E$/);
    });

    it('run the command by either of its two keys', () => {
      keys.assign('execute', 'add', 'Mod+E');

      ctrl('Enter');
      ctrl('e');

      expect(execute).toHaveBeenCalledTimes(2);
    });

    it('run nothing for a command that has no key, and the key passes on', () => {
      keys.remove('execute', 'Mod+Enter');

      expect(ctrl('Enter').defaultPrevented).toBe(false);
      expect(execute).not.toHaveBeenCalled();
    });

    it('take a key that moved from another command: the old command no longer has it', () => {
      keys.assign('execute', 0, 'Mod+D');

      ctrl('d');

      expect(execute).toHaveBeenCalledTimes(1);
      expect(keys.keysOf('duplicate')).toEqual([]);
    });

    it('run Undo by its new key, and the editor twin follows it', fakeAsync(() => {
      keys.assign('undo', 0, 'Mod+J');
      tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      flushMicrotasks();

      expect(ctrl('z').defaultPrevented).toBe(false);
      expect(entity()!.next).not.toBeNull();

      ctrl('j');
      expect(entity()!.next).toBeNull();
      expect(keys.keysOf('undo-in-editor')).toEqual(['Mod+J']);
      flush();
    }));

    it('take the key back when the user resets', () => {
      keys.assign('execute', 0, 'Mod+E');
      keys.resetAll();

      ctrl('Enter');

      expect(execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('hint', () => {
    it('counts a repeat of the same shortcut and clears after a moment', fakeAsync(() => {
      builder.focus();

      ctrl('z');
      ctrl('z');
      ctrl('z');
      expect(hint?.count).toBe(3);

      tick(HINT_VISIBLE_MS);
      expect(hint).toBeNull();
    }));

    it('does not count a different shortcut', () => {
      builder.focus();

      ctrl('z');
      ctrl('y');

      expect(hint?.text).toBe('Nothing to redo');
      expect(hint?.count).toBe(1);
    });

    it('shows nothing when the setting is off, but still announces', () => {
      TestBed.inject(ShortcutHintsService).setEnabled(false);
      builder.focus();

      ctrl('z');

      expect(hint).toBeNull();
      expect(announcer.announce).toHaveBeenCalledWith('Nothing to undo');
      TestBed.inject(ShortcutHintsService).setEnabled(true);
    });

    it('belongs to the pane the key was pressed in', () => {
      builder.focus();

      ctrl('z');

      expect(hint?.pane).toBe('builder');
      expect(TestBed.inject(ActivePaneService).pane).toBe('builder');
    });
  });

  describe('tree keys', () => {
    let treeElement: HTMLElement;

    beforeEach(() => {
      const host = document.createElement('div');
      host.dataset['pane'] = 'builder';
      treeElement = document.createElement('div');
      treeElement.tabIndex = 0;
      treeElement.setAttribute('data-tree', '');
      host.appendChild(treeElement);
      document.body.appendChild(host);
    });

    afterEach(() => treeElement.parentElement!.remove());

    function attribute(name: string) {
      const node = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
      node.setAttribute(AttributeAttriubuteData.Name, name);
      return node;
    }

    it('act only when the tree itself has the focus', () => {
      const a = attribute('a');
      tree.selectedNode$ = entity()!;

      builder.focus();
      expect(press({ key: 'ArrowDown' }).defaultPrevented).toBe(false);
      expect(tree.selectedNode).toBe(entity());

      treeElement.focus();
      expect(press({ key: 'ArrowDown' }).defaultPrevented).toBe(true);
      expect(tree.selectedNode).toBe(a);
    });

    it('delete the selected node with Delete, and say so', fakeAsync(() => {
      const a = attribute('a');
      tree.selectedNode$ = a;
      treeElement.focus();

      press({ key: 'Delete' });

      expect(entity()!.next).toBeNull();
      expect(hint?.text).toBe('Delete');
      flush();
    }));

    it('refuse to delete the fetch', () => {
      tree.selectedNode$ = tree.getNodeTree().value.root;
      treeElement.focus();

      press({ key: 'Delete' });

      expect(hint?.text).toBe("Can't delete fetch");
      expect(hint?.muted).toBe(true);
    });

    it('duplicate with Ctrl+D and move with Alt+Up', fakeAsync(() => {
      attribute('a');
      const b = attribute('b');
      tree.selectedNode$ = b;
      treeElement.focus();

      ctrl('d');
      expect(tree.selectedNode).not.toBe(b);
      expect(hint?.text).toBe('Duplicate');

      tree.selectedNode$ = b;
      press({ key: 'ArrowUp', altKey: true });
      expect(entity()!.next).toBe(b);
      expect(hint?.text).toBe('Move up');

      press({ key: 'ArrowUp', altKey: true });
      expect(hint?.text).toBe('Already first');
      flush();
    }));

    it('send Enter to the form and Shift+F10 to the row menu', () => {
      const events = TestBed.inject(BuilderUiEventsService);
      const formFocus = vi.fn().mockName('formFocus');
      const rowMenu = vi.fn().mockName('rowMenu');
      events.formFocus$.subscribe(formFocus);
      events.rowMenu$.subscribe(rowMenu);
      treeElement.focus();

      press({ key: 'Enter' });
      press({ key: 'F10', shiftKey: true });
      press({ key: 'ContextMenu' });

      expect(formFocus).toHaveBeenCalledTimes(1);
      expect(rowMenu).toHaveBeenCalledTimes(2);
    });

    it('send Esc from the form back to the tree, but not when a list is open', () => {
      const focusTree = vi.fn().mockName('focusTree');
      TestBed.inject(UnparsedEditsService).focusTree$.subscribe(focusTree);
      builder.focus();

      press({ key: 'Escape' });
      expect(focusTree).toHaveBeenCalledTimes(1);

      const overlay = document.createElement('div');
      overlay.className = 'cdk-overlay-pane';
      document.body.appendChild(overlay);
      press({ key: 'Escape' });
      overlay.remove();
      expect(focusTree).toHaveBeenCalledTimes(1);
    });

    it('leave Esc alone when the tree has the focus', () => {
      treeElement.focus();

      expect(press({ key: 'Escape' }).defaultPrevented).toBe(false);
    });
  });
});

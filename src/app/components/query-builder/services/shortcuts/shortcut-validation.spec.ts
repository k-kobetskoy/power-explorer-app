import { KeyBinding } from '@codemirror/view';
import { EDITOR_KEYMAP } from './editor-keymap';
import { KeyEventLike, shortcutById } from './shortcut-table';
import { KeyJudgement, isWellFormedKeys, judgeKeyPress, refusalOf, worksInEditor } from './shortcut-validation';

function press(init: Partial<KeyEventLike> & { key: string }): KeyEventLike {
  return { code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...init };
}

const ctrl = (key: string, init: Partial<KeyEventLike> = {}) => press({ key, ctrlKey: true, ...init });

describe('judging a new shortcut (PER-126)', () => {
  const duplicate = { isMac: false, row: shortcutById('duplicate') };
  const execute = { isMac: false, row: shortcutById('execute') };
  const mac = { isMac: true, row: shortcutById('duplicate') };

  const refused = (judgement: KeyJudgement) => judgement.status === 'refused' ? judgement.message : judgement.status;

  it('accepts a key with Ctrl, written the way the table writes it', () => {
    expect(judgeKeyPress(ctrl('p'), duplicate)).toEqual({ status: 'accepted', keys: 'Mod+P' });
    expect(judgeKeyPress(ctrl('P', { shiftKey: true }), duplicate)).toEqual({ status: 'accepted', keys: 'Mod+Shift+P' });
    expect(judgeKeyPress(press({ key: 'ArrowUp', altKey: true, ctrlKey: true }), duplicate)).toEqual({ status: 'accepted', keys: 'Mod+Alt+ArrowUp' });
    expect(judgeKeyPress(ctrl(' '), duplicate)).toEqual({ status: 'accepted', keys: 'Mod+Space' });
  });

  it('names a letter by its place on the keyboard when the layout is not Latin', () => {
    expect(judgeKeyPress(ctrl('з', { code: 'KeyP' }), duplicate)).toEqual({ status: 'accepted', keys: 'Mod+P' });
  });

  it('uses Cmd on macOS, and refuses the real Ctrl there', () => {
    expect(judgeKeyPress(press({ key: 'p', metaKey: true }), mac)).toEqual({ status: 'accepted', keys: 'Mod+P' });
    expect(refused(judgeKeyPress(ctrl('p'), mac))).toBe('Use Cmd instead of Ctrl.');
  });

  it('refuses the Windows key where Ctrl is the key of shortcuts', () => {
    expect(refused(judgeKeyPress(press({ key: 'p', metaKey: true }), duplicate))).toBe('Use Ctrl instead of the Windows key.');
  });

  it('waits while only modifiers are down, and shows them', () => {
    expect(judgeKeyPress(press({ key: 'Control', ctrlKey: true }), duplicate)).toEqual({ status: 'waiting', typed: 'Ctrl+…' });
    expect(judgeKeyPress(press({ key: 'Shift', ctrlKey: true, shiftKey: true }), duplicate)).toEqual({ status: 'waiting', typed: 'Ctrl+Shift+…' });
    expect(judgeKeyPress(press({ key: 'Meta', metaKey: true }), mac)).toEqual({ status: 'waiting', typed: 'Cmd+…' });
    expect(judgeKeyPress(press({ key: 'Dead' }), duplicate).status).toBe('waiting');
  });

  describe('refuses', () => {
    it.each(['F5', 'F12'])('%s, which the window keeps, and names the key that was pressed', key => {
      expect(refused(judgeKeyPress(press({ key }), duplicate))).toBe(`${key} is kept by the window: reload, zoom and developer tools.`);
    });

    it('zoom, reload and developer tools, each by its own name', () => {
      const tail = 'is kept by the window: reload, zoom and developer tools.';
      const names: [KeyEventLike, string][] = [
        [ctrl('+'), 'Ctrl++'], [ctrl('='), 'Ctrl+='], [ctrl('-'), 'Ctrl+-'], [ctrl('0'), 'Ctrl+0'],
        [ctrl('r'), 'Ctrl+R'], [ctrl('I', { shiftKey: true }), 'Ctrl+Shift+I'],
      ];
      for (const [event, name] of names) {
        expect(refused(judgeKeyPress(event, duplicate)), name).toBe(`${name} ${tail}`);
      }
    });

    it('the keys of the browser, in the extension', () => {
      const inBrowser = { ...duplicate, inBrowser: true };
      const keys: [KeyEventLike, string][] = [
        [ctrl('n'), 'Ctrl+N'], [ctrl('T', { shiftKey: true }), 'Ctrl+Shift+T'], [ctrl('w'), 'Ctrl+W'],
        [ctrl('Tab'), 'Ctrl+Tab'], [ctrl('Tab', { shiftKey: true }), 'Ctrl+Shift+Tab'],
        [ctrl('PageUp'), 'Ctrl+PageUp'], [ctrl('PageDown'), 'Ctrl+PageDown'],
        [ctrl('1'), 'Ctrl+1'], [ctrl('9'), 'Ctrl+9'], [ctrl('l'), 'Ctrl+L'],
        [press({ key: 'F4', altKey: true }), 'Alt+F4']
      ];
      for (const [event, label] of keys) {
        expect(refused(judgeKeyPress(event, inBrowser)), label).toBe(`${label} is kept by the browser.`);
      }
      expect(refused(judgeKeyPress(press({ key: 't', metaKey: true }), { ...mac, inBrowser: true }))).toBe('Cmd+T is kept by the browser.');
    });

    it('in the desktop app, only Alt+F4 and the keys of the tab numbers', () => {
      expect(judgeKeyPress(ctrl('n'), duplicate)).toEqual({ status: 'accepted', keys: 'Mod+N' });
      expect(judgeKeyPress(ctrl('t'), duplicate)).toEqual({ status: 'accepted', keys: 'Mod+T' });
      expect(refused(judgeKeyPress(press({ key: 'F4', altKey: true }), duplicate))).toBe('Alt+F4 is kept by the browser.');
      expect(refused(judgeKeyPress(ctrl('1'), duplicate))).toBe('Ctrl+1 is used for "Tab 1" and cannot be changed.');
    });

    it('copy, paste, cut and select all, and says what they do', () => {
      expect(refused(judgeKeyPress(ctrl('c'), duplicate))).toBe('Ctrl+C copies text.');
      expect(refused(judgeKeyPress(ctrl('v'), duplicate))).toBe('Ctrl+V pastes text.');
      expect(refused(judgeKeyPress(ctrl('x'), duplicate))).toBe('Ctrl+X cuts text.');
      expect(refused(judgeKeyPress(ctrl('a'), duplicate))).toBe('Ctrl+A selects all text.');
    });

    it('a letter, a digit, a sign, Space or Backspace without Ctrl or Alt, with or without Shift', () => {
      for (const event of [press({ key: 'p' }), press({ key: 'P', shiftKey: true }), press({ key: '5' }), press({ key: ',' }), press({ key: ' ' }), press({ key: 'Backspace' }), press({ key: 'Tab' })]) {
        expect(refused(judgeKeyPress(event, duplicate)), event.key).toBe('Add Ctrl or Alt: a letter alone would type text.');
      }
      expect(refused(judgeKeyPress(press({ key: 'p' }), mac))).toBe('Add Cmd or Alt: a letter alone would type text.');
    });

    it('the navigation keys of the tree, which cannot be changed', () => {
      expect(refused(judgeKeyPress(press({ key: 'ArrowDown' }), duplicate))).toBe('Down is used for "Next node" and cannot be changed.');
      expect(refused(judgeKeyPress(press({ key: 'Home' }), duplicate))).toContain('Home is used for "First node"');
      expect(refused(judgeKeyPress(press({ key: 'End' }), duplicate))).toContain('"Last node"');
      expect(refused(judgeKeyPress(press({ key: 'ArrowLeft' }), duplicate))).toContain('Left is used for');
      expect(refused(judgeKeyPress(press({ key: 'Enter' }), duplicate))).toContain('Enter is used for "Go to the form"');
      expect(refused(judgeKeyPress(press({ key: 'Escape' }), duplicate))).toContain('Esc is used for "Back to the tree"');
      expect(refused(judgeKeyPress(press({ key: 'F10', shiftKey: true }), duplicate))).toContain('"Row menu"');
      expect(refused(judgeKeyPress(press({ key: 'ContextMenu' }), duplicate))).toContain('Menu key is used for "Row menu"');
    });

    it('Delete and Insert for a command that does not work in the tree only', () => {
      expect(refused(judgeKeyPress(press({ key: 'Delete' }), execute))).toBe('Delete edits text in the form and the editor.');
      expect(refused(judgeKeyPress(press({ key: 'Insert' }), execute))).toBe('Insert edits text in the form and the editor.');
      expect(judgeKeyPress(press({ key: 'Insert' }), duplicate)).toEqual({ status: 'accepted', keys: 'Insert' });
      expect(judgeKeyPress(press({ key: 'Delete' }), duplicate)).toEqual({ status: 'accepted', keys: 'Delete' });
    });
  });

  it('takes a function key on its own', () => {
    expect(judgeKeyPress(press({ key: 'F2' }), duplicate)).toEqual({ status: 'accepted', keys: 'F2' });
    expect(judgeKeyPress(press({ key: 'F9' }), execute)).toEqual({ status: 'accepted', keys: 'F9' });
  });

  it('takes the key a row has by default, even when the editor knows it', () => {
    expect(judgeKeyPress(ctrl('Enter'), execute)).toEqual({ status: 'accepted', keys: 'Mod+Enter' });
    expect(judgeKeyPress(ctrl('z'), { isMac: false, row: shortcutById('undo') })).toEqual({ status: 'accepted', keys: 'Mod+Z' });
  });

  describe('for a command that works in the editor too', () => {
    it('refuses the keys of the editor', () => {
      expect(refused(judgeKeyPress(ctrl('f'), execute))).toBe('Ctrl+F is used by the XML editor.');
      expect(refused(judgeKeyPress(ctrl('g'), execute))).toBe('Ctrl+G is used by the XML editor.');
      expect(refused(judgeKeyPress(ctrl('d'), execute))).toBe('Ctrl+D is used by the XML editor.');
      expect(refused(judgeKeyPress(ctrl(' '), execute))).toBe('Ctrl+Space is used by the XML editor.');
      expect(refused(judgeKeyPress(ctrl(']'), execute))).toBe('Ctrl+] is used by the XML editor.');
      expect(refused(judgeKeyPress(press({ key: 'ArrowUp', altKey: true }), execute))).toBe('Alt+Up is used by the XML editor.');
      expect(refused(judgeKeyPress(press({ key: 'F3' }), execute))).toBe('F3 is used by the XML editor.');
    });

    it('lets Undo and Redo take the keys that the builder already takes from the editor', () => {
      expect(judgeKeyPress(ctrl('y'), { isMac: false, row: shortcutById('undo') }).status).toBe('accepted');
      expect(judgeKeyPress(ctrl('Enter', { shiftKey: true }), { isMac: false, row: shortcutById('undo') }).status).toBe('accepted');
    });

    it('lets Settings, which works everywhere, be judged by the same list', () => {
      expect(refused(judgeKeyPress(ctrl('f'), { isMac: false, row: shortcutById('open-settings') }))).toBe('Ctrl+F is used by the XML editor.');
    });

    it('does not apply to a command of the tree and the form', () => {
      expect(worksInEditor(shortcutById('duplicate'))).toBe(false);
      expect(worksInEditor(shortcutById('toggle-off'))).toBe(false);
      expect(judgeKeyPress(ctrl('f'), duplicate)).toEqual({ status: 'accepted', keys: 'Mod+F' });
      expect(judgeKeyPress(press({ key: 'ArrowUp', altKey: true }), duplicate).status).toBe('accepted');
    });

    it('is the same list on macOS, with Cmd for the shortcut key', () => {
      expect(refused(judgeKeyPress(press({ key: 'f', metaKey: true }), { isMac: true, row: shortcutById('execute') }))).toBe('Cmd+F is used by the XML editor.');
    });
  });

  it('tells which commands work in the editor', () => {
    for (const id of ['execute', 'parse', 'undo', 'redo', 'open-settings']) expect(worksInEditor(shortcutById(id)), id).toBe(true);
  });
});

describe('the keys of the editor, as the editor loads them (PER-126)', () => {
  /** Execute works in the editor, so the keys of the editor count for it. */
  const owned = (keys: string) => refusalOf(keys, { isMac: false, row: shortcutById('execute') });

  it('are all refused for a command of the editor, or kept on purpose', () => {
    // Bindings that use Ctrl or Alt (or a function key) and that the check does not refuse. Each one has to be here
    // with the reason, so a new binding of the editor keymap makes this test fail until someone decides
    const kept: Record<string, string> = {
      'Mod+Enter': 'Execute has it by default',
      'Mod+Z': 'Undo has it by default',
      'Mod+Y': 'Redo has it by default',
      'Mod+Shift+Z': 'Redo has it by default'
    };
    const seen: string[] = [];

    for (const binding of EDITOR_KEYMAP as readonly KeyBinding[]) {
      for (const spec of [binding.key, binding.win, binding.linux]) {
        if (!spec) continue;
        const parts = spec.split('-');
        const name = parts.pop()!;
        const mod = parts.includes('Mod') || parts.includes('Ctrl');
        const alt = parts.includes('Alt');
        const shift = parts.includes('Shift');
        if (!mod && !alt && !/^F\d+$/.test(name)) continue;

        const keys = [mod && 'Mod', alt && 'Alt', shift && 'Shift', name.length === 1 ? name.toUpperCase() : name].filter(Boolean).join('+');
        seen.push(keys);
        const message = owned(keys);
        if (message === null) {
          expect(kept[keys], `${spec} of the editor keymap is not refused and not listed`).toBeDefined();
        }
      }
    }
    expect(seen).toContain('Mod+F');
    expect(seen).toContain('Mod+D');
    expect(seen).toContain('Mod+Enter');
  });
});

describe('stored keys (PER-126)', () => {
  it.each(['Mod+Z', 'Mod+Shift+Z', 'Alt+ArrowUp', 'Delete', 'F2', 'Mod++', 'Mod+Space', '+'])('reads %s', keys => {
    expect(isWellFormedKeys(keys)).toBe(true);
  });

  it.each([42, null, undefined, {}, [], '', 'Mod+', '+Z', 'Mod+Mod+Z', 'Ctrl+Z', 'Mod+Z+Y', 'Mod+ Z', 'Mod', 'Shift', 'x'.repeat(40)])('does not read %j', keys => {
    expect(isWellFormedKeys(keys)).toBe(false);
  });
});

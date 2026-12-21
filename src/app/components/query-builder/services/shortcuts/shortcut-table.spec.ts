import { SHORTCUT_TABLE, ShortcutDefinition, codeMirrorKey, isReservedKey, keysLabel, matchesKeys, matchesShortcut, parseKeys, shortcutById, tooltipWithKeys } from './shortcut-table';

function key(init: Partial<KeyboardEvent> & { key: string }) {
  return { code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...init };
}

describe('shortcut table', () => {
  it('has unique ids', () => {
    const ids = SHORTCUT_TABLE.map(row => row.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('never takes a key that Electron owns', () => {
    const reserved = ['Mod+0', 'Mod+-', 'Mod++', 'Mod+=', 'Mod+R', 'Mod+Shift+I', 'F5', 'F12'];
    const taken = SHORTCUT_TABLE.flatMap(row => row.keys);

    expect(taken.filter(keys => reserved.includes(keys))).toEqual([]);
  });

  it('gives no key to two rows of the same pane', () => {
    const seen = new Map<string, string>();
    for (const row of SHORTCUT_TABLE) {
      for (const keys of row.keys) {
        const slot = `${row.pane}:${keys}`;
        expect(seen.get(slot), `${slot} is used by ${seen.get(slot)} and ${row.id}`).toBeUndefined();
        seen.set(slot, row.id);
      }
    }
  });

  it('adds Ctrl+Shift+Z as a second redo key, for Windows', () => {
    expect(shortcutById('redo').keys).toEqual(['Mod+Y', 'Mod+Shift+Z']);
    expect(shortcutById('redo-in-editor').keys).toContain('Mod+Shift+Z');
  });

  it('runs Execute with Ctrl+Enter and Parse with Ctrl+Shift+Enter, in the builder and in the editor (PER-126)', () => {
    for (const id of ['execute', 'execute-in-editor']) expect(shortcutById(id).keys).toEqual(['Mod+Enter']);
    for (const id of ['parse', 'parse-in-editor']) expect(shortcutById(id).keys).toEqual(['Mod+Shift+Enter']);
    expect(codeMirrorKey('Mod+Enter')).toBe('Mod-Enter');
    expect(codeMirrorKey('Mod+Shift+Enter')).toBe('Mod-Shift-Enter');
    expect(tooltipWithKeys('execute')).toMatch(/^Execute \((Ctrl|Cmd)\+Enter\)$/);
  });

  it('matches Enter only with the modifiers of the row', () => {
    expect(matchesKeys('Mod+Enter', key({ key: 'Enter', ctrlKey: true }), false)).toBe(true);
    expect(matchesKeys('Mod+Enter', key({ key: 'Enter', ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(matchesKeys('Mod+Shift+Enter', key({ key: 'Enter', ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(matchesKeys('Mod+Enter', key({ key: 'Enter' }), false)).toBe(false);
  });

  it('writes Ctrl or Cmd in the label and in a tooltip', () => {
    expect(keysLabel('Mod+Shift+Z', false)).toBe('Ctrl+Shift+Z');
    expect(keysLabel('Mod+Shift+Z', true)).toBe('Cmd+Shift+Z');
    expect(tooltipWithKeys('undo')).toMatch(/^Undo \((Ctrl|Cmd)\+Z\)$/);
  });

  it('writes the CodeMirror key from the table keys', () => {
    expect(codeMirrorKey('Mod+Z')).toBe('Mod-z');
    expect(codeMirrorKey('Mod+Shift+Z')).toBe('Mod-Shift-z');
  });

  it('reads a key that is a plus sign', () => {
    expect(parseKeys('Mod++')).toEqual({ mod: true, shift: false, alt: false, key: '+' });
  });
});

describe('key matching', () => {
  it('needs Ctrl on Windows and Linux, and Cmd on macOS', () => {
    expect(matchesKeys('Mod+Z', key({ key: 'z', ctrlKey: true }), false)).toBe(true);
    expect(matchesKeys('Mod+Z', key({ key: 'z', metaKey: true }), false)).toBe(false);
    expect(matchesKeys('Mod+Z', key({ key: 'z', metaKey: true }), true)).toBe(true);
    expect(matchesKeys('Mod+Z', key({ key: 'z', ctrlKey: true }), true)).toBe(false);
  });

  it('does not match when a modifier is added or missing', () => {
    expect(matchesKeys('Mod+Z', key({ key: 'Z', ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(matchesKeys('Mod+Shift+Z', key({ key: 'Z', ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(matchesKeys('Mod+Z', key({ key: 'z', ctrlKey: true, altKey: true }), false)).toBe(false);
    expect(matchesKeys('Mod+Z', key({ key: 'z' }), false)).toBe(false);
  });

  it('matches a Latin letter as typed, whatever its place on the keyboard', () => {
    // Dvorak: the key that sits in the Z place types a ";"
    expect(matchesKeys('Mod+Z', key({ key: 'z', code: 'Semicolon', ctrlKey: true }), false)).toBe(true);
  });

  it('matches a letter by its place when the layout is not Latin', () => {
    // Russian layout: Ctrl+Z types "я" on the Z place
    expect(matchesKeys('Mod+Z', key({ key: 'я', code: 'KeyZ', ctrlKey: true }), false)).toBe(true);
    expect(matchesKeys('Mod+Y', key({ key: 'н', code: 'KeyY', ctrlKey: true }), false)).toBe(true);
    expect(matchesKeys('Mod+Z', key({ key: 'ч', code: 'KeyX', ctrlKey: true }), false)).toBe(false);
  });

  it('matches a symbol by what it types', () => {
    expect(matchesKeys('Mod+/', key({ key: '/', code: 'Slash', ctrlKey: true }), false)).toBe(true);
    expect(matchesKeys('Mod+,', key({ key: ',', code: 'Comma', metaKey: true }), true)).toBe(true);
  });

  it('finds the row by any of its keys', () => {
    const redo = shortcutById('redo') as ShortcutDefinition;

    expect(matchesShortcut(redo, key({ key: 'y', ctrlKey: true }), false)).toBe(true);
    expect(matchesShortcut(redo, key({ key: 'Z', ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(matchesShortcut(redo, key({ key: 'z', ctrlKey: true }), false)).toBe(false);
  });

  it('knows the keys of Electron', () => {
    expect(isReservedKey(key({ key: '+', ctrlKey: true }))).toBe(true);
    expect(isReservedKey(key({ key: '-', ctrlKey: true }))).toBe(true);
    expect(isReservedKey(key({ key: '0', metaKey: true }))).toBe(true);
    expect(isReservedKey(key({ key: 'r', ctrlKey: true }))).toBe(true);
    expect(isReservedKey(key({ key: 'I', ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isReservedKey(key({ key: 'F5' }))).toBe(true);
    expect(isReservedKey(key({ key: 'F12' }))).toBe(true);
    expect(isReservedKey(key({ key: 'z', ctrlKey: true }))).toBe(false);
    expect(isReservedKey(key({ key: '/', ctrlKey: true }))).toBe(false);
  });
});

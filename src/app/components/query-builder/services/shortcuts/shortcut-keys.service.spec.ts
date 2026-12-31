import { TestBed } from '@angular/core/testing';
import { MAX_KEYS_PER_COMMAND, SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from './shortcut-keys.service';
import { shortcutById } from './shortcut-table';
import { PlatformInfo } from '../../../../platform/platform-info';

describe('ShortcutKeysService (PER-126)', () => {
  beforeEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));

  function create(stored?: unknown): ShortcutKeysService {
    if (stored !== undefined) {
      localStorage.setItem(SHORTCUT_KEYS_STORAGE_KEY, typeof stored === 'string' ? stored : JSON.stringify(stored));
    }
    return TestBed.inject(ShortcutKeysService);
  }

  const stored = () => JSON.parse(localStorage.getItem(SHORTCUT_KEYS_STORAGE_KEY) ?? 'null');

  it('has the keys of the table until the user changes them, and keeps nothing', () => {
    const keys = create();

    expect(keys.keysOf('execute')).toEqual(['Mod+Enter']);
    expect(keys.keysOf('redo')).toEqual(['Mod+Y', 'Mod+Shift+Z']);
    expect(keys.anyChanged).toBe(false);
    expect(localStorage.getItem(SHORTCUT_KEYS_STORAGE_KEY)).toBeNull();
  });

  it('lists the commands that can change, in the order of the table', () => {
    expect(create().editableRows.map(row => row.id)).toEqual(['execute', 'parse', 'open', 'open-saved', 'save', 'undo', 'redo', 'toggle-off', 'duplicate', 'move-up', 'move-down', 'delete-node',
      'new-tab', 'close-tab', 'reopen-tab', 'next-tab', 'previous-tab', 'metadata', 'list-filter', 'open-settings', 'filter-rows']);
  });

  describe('keeps only what the user changed', () => {
    it('writes the changed row and nothing else', () => {
      const keys = create();

      keys.assign('parse', 0, 'Mod+P');

      expect(stored()).toEqual({ parse: ['Mod+P'] });
      expect(keys.isChanged('parse')).toBe(true);
      expect(keys.isChanged('execute')).toBe(false);
    });

    it('forgets a row that is given its default keys again', () => {
      const keys = create();
      keys.assign('parse', 0, 'Mod+P');

      keys.assign('parse', 0, 'Mod+Shift+Enter');

      expect(keys.isChanged('parse')).toBe(false);
      expect(localStorage.getItem(SHORTCUT_KEYS_STORAGE_KEY)).toBeNull();
    });

    it('gives a row that the user did not change the new default of the table, whatever else was changed', () => {
      const keys = create({ parse: ['Mod+P'] });

      // The default of `execute` is read from the table at each read: it is not a copy made when the user changed Parse
      expect(keys.keysOf('execute')).toBe(shortcutById('execute').keys);
    });

    it('gives the extension its own tab keys (PER-287)', () => {
      TestBed.overrideProvider(PlatformInfo, { useValue: { kind: 'extension' } });
      const keys = create();

      expect(keys.keysOf('new-tab')).toEqual(['Alt+T']);
      expect(keys.defaultKeysOf('next-tab')).toEqual(['Alt+PageDown']);
    });

    it('gives Reopen closed tab no key in the extension, where the browser keeps Ctrl+Shift+T (PER-293)', () => {
      TestBed.overrideProvider(PlatformInfo, { useValue: { kind: 'extension' } });
      const keys = create();

      expect(keys.keysOf('reopen-tab')).toEqual([]);
    });
  });

  describe('reads what is kept, and checks it', () => {
    it('reads a good value, and the twin in the editor follows it', () => {
      const keys = create({ undo: ['Mod+J'], 'toggle-off': [] });

      expect(keys.keysOf('undo')).toEqual(['Mod+J']);
      expect(keys.keysOf('undo-in-editor')).toEqual(['Mod+J']);
      expect(keys.keysOf('toggle-off')).toEqual([]);
    });

    it.each([
      ['text that is not JSON', 'not json {'],
      ['a number', 5],
      ['a list', [['Mod+P']]],
      ['null', 'null']
    ])('uses the defaults for %s', (_name, value) => {
      const keys = create(value as unknown);

      expect(keys.anyChanged).toBe(false);
      expect(keys.keysOf('execute')).toEqual(['Mod+Enter']);
    });

    it.each([
      ['an id that is not in the table', { nothing: ['Mod+P'] }],
      ['a row that cannot be changed', { 'tree-next': ['Mod+P'] }],
      ['a twin in the editor, which has no keys of its own', { 'execute-in-editor': ['Mod+P'] }],
      ['keys that are not a list', { parse: 'Mod+P' }],
      ['more keys than a command can have', { redo: ['Mod+P', 'Mod+O', 'Mod+I'] }],
      ['a key that is not written as the table writes it', { parse: ['Ctrl+P'] }],
      ['a key that is not text', { parse: [5] }],
      ['the same key twice', { parse: ['Mod+P', 'Mod+P'] }],
      ['a key that is no longer allowed', { parse: ['Mod+C'] }],
      ['a key of the window', { parse: ['F5'] }],
      ['a plain letter', { parse: ['P'] }]
    ])('drops %s, and the row has its default again', (_name, value) => {
      const keys = create(value);

      expect(keys.anyChanged).toBe(false);
      expect(keys.keysOf('parse')).toEqual(['Mod+Shift+Enter']);
      expect(keys.keysOf('redo')).toEqual(['Mod+Y', 'Mod+Shift+Z']);
    });

    it('drops only the broken row', () => {
      const keys = create({ parse: ['F5'], duplicate: ['Mod+P'] });

      expect(keys.keysOf('parse')).toEqual(['Mod+Shift+Enter']);
      expect(keys.keysOf('duplicate')).toEqual(['Mod+P']);
    });

    it('drops a changed row that has a key which a row the user did not change has by default', () => {
      // `Mod+Enter` is the default of Execute: a key the user had put on Duplicate before Execute got it
      const keys = create({ duplicate: ['Mod+Enter'], parse: ['Mod+P'] });

      expect(keys.keysOf('duplicate')).toEqual(['Mod+D']);
      expect(keys.keysOf('execute')).toEqual(['Mod+Enter']);
      expect(keys.keysOf('parse')).toEqual(['Mod+P']);
    });
  });

  describe('assigning', () => {
    it('replaces one shortcut of a command and keeps the other', () => {
      const keys = create();

      const result = keys.assign('redo', 1, 'Mod+K');

      expect(result.changed).toBe(true);
      expect(keys.keysOf('redo')).toEqual(['Mod+Y', 'Mod+K']);
      expect(keys.keysOf('redo-in-editor')).toEqual(['Mod+Y', 'Mod+K']);
    });

    it('adds a second shortcut, and not a third', () => {
      const keys = create();

      expect(keys.assign('parse', 'add', 'Mod+P').changed).toBe(true);
      expect(keys.keysOf('parse')).toEqual(['Mod+Shift+Enter', 'Mod+P']);
      expect(keys.assign('parse', 'add', 'Mod+O').changed).toBe(false);
      expect(keys.keysOf('parse')).toHaveLength(MAX_KEYS_PER_COMMAND);
    });

    it('does nothing when the command has the keys already', () => {
      const keys = create();
      const events: unknown[] = [];
      keys.changes$.subscribe(changes => events.push(changes));

      const result = keys.assign('redo', 0, 'Mod+Shift+Z');

      expect(result.changed).toBe(false);
      expect(keys.isChanged('redo')).toBe(false);
      expect(events).toHaveLength(1);
    });

    it('moves a key from the command that has it, and says which one', () => {
      const keys = create();

      const result = keys.assign('parse', 0, 'Mod+D');

      expect(result.movedFrom?.id).toBe('duplicate');
      expect(result.movedFrom?.label).toBe('Duplicate');
      expect(keys.keysOf('parse')).toEqual(['Mod+D']);
      expect(keys.keysOf('duplicate')).toEqual([]);
      expect(stored()).toEqual({ parse: ['Mod+D'], duplicate: [] });
    });

    it('leaves the other key of the command it takes from', () => {
      const keys = create();

      const result = keys.assign('parse', 0, 'Mod+Shift+Z');

      expect(result.movedFrom?.id).toBe('redo');
      expect(keys.keysOf('redo')).toEqual(['Mod+Y']);
    });

    it('does not count the same keys written in another order as a different key', () => {
      const keys = create();

      keys.assign('parse', 0, 'Shift+Mod+Z');

      expect(keys.keysOf('redo')).toEqual(['Mod+Y']);
    });

    it('takes the move back with the keys it returned', () => {
      const keys = create();
      const result = keys.assign('parse', 0, 'Mod+D');

      keys.restore(result.before);

      expect(keys.keysOf('parse')).toEqual(['Mod+Shift+Enter']);
      expect(keys.keysOf('duplicate')).toEqual(['Mod+D']);
      expect(keys.anyChanged).toBe(false);
      expect(localStorage.getItem(SHORTCUT_KEYS_STORAGE_KEY)).toBeNull();
    });

    it('takes one shortcut away, and all of them: the command then has none', () => {
      const keys = create();

      keys.remove('redo', 'Mod+Y');
      expect(keys.keysOf('redo')).toEqual(['Mod+Shift+Z']);

      keys.remove('redo', 'Mod+Shift+Z');
      expect(keys.keysOf('redo')).toEqual([]);
      expect(stored()).toEqual({ redo: [] });
    });
  });

  describe('resetting', () => {
    it('gives one command its default, and leaves the others', () => {
      const keys = create();
      keys.assign('parse', 0, 'Mod+P');
      keys.assign('duplicate', 0, 'Mod+K');

      keys.reset('parse');

      expect(keys.keysOf('parse')).toEqual(['Mod+Shift+Enter']);
      expect(keys.keysOf('duplicate')).toEqual(['Mod+K']);
    });

    it('resets the command by the id of its twin in the editor as well', () => {
      const keys = create();
      keys.assign('undo', 0, 'Mod+J');

      keys.reset('undo-in-editor');

      expect(keys.keysOf('undo')).toEqual(['Mod+Z']);
    });

    it('gives all commands their defaults, and the undo of that brings the changes back', () => {
      const keys = create();
      keys.assign('parse', 0, 'Mod+P');
      keys.assign('parse', 'add', 'Mod+O');
      keys.assign('duplicate', 0, 'Mod+K');

      const before = keys.resetAll();

      expect(keys.anyChanged).toBe(false);
      expect(keys.keysOf('parse')).toEqual(['Mod+Shift+Enter']);
      expect(localStorage.getItem(SHORTCUT_KEYS_STORAGE_KEY)).toBeNull();

      keys.restore(before);

      expect(keys.keysOf('parse')).toEqual(['Mod+P', 'Mod+O']);
      expect(keys.keysOf('duplicate')).toEqual(['Mod+K']);
    });

    it('takes back a reset of one command', () => {
      const keys = create();
      keys.assign('parse', 0, 'Mod+P');

      const before = keys.reset('parse');
      keys.restore(before);

      expect(keys.keysOf('parse')).toEqual(['Mod+P']);
    });
  });

  it('tells a reader when the keys of a command change, and only then', () => {
    const keys = create();
    const seen: (readonly string[])[] = [];
    keys.keys$('execute').subscribe(value => seen.push(value));

    keys.assign('parse', 0, 'Mod+P');
    keys.assign('execute', 0, 'Mod+E');

    expect(seen).toEqual([['Mod+Enter'], ['Mod+E']]);
  });

  it('keeps the changes of this run when the storage cannot be written', () => {
    const keys = create();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });

    keys.assign('parse', 0, 'Mod+P');

    expect(keys.keysOf('parse')).toEqual(['Mod+P']);
  });
});

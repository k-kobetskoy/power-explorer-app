/** Where a shortcut works: the builder (tree and form), the tree itself, the editor, or everywhere. */
export type ShortcutPane = 'builder' | 'tree' | 'editor' | 'any';

export interface ShortcutDefinition {
  id: string;
  /** Written as `Mod+Shift+Z`. Mod is Ctrl, or Cmd on macOS. The first key is the one the hints show. */
  keys: string[];
  /** The default keys of the desktop app on macOS, when they differ */
  macKeys?: string[];
  /** The default keys of the extension, when the browser keeps the ones above */
  extensionKeys?: string[];
  pane: ShortcutPane;
  label: string;
  /** The shortcut shows no hint, because its effect is plain to see. */
  silent?: boolean;
  /** In a text field with text the query does not have yet, the key is left to the browser (it erases that text). */
  yieldsToTypedText?: boolean;
  /** Settings lists the row, and the user can change its keys. The group is the heading it is listed under. */
  editable?: { group: 'Query' | 'History' | 'Tree' | 'Tabs' | 'General' };
  /** The row is the twin of another row on another pane (the editor): it has the keys of that row, whatever they are. */
  mirrors?: string;
}

/**
 * The one place that says which keys do what by default. The user's changes are kept by ShortcutKeysService, and the
 * document handler, the CodeMirror keymap, the tooltips and the hint text read the keys from there. The code behind each
 * id lives in ShortcutRegistryService.
 */
export const SHORTCUT_TABLE: readonly ShortcutDefinition[] = [
  { id: 'execute', keys: ['Mod+Enter'], pane: 'builder', label: 'Execute', editable: { group: 'Query' } },
  { id: 'parse', keys: ['Mod+Shift+Enter'], pane: 'builder', label: 'Parse', editable: { group: 'Query' } },
  { id: 'execute-in-editor', keys: ['Mod+Enter'], pane: 'editor', label: 'Execute', mirrors: 'execute' },
  { id: 'parse-in-editor', keys: ['Mod+Shift+Enter'], pane: 'editor', label: 'Parse', mirrors: 'parse' },
  // The browser keeps Ctrl+O, so the extension has a key of its own
  { id: 'open', keys: ['Mod+O'], extensionKeys: ['Alt+O'], pane: 'any', label: 'Open view', silent: true, editable: { group: 'Query' } },
  { id: 'open-saved', keys: ['Mod+Shift+O'], extensionKeys: ['Alt+Shift+O'], pane: 'any', label: 'Open saved query', silent: true, editable: { group: 'Query' } },
  { id: 'save', keys: ['Mod+S'], pane: 'any', label: 'Save query', silent: true, editable: { group: 'Query' } },
  { id: 'undo', keys: ['Mod+Z'], pane: 'builder', label: 'Undo', yieldsToTypedText: true, editable: { group: 'History' } },
  { id: 'redo', keys: ['Mod+Y', 'Mod+Shift+Z'], pane: 'builder', label: 'Redo', yieldsToTypedText: true, editable: { group: 'History' } },
  { id: 'undo-in-editor', keys: ['Mod+Z'], pane: 'editor', label: 'Undo in builder', mirrors: 'undo' },
  { id: 'redo-in-editor', keys: ['Mod+Y', 'Mod+Shift+Z'], pane: 'editor', label: 'Redo in builder', mirrors: 'redo' },
  { id: 'toggle-off', keys: ['Mod+/'], pane: 'builder', label: 'Turn off', editable: { group: 'Tree' } },
  { id: 'duplicate', keys: ['Mod+D'], pane: 'tree', label: 'Duplicate', editable: { group: 'Tree' } },
  { id: 'move-up', keys: ['Alt+ArrowUp'], pane: 'tree', label: 'Move up', editable: { group: 'Tree' } },
  { id: 'move-down', keys: ['Alt+ArrowDown'], pane: 'tree', label: 'Move down', editable: { group: 'Tree' } },
  { id: 'delete-node', keys: ['Delete'], pane: 'tree', label: 'Delete', editable: { group: 'Tree' } },
  // No handler: the keys are left to the browser, whose cut, copy and paste events the tree takes
  { id: 'cut-node', keys: ['Mod+X'], pane: 'tree', label: 'Cut' },
  { id: 'copy-node', keys: ['Mod+C'], pane: 'tree', label: 'Copy' },
  { id: 'paste-node', keys: ['Mod+V'], pane: 'tree', label: 'Paste' },
  { id: 'tree-next', keys: ['ArrowDown'], pane: 'tree', label: 'Next node', silent: true },
  { id: 'tree-previous', keys: ['ArrowUp'], pane: 'tree', label: 'Previous node', silent: true },
  { id: 'tree-first', keys: ['Home'], pane: 'tree', label: 'First node', silent: true },
  { id: 'tree-last', keys: ['End'], pane: 'tree', label: 'Last node', silent: true },
  { id: 'tree-right', keys: ['ArrowRight'], pane: 'tree', label: 'Expand or go to the first child', silent: true },
  { id: 'tree-left', keys: ['ArrowLeft'], pane: 'tree', label: 'Collapse or go to the parent', silent: true },
  { id: 'tree-to-form', keys: ['Enter'], pane: 'tree', label: 'Go to the form', silent: true },
  { id: 'tree-row-menu', keys: ['Shift+F10', 'ContextMenu'], pane: 'tree', label: 'Row menu', silent: true },
  { id: 'form-to-tree', keys: ['Escape'], pane: 'builder', label: 'Back to the tree', silent: true },
  { id: 'new-tab', keys: ['Mod+T'], extensionKeys: ['Alt+T'], pane: 'any', label: 'New tab', silent: true, editable: { group: 'Tabs' } },
  { id: 'close-tab', keys: ['Mod+W'], extensionKeys: ['Alt+W'], pane: 'any', label: 'Close tab', silent: true, editable: { group: 'Tabs' } },
  // The browser keeps Ctrl+Shift+T, so the extension has no key of its own
  { id: 'reopen-tab', keys: ['Mod+Shift+T'], extensionKeys: [], pane: 'any', label: 'Reopen closed tab', silent: true, editable: { group: 'Tabs' } },
  // Cmd+Tab belongs to macOS
  { id: 'next-tab', keys: ['Mod+Tab'], macKeys: ['Mod+Alt+ArrowRight'], extensionKeys: ['Alt+PageDown'], pane: 'any', label: 'Next tab', silent: true, editable: { group: 'Tabs' } },
  { id: 'previous-tab', keys: ['Mod+Shift+Tab'], macKeys: ['Mod+Alt+ArrowLeft'], extensionKeys: ['Alt+PageUp'], pane: 'any', label: 'Previous tab', silent: true, editable: { group: 'Tabs' } },
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((place): ShortcutDefinition =>
    ({ id: `tab-${place}`, keys: [`Mod+${place}`], extensionKeys: [`Alt+${place}`], pane: 'any', label: `Tab ${place}`, silent: true })),
  { id: 'tab-last', keys: ['Mod+9'], extensionKeys: ['Alt+9'], pane: 'any', label: 'Last tab', silent: true },
  { id: 'metadata', keys: ['Mod+I'], pane: 'builder', label: 'Metadata', silent: true, editable: { group: 'General' } },
  // Also with no environment: the dialog then offers to choose one
  { id: 'list-filter', keys: ['Mod+L'], extensionKeys: ['Alt+Shift+L'], pane: 'any', label: 'Filter lists', silent: true, editable: { group: 'General' } },
  { id: 'open-settings', keys: ['Mod+,'], pane: 'any', label: 'Settings', silent: true, editable: { group: 'General' } },
  // Only while the result is on screen; a second press is left to the browser
  { id: 'filter-rows', keys: ['Mod+F'], pane: 'any', label: 'Filter result rows', silent: true, editable: { group: 'General' } }
];

/** What decides the default keys of a row */
export interface KeyHost {
  isMac: boolean;
  /** The extension: the app is a page of the browser */
  inBrowser?: boolean;
}

export function defaultKeys(row: ShortcutDefinition, { isMac, inBrowser }: KeyHost): string[] {
  if (inBrowser) return row.extensionKeys ?? row.keys;
  return (isMac && row.macKeys) || row.keys;
}

export function shortcutById(id: string): ShortcutDefinition {
  const found = SHORTCUT_TABLE.find(shortcut => shortcut.id === id);
  if (!found) throw new Error(`Unknown shortcut: ${id}`);
  return found;
}

interface ParsedKeys {
  mod: boolean;
  shift: boolean;
  alt: boolean;
  /** One character in lower case, or a named key such as `ArrowUp`. */
  key: string;
}

export function parseKeys(keys: string): ParsedKeys {
  const parts = keys.split('+');
  // The key itself can be "+", which leaves an empty part at the end
  const key = keys.endsWith('++') ? '+' : parts[parts.length - 1];
  const modifiers = new Set(parts.slice(0, -1));
  return {
    mod: modifiers.has('Mod'),
    shift: modifiers.has('Shift'),
    alt: modifiers.has('Alt'),
    key: key.length === 1 ? key.toLowerCase() : key
  };
}

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const LATIN_LETTER = /^[a-z]$/i;

function sameKey(wanted: string, event: KeyEventLike): boolean {
  if (wanted === 'Space') return event.key === ' ';
  if (wanted.length === 1 && LATIN_LETTER.test(wanted)) {
    // A letter matches as typed when the layout is Latin, and by its place on the keyboard when it is not
    return LATIN_LETTER.test(event.key) ? event.key.toLowerCase() === wanted : event.code === `Key${wanted.toUpperCase()}`;
  }
  if (/^\d$/.test(wanted)) {
    // By place too: Option+1 on macOS and the top row of some layouts type another character.
    // Alt with the numpad types a character on Windows.
    return event.code === `Digit${wanted}` || (event.key === wanted && !(event.altKey && event.code.startsWith('Numpad')));
  }
  return event.key.toLowerCase() === wanted.toLowerCase();
}

export function matchesKeys(keys: string, event: KeyEventLike, isMac: boolean): boolean {
  const wanted = parseKeys(keys);
  const modPressed = isMac ? event.metaKey : event.ctrlKey;
  const otherPressed = isMac ? event.ctrlKey : event.metaKey;
  return modPressed === wanted.mod
    && !otherPressed
    && event.shiftKey === wanted.shift
    && event.altKey === wanted.alt
    && sameKey(wanted.key, event);
}

export function matchesShortcut(shortcut: ShortcutDefinition, event: KeyEventLike, isMac: boolean): boolean {
  return shortcut.keys.some(keys => matchesKeys(keys, event, isMac));
}

/** Keys that Electron or the browser owns: zoom, reload and developer tools. The table never takes them. */
export function isReservedKey(event: KeyEventLike): boolean {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (event.key === 'F5' || event.key === 'F12') return true;
  if (mod && (key === '+' || key === '=' || key === '-' || key === '0')) return true;
  if (mod && !event.shiftKey && !event.altKey && key === 'r') return true;
  return mod && event.shiftKey && key === 'i';
}

/** `Mod+Shift+Z` as people read it: `Ctrl+Shift+Z`, or `Cmd+Shift+Z` on macOS. */
export function keysLabel(keys: string, isMac: boolean): string {
  return keys.replace(/\bMod\b/, isMac ? 'Cmd' : 'Ctrl').replace('ArrowUp', 'Up').replace('ArrowDown', 'Down').replace('ArrowLeft', 'Left').replace('ArrowRight', 'Right').replace('Delete', 'Del').replace('ContextMenu', 'Menu key').replace('Escape', 'Esc');
}

/** The key form CodeMirror reads: `Mod-Shift-z`. */
export function codeMirrorKey(keys: string): string {
  const wanted = parseKeys(keys);
  return [wanted.mod ? 'Mod' : '', wanted.alt ? 'Alt' : '', wanted.shift ? 'Shift' : '', wanted.key].filter(Boolean).join('-');
}

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /mac/i.test(navigator.platform ?? '');
}

/** What a tooltip adds after the name, for example `Undo (Ctrl+Z)`. A command with no key has only its name. */
export function tooltipWithKeys(label: string, keys: readonly string[], isMac = isMacPlatform()): string {
  return keys.length ? `${label} (${keysLabel(keys[0], isMac)})` : label;
}

/** The same two keys, whatever order the modifiers were written in. */
export function sameKeys(first: string, second: string): boolean {
  return JSON.stringify(parseKeys(first)) === JSON.stringify(parseKeys(second));
}

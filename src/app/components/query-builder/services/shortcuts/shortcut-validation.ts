import { EDITOR_KEYMAP } from './editor-keymap';
import { KeyEventLike, KeyHost, SHORTCUT_TABLE, ShortcutDefinition, defaultKeys, isReservedKey, keysLabel, parseKeys, sameKeys } from './shortcut-table';

/** What a new shortcut is judged for: the row it is for, and the host, which decides what Mod is and what is taken. */
export interface KeyContext extends KeyHost {
  row: ShortcutDefinition;
}

export type KeyJudgement =
  /** Only modifiers are down: the next key completes the shortcut. `typed` is what to show meanwhile. */
  | { status: 'waiting'; typed: string }
  | { status: 'refused'; message: string }
  | { status: 'accepted'; keys: string };

/** Keys that are not a key of a shortcut yet, or never: the browser reports them as the press of a key. */
const NOT_A_KEY = ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead', 'Unidentified', 'Process', 'CapsLock'];

const MODIFIERS = ['Mod', 'Alt', 'Shift'];
const LATIN_LETTER = /^[a-z]$/i;
const FUNCTION_KEY = /^F([1-9]|1[0-2])$/;
const CLIPBOARD: Record<string, string> = { c: 'copies text', v: 'pastes text', x: 'cuts text', a: 'selects all text' };

/** What a press of keys means as a shortcut: accepted, refused with the reason, or not complete yet. */
export function judgeKeyPress(event: KeyEventLike, context: KeyContext): KeyJudgement {
  if (NOT_A_KEY.includes(event.key)) {
    return { status: 'waiting', typed: typedModifiers(event, context.isMac) };
  }
  if (context.isMac && event.ctrlKey) {
    return { status: 'refused', message: 'Use Cmd instead of Ctrl.' };
  }
  if (!context.isMac && event.metaKey) {
    return { status: 'refused', message: 'Use Ctrl instead of the Windows key.' };
  }

  const keys = keysOfPress(event, context.isMac);
  const message = refusalOf(keys, context);
  return message ? { status: 'refused', message } : { status: 'accepted', keys };
}

/**
 * Why the keys cannot be a shortcut of the row, or null when they can. A key that is taken by another command is
 * not a reason: moving it is the user's call, and the service does it.
 */
export function refusalOf(keys: string, context: KeyContext): string | null {
  // What the row has by default always stands: Execute may go back to Ctrl+Enter, which the editor also knows
  if (defaultKeys(context.row, context).some(own => sameKeys(own, keys))) {
    return null;
  }

  const wanted = parseKeys(keys);
  const label = keysLabel(keys, context.isMac);

  if (isReservedKey(eventOfKeys(keys, context.isMac))) {
    return `${label} is kept by the window: reload, zoom and developer tools.`;
  }

  const fixed = SHORTCUT_TABLE.find(row => !row.editable && !row.mirrors && defaultKeys(row, context).some(own => sameKeys(own, keys)));
  if (fixed) {
    return `${label} is used for "${fixed.label}" and cannot be changed.`;
  }

  if (wanted.mod && !wanted.alt && !wanted.shift && CLIPBOARD[wanted.key]) {
    return `${label} ${CLIPBOARD[wanted.key]}.`;
  }
  if (isBrowserKey(wanted, context.inBrowser)) {
    return `${label} is kept by the browser.`;
  }

  if (!wanted.mod && !wanted.alt) {
    if (wanted.key === 'Delete' || wanted.key === 'Insert') {
      return context.row.pane === 'tree' && !wanted.shift ? null : `${wanted.key} edits text in the form and the editor.`;
    }
    if (!FUNCTION_KEY.test(wanted.key)) {
      return `Add ${context.isMac ? 'Cmd' : 'Ctrl'} or Alt: a letter alone would type text.`;
    }
  }

  if (worksInEditor(context.row) && editorOwns(wanted, context.isMac) && !isOverriddenInEditor(keys)) {
    return `${label} is used by the XML editor.`;
  }
  return null;
}

/** The row has a twin in the editor, or works everywhere: its key is read there too. */
export function worksInEditor(row: ShortcutDefinition): boolean {
  return row.pane === 'any' || row.pane === 'editor' || SHORTCUT_TABLE.some(other => other.mirrors === row.id && other.pane === 'editor');
}

/** A stored value is read back only when it is written as the table writes keys: `Mod+Shift+Z`, or `Mod++` for the plus key. */
export function isWellFormedKeys(keys: unknown): keys is string {
  if (typeof keys !== 'string' || keys.length === 0 || keys.length > 30) {
    return false;
  }
  const plusKey = keys === '+' || keys.endsWith('++');
  const key = plusKey ? '+' : keys.slice(keys.lastIndexOf('+') + 1);
  const prefix = plusKey ? keys.slice(0, -1) : keys.slice(0, keys.length - key.length);
  const modifiers = prefix ? prefix.slice(0, -1).split('+') : [];
  return key.length > 0 && !/\s/.test(key) && !MODIFIERS.includes(key)
    && new Set(modifiers).size === modifiers.length && modifiers.every(modifier => MODIFIERS.includes(modifier));
}

/** The modifiers that are held now, written as the start of a shortcut. Empty when none is held. */
export function typedModifiers(event: KeyEventLike, isMac: boolean): string {
  const pressed = [event.ctrlKey && 'Ctrl', event.metaKey && (isMac ? 'Cmd' : 'Win'), event.altKey && 'Alt', event.shiftKey && 'Shift'].filter(Boolean);
  return pressed.length ? `${pressed.join('+')}+…` : '';
}

/** The keys of a press, the way the table writes them. */
function keysOfPress(event: KeyEventLike, isMac: boolean): string {
  const mod = isMac ? event.metaKey : event.ctrlKey;
  return [mod && 'Mod', event.altKey && 'Alt', event.shiftKey && 'Shift', nameOfKey(event)].filter(Boolean).join('+');
}

function nameOfKey(event: KeyEventLike): string {
  if (event.key === ' ') {
    return 'Space';
  }
  if (LATIN_LETTER.test(event.key)) {
    return event.key.toUpperCase();
  }
  // Another layout: the place of the key on the keyboard names it, as the table matches it
  if (event.altKey && /^Digit\d$/.test(event.code)) {
    return event.code.slice(5);
  }
  return event.key.length === 1 && /^Key[A-Z]$/.test(event.code) ? event.code.slice(3) : event.key;
}

function eventOfKeys(keys: string, isMac: boolean): KeyEventLike {
  const wanted = parseKeys(keys);
  return {
    key: wanted.key === 'Space' ? ' ' : wanted.key,
    code: '',
    ctrlKey: wanted.mod && !isMac,
    metaKey: wanted.mod && isMac,
    shiftKey: wanted.shift,
    altKey: wanted.alt
  };
}

/** Alt+F4 closes the window everywhere. A browser also keeps its keys for tabs, windows and the address bar. */
function isBrowserKey(wanted: ReturnType<typeof parseKeys>, inBrowser: boolean | undefined): boolean {
  if (wanted.alt && !wanted.mod) {
    return !wanted.shift && wanted.key === 'F4';
  }
  if (!inBrowser || !wanted.mod || wanted.alt) {
    return false;
  }
  if (['n', 't', 'w', 'Tab', 'PageUp', 'PageDown'].includes(wanted.key)) {
    return true;
  }
  return !wanted.shift && (wanted.key === 'l' || /^[1-9]$/.test(wanted.key));
}

/** The keys the builder already takes from the editor for its twins (Undo, Redo, Execute, Parse). */
function isOverriddenInEditor(keys: string): boolean {
  return SHORTCUT_TABLE.some(row => row.pane === 'editor' && row.keys.some(own => sameKeys(own, keys)));
}

const editorKeysByPlatform = new Map<boolean, Set<string>>();

function slot(wanted: ReturnType<typeof parseKeys>): string {
  return `${wanted.mod ? 'M' : ''}${wanted.alt ? 'A' : ''}${wanted.shift ? 'S' : ''}:${wanted.key}`;
}

function editorOwns(wanted: ReturnType<typeof parseKeys>, isMac: boolean): boolean {
  let owned = editorKeysByPlatform.get(isMac);
  if (!owned) {
    owned = new Set(EDITOR_KEYMAP.flatMap(binding => editorKeysOf(binding, isMac)));
    editorKeysByPlatform.set(isMac, owned);
  }
  return owned.has(slot(wanted));
}

/** The keys of one CodeMirror binding that a shortcut could meet: with Ctrl, Cmd or Alt, or a function key. */
function editorKeysOf(binding: { key?: string; mac?: string; win?: string; linux?: string }, isMac: boolean): string[] {
  const specs = isMac ? [binding.mac ?? binding.key] : [binding.key, binding.win, binding.linux];
  const found: string[] = [];

  for (const spec of specs) {
    if (!spec) continue;
    const parts = spec.split('-');
    const name = parts.pop()!;
    const wanted = { mod: false, alt: false, shift: false, key: name.length === 1 ? name.toLowerCase() : name };
    let reachable = true;

    for (const modifier of parts) {
      switch (modifier) {
        case 'Mod': wanted.mod = true; break;
        // A real Ctrl is the shortcut Ctrl except on macOS, where shortcuts do not use it
        case 'Ctrl': case 'Control': if (isMac) reachable = false; else wanted.mod = true; break;
        case 'Meta': case 'Cmd': if (isMac) wanted.mod = true; else reachable = false; break;
        case 'Alt': case 'Option': wanted.alt = true; break;
        case 'Shift': wanted.shift = true; break;
      }
    }
    if (reachable && (wanted.mod || wanted.alt || /^F\d+$/.test(wanted.key))) {
      found.push(slot(wanted));
    }
  }
  return found;
}

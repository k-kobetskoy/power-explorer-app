import { KeyBinding } from '@codemirror/view';
import { defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands';
import { completionKeymap } from '@codemirror/autocomplete';
import { searchKeymap } from '@codemirror/search';

/**
 * The keys of the XML editor that are not ours. The editor loads exactly these, and the check of a new shortcut reads
 * them too, so the two cannot differ. (closeBrackets() adds a Backspace binding of its own: a plain key, which no
 * shortcut can take anyway.)
 */
export const EDITOR_KEYMAP: readonly KeyBinding[] = [
  ...defaultKeymap,
  ...searchKeymap,
  ...historyKeymap,
  ...completionKeymap,
  indentWithTab
];

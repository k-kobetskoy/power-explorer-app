/** What decides whether Execute can run. */
export interface ExecuteState {
  isValid: boolean;
  skipValidation: boolean;
  hasEntity: boolean;
  source: string;
  editorText: string;
  /** The editor holds text that is not in the query tree. */
  unparsedEdits?: boolean;
}

/** The errors of one node, as the hint lists them. */
export interface HintGroup {
  /** The kind of the node: Entity, Attribute, Condition. The query as a whole is Query. */
  type: string;
  /** What the tree shows for the node. */
  text: string;
  errors: string[];
}

export interface ExecuteHint {
  title: string | null;
  groups: HintGroup[];
  /** The errors left out of the list. They are marked in the tree. */
  more: number;
  /** Why Execute is off when there is no error to list. */
  note: string | null;
  /** Shown above the rest when the editor text is not in the tree: the errors listed belong to the tree. */
  unparsed: { title: string; body: string } | null;
  /** The same as plain text, for the screen reader. */
  description: string;
}

export const MAX_LISTED_ERRORS = 5;

export const WAITING_NOTE = 'Waiting for the environment to check the names in the query.';
export const NO_ENTITY_NOTE = 'Add an entity to run the query.';
export const EMPTY_EDITOR_NOTE = 'The XML editor is empty. Enter a query to run it.';
export const UNPARSED_TITLE = 'The XML editor has unparsed edits';
export const UNPARSED_BODY = 'Press Parse to load them into the query tree.';

/** The query is not valid and no error says why: the names are still being checked. */
export function isStillChecking(isValid: boolean, errorCount: number): boolean {
  return !isValid && errorCount === 0;
}

export function countErrors(groups: HintGroup[]): number {
  return groups.reduce((sum, group) => sum + group.errors.length, 0);
}

/**
 * Execute runs when the query is valid. With "Skip validation" on it runs whatever the validation says (Dataverse
 * is then the one to check), but still needs an entity to run, or, when it runs the editor text, some text.
 */
export function canRun(state: ExecuteState): boolean {
  if (!state.skipValidation) {
    return state.isValid;
  }
  return state.source === 'editor' ? !!state.editorText.trim() : state.hasEntity;
}

/** Why Execute is off, or null when it is on. */
export function buildHint(state: ExecuteState, groups: HintGroup[]): ExecuteHint | null {
  if (canRun(state)) {
    return null;
  }

  // With the editor text as the query, the tree is not what runs
  const unparsed = state.unparsedEdits && !(state.skipValidation && state.source === 'editor')
    ? { title: UNPARSED_TITLE, body: UNPARSED_BODY }
    : null;

  if (state.skipValidation) {
    return plain(state.source === 'editor' ? EMPTY_EDITOR_NOTE : NO_ENTITY_NOTE, unparsed);
  }

  const total = countErrors(groups);
  if (isStillChecking(state.isValid, total)) {
    return plain(WAITING_NOTE, unparsed);
  }

  const noun = total === 1 ? 'error' : 'errors';
  const title = unparsed ? `Or fix ${total} ${noun} in the current tree` : `Fix ${total} ${noun} to run the query`;
  const listed = limit(groups, MAX_LISTED_ERRORS);
  const more = total - MAX_LISTED_ERRORS;
  const lines = listed.map(group => `${label(group)}: ${group.errors.join(' ')}`);
  // An error text ends with a full stop already
  const sentences = [title, ...lines, ...(more > 0 ? [`${more} more, marked with ! in the tree`] : [])].map(text => text.replace(/\.+$/, ''));

  return {
    title,
    groups: listed,
    more: Math.max(more, 0),
    note: null,
    unparsed,
    description: [...(unparsed ? [`${unparsed.title}. ${unparsed.body}`] : []), sentences.join('. ')].join(' ')
  };
}

/** The text of the node line: the kind, and what the tree shows when that is more than the kind. */
export function label(group: HintGroup): string {
  return group.text && group.text !== group.type ? `${group.type} ${group.text}` : group.type;
}

function plain(note: string, unparsed: ExecuteHint['unparsed'] = null): ExecuteHint {
  return { title: null, groups: [], more: 0, note, unparsed, description: unparsed ? `${unparsed.title}. ${unparsed.body} ${note}` : note };
}

/** The first errors, at most `count`, with the groups they belong to. */
function limit(groups: HintGroup[], count: number): HintGroup[] {
  const listed: HintGroup[] = [];
  let left = count;

  for (const group of groups) {
    if (left === 0) break;
    const errors = group.errors.slice(0, left);
    listed.push({ ...group, errors });
    left -= errors.length;
  }

  return listed;
}

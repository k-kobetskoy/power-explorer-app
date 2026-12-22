/** Suspected bugs that several cases show. */

export const STALE_SELECTION = 'Undo selects the node that was selected at the last change of the query, not the one selected before the action: '
  + 'a selection alone does not update the snapshot of the history.';

export const REDO_SELECTION = 'Redo selects a node by the rule of the history (the first that comes back or changes, or the one before a gone node), '
  + 'not the node the action had selected.';

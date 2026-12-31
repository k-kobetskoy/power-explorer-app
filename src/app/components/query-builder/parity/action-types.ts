/**
 * The shape of the action cases: what the user means to do, on which node, and what must come out. Nothing here
 * knows the query model or the markup, so the cases can be run against any implementation of the builder.
 */
import { Expectation, NodePath } from './case-types';

/** A field of a node form, named after the FetchXML attribute it writes. `role` is Group by or an aggregate function. */
export type Field =
  | 'top' | 'count' | 'page' | 'paging-cookie' | 'datasource' | 'distinct' | 'aggregate'
  | 'returntotalrecordcount' | 'latematerialize' | 'useraworderby'
  | 'name' | 'alias' | 'from' | 'to' | 'link-type' | 'intersect' | 'visible'
  | 'role' | 'dategrouping' | 'usertimezone'
  | 'type' | 'hint' | 'isquickfindfields' | 'overridequickfindrecordlimitenabled' | 'overridequickfindrecordlimitdisabled'
  | 'attribute' | 'entityname' | 'descending' | 'operator' | 'value' | 'valueof' | 'text';

/** Where a command is given: the form of the node, its row in the tree, or a key in the tree. */
export type Via = 'form' | 'row';

export type Action =
  // The structure of the query
  | { add: string; to: NodePath }
  | { addAnother: NodePath; via?: Via }
  | { remove: NodePath; via: Via | 'delete-key' }
  | { duplicate: NodePath }
  | { move: NodePath; by: -1 | 1 }
  | { turnOff: NodePath; via?: Via }
  | { turnOn: NodePath; via?: Via }
  | { parse: string }
  | { reset: true }
  | { undo: true }
  | { redo: true }
  // The view of the tree only
  | { select: NodePath }
  | { toggle: NodePath }
  | { expandAll: true }
  | { collapseAll: true }
  /** Presses a key in the tree. */
  | { treeKey: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' }
  // The form of a node, which the action selects first
  /** Replaces the text of the field letter by letter, then leaves the field, or presses Enter in it. */
  | { write: Field; on: NodePath; text: string; emptyFirst?: true; enter?: true }
  /** Picks an option of a list. An empty `option` is the default item, which takes the attribute out of the query. */
  | { pick: Field; on: NodePath; option: string }
  /** Clicks a checkbox. */
  | { check: Field; on: NodePath }
  /** The clear button of a field. */
  | { clear: Field; on: NodePath }
  | { compareWith: 'value' | 'column'; on: NodePath }
  | { addValues: string; on: NodePath }
  | { pasteValues: string; on: NodePath }
  | { removeValue: number; on: NodePath }
  | { removeAllValues: true; on: NodePath }
  | { removeExtraValues: true; on: NodePath }
  /** Checks or unchecks a choice of In and Not In. */
  | { toggleOption: string; on: NodePath }
  /** One of the two values of Between and the like; the user stays in the pair. */
  | { writeFirst: string; on: NodePath }
  | { writeSecond: string; on: NodePath }
  | { pastePair: string; on: NodePath }
  /** Leaves the pair of Between. */
  | { leavePair: true; on: NodePath }
  /** Empties the first value of the pair and leaves the pair. */
  | { emptyPair: true; on: NodePath }
  | { pickRelation: string; on: NodePath }
  /** Switches what the Entity list of a link offers. */
  | { listEntities: 'all' | 'relationships'; on: NodePath }
  | { addTargetLink: true; on: NodePath }
  | { restoreRelation: true; on: NodePath }
  | { useSuggestedAlias: true; on: NodePath }
  // What only a field can do: the speed of the user and staying in the field
  /** Types the text, and leaves the field right after the last letter, before the app has reacted to it. */
  | { writeAndLeaveAtOnce: Field; on: NodePath; text: string }
  /** Puts the whole text in at once, and before the app reacts clicks Undo or presses the key of Parse. */
  | { writeThen: 'undo' | 'parse-key'; field: Field; on: NodePath; text: string }
  /** Picks two options one after another without leaving the list. */
  | { pickTwo: Field; on: NodePath; options: [string, string] };

export interface State {
  /** Without line breaks and indent. */
  xml: string;
  /** The selected node. */
  selected: NodePath;
  /** The nodes the user sees closed. Absent when all are open. */
  collapsed?: NodePath[];
}

/** What the checks say after an action. */
export type ActionVerdicts = Required<Pick<Expectation, 'canExecute' | 'errors' | 'checking' | 'requests'>> & {
  /** Each time Execute turned on (`true`) or off since the action. */
  executableChanges: boolean[];
};

/** A state that Undo or Redo goes to. A path alone stands for the XML of the state before or after the action. */
export type Step = NodePath | State;

export interface ActionCase {
  name: string;
  /** The query the case starts from, loaded with Parse. */
  xml: string;
  /** Actions that bring the builder to where the case starts. */
  before?: Action[];
  action: Action;
  expected: State;
  /**
   * The states Undo goes through, one press each, the last one has the XML from before the action. Empty: not a step.
   * Absent for Undo and Redo themselves, which move in the history.
   */
  undo?: Step[];
  /** The states Redo goes through. Default: one press to `expected`. */
  redo?: Step[];
  /**
   * `D1` to `D11` are changes the new model makes on purpose (design note of PER-236, section 8): a case shows
   * the new behaviour where the change is already made. Any other text describes a suspected bug.
   */
  quirk?: string;
}

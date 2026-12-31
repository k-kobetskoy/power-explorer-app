/**
 * Undo, Redo and reset of the query. A step is one action with the query, the selection and the closed nodes right
 * before and right after it: Undo goes back to the first, Redo to the second.
 * Typing in one field is one step, also with what the field writes on Enter, on a pick or when it is left.
 */
import { BuilderState } from '../core/command';
import { ModelNode } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { revealed } from '../core/view-commands';
import { nodeByPath, selectionPathIn } from '../services/selection-path';

/** Most steps that can be undone. */
export const HISTORY_LIMIT = 100;

type Snapshot = Pick<BuilderState, 'tree' | 'selectedId' | 'collapsedIds'>;

interface Step {
  before: Snapshot;
  after: Snapshot;
}

/** Where a command comes from: it decides whether its change joins the step before it. */
export interface ChangeOrigin {
  /** The DOM event that was being handled when the command was sent. */
  event?: Event;
  /** Sent by the form of a node, not by a button or a key that changes the structure. */
  fromForm: boolean;
  /** Written by a form when it is left. It joins the step before it. */
  onLeave?: boolean;
}

interface TypingSession {
  field: EventTarget;
  /** The event of the first write that was not typing. Only more writes of that event still join. */
  closedBy?: Event | true;
}

export class QueryHistory {
  private undoSteps: Step[] = [];
  private redoSteps: Step[] = [];
  private session: TypingSession | null = null;
  private lastEvent: Event | undefined;

  get canUndo(): boolean {
    return this.undoSteps.length > 0;
  }

  get canRedo(): boolean {
    return this.redoSteps.length > 0;
  }

  /** Call for each command that was carried out, also one that changed nothing. */
  record(before: BuilderState, after: BuilderState, { event: current, fromForm, onLeave }: ChangeOrigin): void {
    // A test runner runs code inside a message of its window: that is not an action of the user
    const event = current?.target instanceof Node ? current : undefined;
    const typedIn = typedField(event);
    const changed = after.tree !== before.tree;

    if (changed && !sameQuery(before.tree, after.tree)) {
      const joined = onLeave ? this.canUndo : this.joins(typedIn, event, fromForm);
      if (joined) this.extend(after);
      else this.push(before, after);
      this.redoSteps = [];
      this.lastEvent = event;
    }

    if (typedIn) {
      if (changed) this.session = { field: typedIn };
    } else if (!fromForm) {
      if (changed) this.session = null;
    } else if (this.session) {
      this.session.closedBy ??= event ?? true;
    }
  }

  /** Forgets the steps: the query as it is now is the first one. */
  clear(): void {
    this.undoSteps = [];
    this.redoSteps = [];
  }

  /** The focus left the field: what is typed there next is a new step. */
  leave(field: EventTarget | null): void {
    if (this.session?.field === field) this.session = null;
  }

  /** The state one step back, or null when there is none. */
  undo(current: BuilderState): BuilderState | null {
    this.endSession();
    const step = this.undoSteps.pop();
    if (!step) return null;

    // Redo brings a node back open or closed as the user has it now
    step.after = { ...step.after, collapsedIds: current.collapsedIds };
    this.redoSteps.push(step);
    return this.restore(current, step.before);
  }

  redo(current: BuilderState): BuilderState | null {
    this.endSession();
    const step = this.redoSteps.pop();
    if (!step) return null;

    step.before = { ...step.before, collapsedIds: current.collapsedIds };
    this.undoSteps.push(step);
    return this.restore(current, step.after);
  }

  /** The query as it starts, as one step. Null when the query already is so. */
  reset(current: BuilderState, initial: BuilderState): BuilderState | null {
    this.endSession();
    if (sameQuery(initial.tree, current.tree)) return null;

    const next = this.restore(current, initial);
    this.push(current, next);
    this.redoSteps = [];
    return next;
  }

  /** A query read from text takes the place of this one. The selection stays on the same path. */
  replace(current: BuilderState, tree: ModelNode): BuilderState {
    const path = selectionPathIn(current.tree, current.selectedId);
    const next: BuilderState = { tree, selectedId: nodeByPath(tree, path).id, collapsedIds: new Set(), epoch: current.epoch + 1 };

    if (!sameQuery(current.tree, tree)) {
      this.push(current, next);
      this.redoSteps = [];
    }
    this.endSession();
    return next;
  }

  private joins(typedIn: EventTarget | null, event: Event | undefined, fromForm: boolean): boolean {
    if (event && event === this.lastEvent) return true;
    if (!this.session) return false;

    const { field, closedBy } = this.session;
    if (typedIn) return typedIn === field && !closedBy;
    return fromForm && (!closedBy || closedBy === event);
  }

  private push(before: BuilderState, after: BuilderState): void {
    this.undoSteps.push({ before: snapshotOf(before), after: snapshotOf(after) });
    if (this.undoSteps.length > HISTORY_LIMIT) this.undoSteps.shift();
  }

  /** The last step ends here now: it still starts where it started. */
  private extend(after: BuilderState): void {
    const last = this.undoSteps.at(-1);
    if (last) last.after = snapshotOf(after);
  }

  private endSession(): void {
    this.session = null;
    this.lastEvent = undefined;
  }

  /**
   * A node that is there now stays open or closed; one that comes back is as the snapshot has it. The selected node
   * is always shown.
   */
  private restore(current: BuilderState, target: Snapshot): BuilderState {
    const live = indexOf(current.tree).byId;
    const collapsedIds = new Set(indexOf(target.tree).nodes
      .filter(({ id }) => (live.has(id) ? current : target).collapsedIds.has(id))
      .map(({ id }) => id));
    const next: BuilderState = { tree: target.tree, selectedId: target.selectedId, collapsedIds, epoch: current.epoch + 1 };

    return revealed(next, next.selectedId);
  }
}

function snapshotOf({ tree, selectedId, collapsedIds }: BuilderState): Snapshot {
  return { tree, selectedId, collapsedIds };
}

/** The text field whose typing is being handled. A check box sends `input` too, but nothing is typed into it. */
function typedField(event: Event | undefined): EventTarget | null {
  if (event?.type !== 'input' && event?.type !== 'compositionend') return null;

  const field = event.target;
  const isText = field instanceof HTMLTextAreaElement
    || (field instanceof HTMLInputElement && field.type !== 'checkbox' && field.type !== 'radio');
  return isText ? field : null;
}

/** Whether two trees describe the same query: everything but the ids. */
export function sameQuery(a: ModelNode, b: ModelNode): boolean {
  return a === b || (sameContent(a, b)
    && a.children.length === b.children.length
    && a.children.every((child, index) => sameQuery(child, b.children[index])));
}

function sameContent(a: ModelNode, b: ModelNode): boolean {
  return a.tag === b.tag
    && a.disabled === b.disabled
    && a.attributes.length === b.attributes.length
    && a.attributes.every((attribute, index) => attribute.name === b.attributes[index].name && attribute.value === b.attributes[index].value)
    && (['before', 'after', 'inside'] as const).every(place => {
      const first = a.comments?.[place] ?? [];
      const second = b.comments?.[place] ?? [];
      return first.length === second.length && first.every((comment, index) => comment === second[index]);
    });
}

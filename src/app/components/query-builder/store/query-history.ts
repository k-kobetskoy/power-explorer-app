/**
 * Undo, Redo and reset of the query: earlier trees, each with what was selected and closed at its last change.
 * Typing in one field is one step, also with what the field writes on Enter, on a pick or when it is left.
 */
import { BuilderState } from '../core/command';
import { ModelNode } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { nodeByPath, selectionPathIn } from '../services/selection-path';

/** Most steps that can be undone. */
export const HISTORY_LIMIT = 100;

type Step = Pick<BuilderState, 'tree' | 'selectedId' | 'collapsedIds'>;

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
  private atLastChange: Step;
  private session: TypingSession | null = null;
  private lastEvent: Event | undefined;

  constructor(initial: BuilderState) {
    this.atLastChange = stepOf(initial);
  }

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

    if (changed) {
      if (!sameQuery(before.tree, after.tree)) {
        const joined = onLeave ? this.canUndo : this.joins(typedIn, event, fromForm);
        if (!joined) this.push();
        this.redoSteps = [];
        this.lastEvent = event;
      }
      this.atLastChange = stepOf(after);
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
    this.refresh(current);
    const target = this.undoSteps.pop();
    if (!target) return null;

    this.redoSteps.push(this.atLastChange);
    return this.restore(current, target);
  }

  redo(current: BuilderState): BuilderState | null {
    this.refresh(current);
    const target = this.redoSteps.pop();
    if (!target) return null;

    this.undoSteps.push(this.atLastChange);
    return this.restore(current, target);
  }

  /** The query as it starts, as one step. Null when the query already is so. */
  reset(current: BuilderState, initial: BuilderState): BuilderState | null {
    this.refresh(current);
    if (sameQuery(initial.tree, current.tree)) return null;

    this.push();
    this.redoSteps = [];
    return this.restore(current, initial, initial.selectedId);
  }

  /** A query read from text takes the place of this one. The selection stays on the same path. */
  replace(current: BuilderState, tree: ModelNode): BuilderState {
    const path = selectionPathIn(current.tree, current.selectedId);
    const next: BuilderState = { tree, selectedId: nodeByPath(tree, path).id, collapsedIds: new Set(), epoch: current.epoch + 1 };

    if (!sameQuery(current.tree, tree)) {
      this.push();
      this.redoSteps = [];
    }
    this.atLastChange = stepOf(next);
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

  private push(): void {
    this.undoSteps.push(this.atLastChange);
    if (this.undoSteps.length > HISTORY_LIMIT) this.undoSteps.shift();
  }

  private refresh(current: BuilderState): void {
    this.atLastChange = stepOf(current);
    this.endSession();
  }

  private endSession(): void {
    this.session = null;
    this.lastEvent = undefined;
  }

  /** A node that is there now stays open or closed; one that comes back is as the step has it. */
  private restore(current: BuilderState, target: Step, selectId?: string): BuilderState {
    const live = indexOf(current.tree).byId;
    const { byId, nodes } = indexOf(target.tree);
    const wanted = selectId ?? nodeToSelect(current.tree, target);
    const collapsedIds = new Set(nodes
      .filter(({ id }) => (live.has(id) ? current : target).collapsedIds.has(id))
      .map(({ id }) => id));
    const next: BuilderState = {
      tree: target.tree,
      selectedId: byId.has(wanted) ? wanted : target.tree.id,
      collapsedIds,
      epoch: current.epoch + 1
    };

    this.atLastChange = stepOf(next);
    return next;
  }
}

function stepOf({ tree, selectedId, collapsedIds }: BuilderState): Step {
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

/**
 * The node the user should be on after the query went from `from` to the step: the first node that came back or
 * changed; for nodes that are only gone, the place they left; otherwise the node the step remembers.
 */
export function nodeToSelect(from: ModelNode, to: Pick<Step, 'tree' | 'selectedId'>): string {
  const known = indexOf(from);
  const wanted = indexOf(to.tree);
  const remembered = wanted.byId.has(to.selectedId) ? to.selectedId : to.tree.id;

  // Parse builds every node anew: nothing tells the nodes of the two queries apart
  if (from.id !== to.tree.id && !known.nodes.some(node => node.id !== from.id && wanted.byId.has(node.id))) {
    return remembered;
  }

  const created = wanted.nodes.find(node => !known.byId.has(node.id));
  if (created) return created.id;

  const changed = wanted.nodes.find(node => !sameContent(known.byId.get(node.id)!, node));
  if (changed) return changed.id;

  const gone = known.nodes.find(node => !wanted.byId.has(node.id));
  const parent = gone && known.parentOf.get(gone.id);
  if (!parent) return remembered;

  const before = parent.children.slice(0, parent.children.indexOf(gone)).reverse();
  return before.find(sibling => wanted.byId.has(sibling.id))?.id ?? parent.id;
}

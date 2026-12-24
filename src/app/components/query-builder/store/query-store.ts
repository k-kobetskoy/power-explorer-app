import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, filter, map } from 'rxjs/operators';
import { DefaultTopService } from 'src/app/services/default-top.service';
import { TabActivity } from 'src/app/tabs/tab-activity';
import { BuilderState, Command, CommandResult } from '../core/command';
import { ModelNode, attributeValue, createNode } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { AttributeNames } from '../models/constants/attribute-names';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { newNodeId } from './node-id';
import { ChangeOrigin, QueryHistory, sameQuery } from './query-history';

export interface DispatchOptions {
  /** The epoch the form of the command was built in. The command is dropped when the query was replaced since. */
  epoch?: number;
  /** Runs after the command changed something, also after "Discard edits". Not after Cancel or Parse. */
  after?: () => void;
  /** Written by a form when it is left: part of the step before it, never a step of its own. */
  onLeave?: boolean;
}

interface Step {
  before: BuilderState;
  result: CommandResult;
}

/** The query: the one place to read and change it. */
@Injectable()
export class QueryStore implements OnDestroy {
  private readonly tab = inject(TabActivity);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly defaultTop = inject(DefaultTopService);

  private current = this.initialState();
  private readonly startTree = this.current.tree;
  /** Nodes made by "add" whose form was not closed yet: the form does not show their missing values. */
  private readonly newNodes = new Set([this.current.selectedId]);
  private readonly history = new QueryHistory(this.current);
  private readonly subject = new BehaviorSubject<BuilderState>(this.current);
  private readonly availability$ = new BehaviorSubject({ canUndo: false, canRedo: false });
  private publishing = false;

  readonly state$: Observable<BuilderState> = this.subject.asObservable();
  readonly tree$ = this.select(state => state.tree);
  readonly selectedNode$ = this.select(state => indexOf(state.tree).byId.get(state.selectedId)!);
  readonly epoch$ = this.select(state => state.epoch);
  readonly canUndo$: Observable<boolean> = this.availability$.pipe(map(state => state.canUndo), distinctUntilChanged());
  readonly canRedo$: Observable<boolean> = this.availability$.pipe(map(state => state.canRedo), distinctUntilChanged());

  private readonly leaveField = (event: Event) => {
    if (this.tab.active) this.history.leave(event.target);
  };

  constructor() {
    // Bubble phase: the handlers of the field run first, and what they write is still part of its typing
    document.addEventListener('focusout', this.leaveField);
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  get state(): BuilderState {
    return this.current;
  }

  select<T>(project: (state: BuilderState) => T): Observable<T> {
    return this.state$.pipe(map(project), distinctUntilChanged());
  }

  /** Silent once the node is gone: its form is about to go too. */
  node$(id: string): Observable<ModelNode> {
    return this.state$.pipe(
      map(state => indexOf(state.tree).byId.get(id)),
      filter((node): node is ModelNode => !!node),
      distinctUntilChanged()
    );
  }

  /** Undefined while the node does not have the attribute. */
  attribute$(id: string, name: string): Observable<string | undefined> {
    return this.node$(id).pipe(map(node => attributeValue(node, name)), distinctUntilChanged());
  }

  isNewNode(id: string): boolean {
    return this.newNodes.has(id);
  }

  /** The form of the node was closed: it is a node like any other from now on. */
  releaseNewNode(id: string): void {
    this.newNodes.delete(id);
  }

  /**
   * One command is one change and one undo step. A command that changes the query asks first when the XML editor
   * holds text that was not parsed; after "Discard edits" it is computed again from the state of that moment.
   */
  dispatch(command: Command, { epoch, after, onLeave }: DispatchOptions = {}): void {
    this.assertIdle();
    const fromForm = epoch !== undefined;
    const origin: ChangeOrigin = { event: this.unparsedEdits.heldEvent ?? window.event, fromForm, onLeave };
    const step = this.compute(command, epoch);
    if (!step) return;

    if (step.result.state === step.before) {
      this.history.record(step.before, step.before, origin);
      return;
    }

    if (step.result.state.tree === step.before.tree) {
      this.commit(step, origin, after);
      return;
    }

    let computed: Step | null = step;
    this.unparsedEdits.run(() => {
      // The action waited for the answer: the state can be another one
      const current = computed ?? this.compute(command, epoch);
      if (current && current.result.state !== current.before) this.commit(current, origin, after);
    });
    computed = null;
  }

  /** Puts a query read from text in place of this one. Does not ask: the text is what the user wants. */
  replaceTree(tree: ModelNode): void {
    this.assertIdle();
    this.publish(this.history.replace(this.current, tree));
  }

  /** Puts back the query of an earlier run. This one starts with it: there is nothing to undo. */
  restore(tree: ModelNode): void {
    this.assertIdle();
    const next = this.history.replace(this.current, tree);
    this.history.clear();
    this.publish(next);
  }

  /** Whether the query is the one a new tab starts with. */
  get isUntouched(): boolean {
    // Also the start with another default top, which may have been set since
    return sameQuery(this.current.tree, this.startTree) || sameQuery(this.current.tree, this.initialState().tree);
  }

  undo(): void {
    this.travel(() => {
      const state = this.history.undo(this.current);
      return state && { state };
    });
  }

  redo(): void {
    this.travel(() => {
      const state = this.history.redo(this.current);
      return state && { state };
    });
  }

  reset(): void {
    this.travel(() => {
      const initial = this.initialState();
      const state = this.history.reset(this.current, initial);
      return state && { state, added: [initial.selectedId] };
    });
  }

  ngOnDestroy(): void {
    document.removeEventListener('focusout', this.leaveField);
  }

  /** A fetch with the default top and an empty entity, which is selected. */
  private initialState(): BuilderState {
    const rootId = newNodeId();
    const entity = createNode(newNodeId(), 'entity');
    const top = this.defaultTop.top;
    const tree = createNode(rootId, 'fetch', {
      attributes: top === null ? [] : [{ name: AttributeNames.rootTop, value: String(top) }],
      children: [entity]
    });

    return { tree, selectedId: entity.id, collapsedIds: new Set(), epoch: 0 };
  }

  private travel(move: () => CommandResult | null): void {
    this.assertIdle();
    this.unparsedEdits.run(() => {
      const result = move();
      if (result) this.publish(result.state, result.added);
    });
  }

  private compute(command: Command, epoch: number | undefined): Step | null {
    if (epoch !== undefined && epoch !== this.current.epoch) return null;

    const before = this.current;
    return { before, result: command(before, newNodeId) };
  }

  private commit({ before, result }: Step, origin: ChangeOrigin, after: (() => void) | undefined): void {
    this.history.record(before, result.state, origin);
    this.publish(result.state, result.added);
    after?.();
  }

  private assertIdle(): void {
    if (this.publishing) {
      throw new Error('A command cannot be dispatched while the state is being changed.');
    }
  }

  private publish(next: BuilderState, added: readonly string[] = []): void {
    // Before the forms of the new query are made: after Undo and Redo they show their errors at once
    if (next.epoch !== this.current.epoch) this.newNodes.clear();
    added.forEach(id => this.newNodes.add(id));
    this.current = next;

    this.publishing = true;
    try {
      this.availability$.next({ canUndo: this.history.canUndo, canRedo: this.history.canRedo });
      this.subject.next(next);
    } finally {
      this.publishing = false;
    }
  }
}

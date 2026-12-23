import { Injectable, OnDestroy, inject, isDevMode } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, filter, map } from 'rxjs/operators';
import { BuilderState, Command, CommandResult } from '../core/command';
import { ModelNode, attributeValue } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { newNodeId } from '../models/query-snapshot';
import { QueryHistoryService } from '../services/query-history.service';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { OldTreeBridge } from './old-tree-bridge';
import { OldTreePatcher } from './old-tree-patcher';

export interface DispatchOptions {
  /** The epoch the form of the command was built in. The command is dropped when the query was replaced since. */
  epoch?: number;
  /** Runs after the command changed something, also after "Discard edits". Not after Cancel or Parse. */
  after?: () => void;
}

interface Step {
  before: BuilderState;
  result: CommandResult;
}

/**
 * The one place to read and change the query. Until NDM 4.1 the old tree is the source: the bridge reads it into
 * the state, and the patcher writes the result of a command back.
 */
@Injectable({ providedIn: 'root' })
export class QueryStore implements OnDestroy {
  private readonly bridge = inject(OldTreeBridge);
  private readonly patcher = inject(OldTreePatcher);
  private readonly history = inject(QueryHistoryService);
  private readonly unparsedEdits = inject(UnparsedEditsService);

  private current = this.bridge.read(null)!;
  private readonly subject = new BehaviorSubject<BuilderState>(this.current);
  private readScheduled = false;
  private patching = false;
  private publishing = false;

  private readonly subscription = this.bridge.changes$.subscribe(() => {
    if (!this.patching) this.scheduleRead();
  });

  readonly state$: Observable<BuilderState> = this.subject.asObservable();
  readonly tree$ = this.select(state => state.tree);
  readonly selectedNode$ = this.select(state => indexOf(state.tree).byId.get(state.selectedId)!);
  readonly epoch$ = this.select(state => state.epoch);
  readonly canUndo$ = this.history.canUndo$;
  readonly canRedo$ = this.history.canRedo$;

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  /** Reads the old tree first when a change of it is waiting. */
  get state(): BuilderState {
    if (this.readScheduled) this.read();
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

  /**
   * One command is one change and one undo step. A command that changes the query asks first when the XML editor
   * holds text that was not parsed; after "Discard edits" it is computed again from the state of that moment.
   */
  dispatch(command: Command, { epoch, after }: DispatchOptions = {}): void {
    this.assertIdle();
    const step = this.compute(command, epoch);
    if (!step) return;

    if (step.result.state.tree === step.before.tree) {
      this.commit(step, after);
      return;
    }

    let computed: Step | null = step;
    this.unparsedEdits.run(() => {
      const current = computed ?? this.compute(command, epoch);
      if (current) this.commit(current, after);
    });
    // The action waits for the answer: by then the state can be another one
    computed = null;
  }

  undo(): void {
    this.travel(() => this.history.undo());
  }

  redo(): void {
    this.travel(() => this.history.redo());
  }

  reset(): void {
    this.travel(() => this.history.reset());
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }

  private travel(move: () => void): void {
    this.assertIdle();
    this.unparsedEdits.run(() => {
      move();
      this.read();
    });
  }

  // The old tree is read every time: a node that was opened or closed by a click reports nothing
  private compute(command: Command, epoch: number | undefined): Step | null {
    if (!this.read()) {
      throw new Error('A command cannot run while the tree is being replaced.');
    }
    if (epoch !== undefined && epoch !== this.current.epoch) return null;

    const before = this.current;
    const result = command(before, newNodeId);
    return result.state === before ? null : { before, result };
  }

  private commit({ before, result }: Step, after: (() => void) | undefined): void {
    const next = result.state;
    this.patcher.check(before, next);

    let foreignWrites = 0;
    const patch = () => foreignWrites = this.patcher.apply(before, next, result.added);

    // Set before the events of the old tree: who reads the state from one of them gets the new one
    this.current = next;
    this.patching = true;
    let patched = false;
    try {
      if (next.tree === before.tree) patch();
      else this.history.transaction(patch);
      patched = true;
    } finally {
      this.patching = false;
      if (!patched || foreignWrites) this.scheduleRead();
    }

    this.publish();
    if (foreignWrites && isDevMode()) {
      throw new Error('The query was written while a command was being applied to it.');
    }
    after?.();
  }

  private assertIdle(): void {
    if (this.patching || this.publishing) {
      throw new Error('A command cannot be dispatched while the state is being changed.');
    }
  }

  private scheduleRead(): void {
    if (this.readScheduled) return;
    this.readScheduled = true;
    queueMicrotask(() => {
      if (this.readScheduled) this.read();
    });
  }

  /** False when the old tree cannot be read right now; the state then stays as it was. */
  private read(): boolean {
    if (this.patching) return true;

    this.readScheduled = false;
    const next = this.bridge.read(this.current);
    if (!next) return false;

    this.current = next;
    this.publish();
    return true;
  }

  private publish(): void {
    if (this.current === this.subject.value) return;

    const outer = this.publishing;
    this.publishing = true;
    try {
      this.subject.next(this.current);
    } finally {
      this.publishing = outer;
    }
  }
}

// PER-236 prototype. The new store: one state, commands, undo, and the epoch of the form key.
import { BehaviorSubject, Observable, distinctUntilChanged, filter, map } from 'rxjs';
import { Command } from './commands';
import { ModelNode, indexOf, valueOf } from './tree';

export interface BuilderState {
  readonly tree: ModelNode;
  readonly selectedId: string;
  readonly epoch: number;
}

export class BuilderStore {
  readonly state$: BehaviorSubject<BuilderState>;
  private readonly undoSteps: ModelNode[] = [];
  dispatched = 0;

  constructor(tree: ModelNode, selectedId: string) {
    this.state$ = new BehaviorSubject<BuilderState>({ tree, selectedId, epoch: 0 });
  }

  get state(): BuilderState {
    return this.state$.value;
  }

  dispatch(command: Command): void {
    this.dispatched++;
    const tree = command(this.state.tree);
    if (tree === this.state.tree) return;
    this.undoSteps.push(this.state.tree);
    this.state$.next({ ...this.state, tree });
  }

  undo(): void {
    const tree = this.undoSteps.pop();
    if (tree) this.state$.next({ ...this.state, tree, epoch: this.state.epoch + 1 });
  }

  replaceTree(tree: ModelNode, selectedId: string): void {
    this.undoSteps.push(this.state.tree);
    this.state$.next({ tree, selectedId, epoch: this.state.epoch + 1 });
  }

  /** Silent for an id that is gone: its form is about to be destroyed. */
  attribute$(id: string, name: string): Observable<string> {
    return this.state$.pipe(
      map(state => indexOf(state.tree).byId.get(id)),
      filter((node): node is ModelNode => !!node),
      map(node => valueOf(node, name) ?? ''),
      distinctUntilChanged()
    );
  }
}

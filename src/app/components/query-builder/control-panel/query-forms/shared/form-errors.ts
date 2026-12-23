import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable, combineLatest } from 'rxjs';
import { distinctUntilChanged, map, shareReplay } from 'rxjs/operators';
import { NO_FIELD_NOTE, NodeError, describeError } from '../../../models/node-errors';
import { NodeTreeService } from '../../../services/node-tree.service';
import { QueryChecksService } from '../../../services/query-checks.service';
import { NodeWarning } from '../../../core/warnings';

/**
 * When the error of a field shows. 'immediately': as soon as there is one. 'afterLeave': once the user has left the
 * field (focus out or Enter), so a field that is empty by nature does not turn red while it is being filled in.
 * A node opened again, or made by Parse, shows all its errors from the start.
 */
export type ErrorTiming = 'immediately' | 'afterLeave';

export interface FieldLayout {
  timing: ErrorTiming;
  /** Enter counts as leaving the field. Default true. */
  enter?: boolean;
  /** Typing hides the error until the next leave. Default true. */
  hideWhileTyping?: boolean;
  /** Other fields of the layout that have no input of their own: their errors show under this field. */
  alsoShows?: string[];
}

/** The fields of a form by the editor name of their attribute, with the way each shows its errors. */
export type FormLayout = Record<string, ErrorTiming | FieldLayout>;

export function fieldErrorId(field: string): string {
  return `error-${field}`;
}

/** One field of a form: its error to show, and what the user does in it. */
export class FieldErrorState {
  readonly id: string;
  readonly message$: Observable<string>;
  /** The warning of the field: the same place as the error, shown while the field has none. */
  readonly warning$: Observable<string>;

  constructor(readonly field: string, private readonly form: FormErrors) {
    this.id = fieldErrorId(field);
    this.message$ = form.messageOf$(field);
    this.warning$ = form.warningOf$(field);
  }

  /** The focus left the field. The clear button is part of the field, so a move inside it is not leaving. */
  leave(event?: FocusEvent | null): void {
    const container = event?.currentTarget as HTMLElement | null;
    if (container && event?.relatedTarget && container.contains(event.relatedTarget as Node)) {
      return;
    }
    this.form.reveal(this.field);
  }

  /** Enter pressed in the field. */
  enter(): void {
    if (this.form.layoutOf(this.field).enter !== false) {
      this.form.reveal(this.field);
    }
  }

  typing(): void {
    if (this.form.layoutOf(this.field).hideWhileTyping !== false) {
      this.form.hide(this.field);
    }
  }

  /** Hides the error until the user leaves the field. For a field that was just made new, as the value input of another operator. */
  reset(): void {
    this.form.hide(this.field);
  }
}

/**
 * The errors of the node of a form, by the field they belong to. A new field of a form is one line in its layout and
 * one `appFieldErrors` with one `app-field-error` in its template.
 */
export class FormErrors {
  private readonly revealed$: BehaviorSubject<ReadonlySet<string>>;
  private readonly placed$: BehaviorSubject<ReadonlySet<string>>;
  private readonly held$ = new BehaviorSubject<ReadonlySet<string>>(new Set());
  private readonly states = new Map<string, FieldErrorState>();
  private readonly all$: Observable<NodeError[]>;
  private readonly warnings$: Observable<readonly NodeWarning[]>;

  /** The errors that have no input in the form, each with the note that says where to fix it. */
  readonly unplaced$: Observable<string[]>;

  constructor(
    nodeId: string,
    private readonly layout: FormLayout,
    nodeTree: NodeTreeService,
    checks: QueryChecksService,
    private readonly destroyRef: DestroyRef
  ) {
    // The mark of a new node is held by its object, not by its id: Undo keeps the id, makes a new object, and the
    // rebuilt form shows its errors at once
    const node = nodeTree.findNode(nodeId);
    const fields = Object.keys(layout);
    this.revealed$ = new BehaviorSubject<ReadonlySet<string>>(new Set(node && nodeTree.isNewNode(node) ? [] : fields));
    this.placed$ = new BehaviorSubject<ReadonlySet<string>>(new Set(fields));
    destroyRef.onDestroy(() => node && nodeTree.releaseNewNode(node));

    this.all$ = checks.nodeErrors$(nodeId).pipe(
      takeUntilDestroyed(destroyRef),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.warnings$ = checks.fieldWarnings$.pipe(
      map(warnings => warnings.get(nodeId) ?? []),
      takeUntilDestroyed(destroyRef),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.unplaced$ = combineLatest([this.all$, this.placed$, this.held$]).pipe(
      map(([errors, placed, held]) => errors
        .filter(error => (!error.field || !placed.has(error.field)) && !held.has(error.field))
        .map(error => `${describeError(node, error)} ${error.remedy ?? NO_FIELD_NOTE}`)),
      distinctUntilChanged((a, b) => a.length === b.length && a.every((message, index) => message === b[index]))
    );
  }

  field(name: string): FieldErrorState {
    let state = this.states.get(name);
    if (!state) {
      if (!(name in this.layout)) {
        throw new Error(`The form has no field '${name}' in its error layout.`);
      }
      state = new FieldErrorState(name, this);
      this.states.set(name, state);
    }
    return state;
  }

  /** Whether the form has an input for the fields. A field without one has its errors in `unplaced$`. */
  setPlaced(fields: string[], placed: boolean): void {
    const next = new Set(this.placed$.value);
    fields.forEach(field => placed ? next.add(field) : next.delete(field));
    this.placed$.next(next);
  }

  /**
   * The errors of these fields wait while the condition holds, also when the form has no input for them. For a field
   * that only depends on another one: while that one shows an error, or its list is loading, it would say nothing new.
   */
  holdWhile(fields: string[], condition$: Observable<boolean>): void {
    condition$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(held => this.held$.next(held ? new Set(fields) : new Set()));
  }

  layoutOf(field: string): FieldLayout {
    const layout = this.layout[field];
    return typeof layout === 'string' ? { timing: layout } : layout;
  }

  messageOf$(field: string): Observable<string> {
    const fields = [field, ...(this.layoutOf(field).alsoShows ?? [])];
    return combineLatest([this.all$, this.revealed$]).pipe(
      map(([errors, revealed]) => errors.find(error => fields.includes(error.field) && this.isShown(error, revealed))?.message ?? ''),
      distinctUntilChanged()
    );
  }

  /** The first warning of the node that is about the field. A warning never waits for the user to leave the field. */
  warningOf$(field: string): Observable<string> {
    return this.warnings$.pipe(
      map(warnings => warnings.find(warning => warning.field === field)?.message ?? ''),
      distinctUntilChanged()
    );
  }

  reveal(field: string): void {
    if (!this.revealed$.value.has(field)) {
      this.revealed$.next(new Set(this.revealed$.value).add(field));
    }
  }

  hide(field: string): void {
    if (this.revealed$.value.has(field)) {
      const next = new Set(this.revealed$.value);
      next.delete(field);
      this.revealed$.next(next);
    }
  }

  private isShown(error: NodeError, revealed: ReadonlySet<string>): boolean {
    return !(error.afterLeave || this.layoutOf(error.field).timing === 'afterLeave') || revealed.has(error.field);
  }
}

@Injectable({ providedIn: 'root' })
export class FormErrorsFactory {
  private readonly nodeTree = inject(NodeTreeService);
  private readonly checks = inject(QueryChecksService);

  create(nodeId: string, layout: FormLayout, destroyRef: DestroyRef): FormErrors {
    return new FormErrors(nodeId, layout, this.nodeTree, this.checks, destroyRef);
  }
}

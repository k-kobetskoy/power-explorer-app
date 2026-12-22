import { Component, EventEmitter, OnInit, Output, OnDestroy, ChangeDetectionStrategy, inject, viewChild } from '@angular/core';
import { Observable, Subject, Subscription, map, takeUntil, BehaviorSubject, combineLatest, distinctUntilChanged, filter, finalize, merge, of, shareReplay, skip, startWith, switchMap, take, timeout, timer } from 'rxjs';
import { BrnTooltip } from '@spartan-ng/brain/tooltip';
import { NodeTreeService } from '../services/node-tree.service';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ValidationResult } from '../models/validation-result';
import { SkipValidationService } from '../services/skip-validation.service';
import { XmlExecutorService } from '../services/xml-executor.service';
import { QueryRenderService } from '../services/query-render.service';
import { EditorTextService } from '../services/editor-text.service';
import { SkipValidationExecuteSourceService } from 'src/app/services/skip-validation-execute-source.service';
import { QueryNode } from '../models/query-node';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { describeError } from '../models/node-errors';
import { ExecuteHint, ExecuteState, HintGroup, buildHint, canRun, isStillChecking, label } from './execute-hint';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { QueryActionsService } from '../services/shortcuts/query-actions.service';
import { ShortcutOutcome } from '../services/shortcuts/shortcut-registry.service';
import { tooltipWithKeys } from '../services/shortcuts/shortcut-table';
import { ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { ATTRIBUTE_WRITE_DEBOUNCE_MS } from '../control-panel/query-forms/helpers/attribute-binding';
/** How long Parse and execute waits for the names of the new tree to be checked. */
export const NAMES_CHECK_LIMIT_MS = 10000;
/** The spinner is for a wait that is noticed: a check that ends sooner does not flash it. */
const SPINNER_DELAY_MS = 200;
/** After a field of the form is left, the time its text needs to reach the query tree. */
export const FORM_WRITES_SETTLE_MS = ATTRIBUTE_WRITE_DEBOUNCE_MS + 30;

// Define a safer event type
export interface XmlRequestEvent {
  xml: string;
  entityNode: QueryNode | null;
}

@Component({
    selector: 'app-query-tree-button-block',
    templateUrl: './query-tree-button-block.component.html',
    styleUrls: ['./query-tree-button-block.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
    HlmTooltip,
        NgIcon,
        HlmButtonImports,
        HlmCheckbox,
        HlmLabel,
        HlmSpinner,
        CommonModule,
        ReactiveFormsModule,
    ]
})
export class QueryTreeButtonBlockComponent implements OnInit, OnDestroy {
  @Output() executeXmlRequest = new EventEmitter<XmlRequestEvent>();

  // Use a BehaviorSubject for more control over the disabled state
  private validationState = new BehaviorSubject<ValidationResult>({ isValid: false, errors: ['Initial state'] });
  buttonDisabled$: Observable<ValidationResult> = this.validationState.asObservable();

  skipValidationControl: FormControl<boolean | null>;

  /** Why Execute is off: the errors per node, or a note. Null while it is on. */
  hint$: Observable<ExecuteHint | null>;
  readonly hintLabel = label;

  private readonly executeTooltip = viewChild('executeButton', { read: BrnTooltip });

  /** Parse and execute is waiting for the names of the new tree to be checked. */
  private readonly waitingForNames$ = new BehaviorSubject<boolean>(false);
  readonly showSpinner$: Observable<boolean> = this.waitingForNames$.pipe(
    switchMap(waiting => waiting ? timer(SPINNER_DELAY_MS).pipe(map(() => true), startWith(false)) : of(false)),
    distinctUntilChanged()
  );
  private namesWait: Subscription | null = null;

  /**
   * Execute is open when the query is valid. With "Skip validation" on it is open whatever the validation
   * says (Dataverse is then the one to check), but still needs an entity to run, or, when it runs the
   * editor text, some text.
   */
  canExecute$: Observable<boolean>;

  private destroy$ = new Subject<void>();
  private readonly executeSourceService = inject(SkipValidationExecuteSourceService);
  private readonly editorTextService = inject(EditorTextService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly queryActions = inject(QueryActionsService);
  private unregisterExecute: (() => void) | undefined;

  /** The tooltip of an open button: its name, and the key as the user has it now. */
  readonly executeKeysTip$ = inject(ShortcutKeysService).keys$('execute').pipe(map(keys => tooltipWithKeys('Execute', keys)));

  constructor(
    private nodeTreeProcessor: NodeTreeService,
    private xmlExecutorService: XmlExecutorService,
    private queryRenderService: QueryRenderService,
    private skipValidationService: SkipValidationService
  ) {
    this.skipValidationControl = new FormControl<boolean | null>(this.skipValidationService.value);

    const state$: Observable<ExecuteState> = combineLatest([
      this.validationState,
      this.skipValidationService.changes$,
      this.nodeTreeProcessor.getNodeTree().pipe(map(tree => !!tree?.root?.next)),
      this.executeSourceService.source$,
      this.editorTextService.text$,
      this.unparsedEdits.hasEdits$
    ]).pipe(
      map(([validation, skipValidation, hasEntity, source, editorText, unparsedEdits]) => ({ isValid: validation.isValid, skipValidation, hasEntity, source, editorText, unparsedEdits }))
    );

    this.canExecute$ = state$.pipe(map(canRun), distinctUntilChanged());

    this.hint$ = combineLatest([state$, this.hintGroups$()]).pipe(
      map(([state, groups]) => buildHint(state, groups)),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  /** The errors per node, with what the tree shows for the node. Built from the verdicts the tree keeps. */
  private hintGroups$(): Observable<HintGroup[]> {
    return this.nodeTreeProcessor.errorGroups$.pipe(
      switchMap(groups => groups.length === 0 ? of([] as HintGroup[]) : combineLatest(groups.map(group => {
        const text$: Observable<string> = group.node ? group.node.nodeDisplayValue$ : of('');
        return text$.pipe(
          map((text): HintGroup => ({
            type: group.node?.nodeName ?? 'Query',
            text: (text ?? '').trim(),
            errors: group.errors.map(error => describeError(group.node, error))
          }))
        );
      })))
    );
  }

  ngOnInit() {
    this.unregisterExecute = this.queryActions.register('execute', { run: () => this.executeFromShortcut() });

    this.skipValidationControl.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(skip => this.skipValidationService.set(!!skip));

    // One validation stream for the lifetime of NodeTreeService; it follows tree replacements by Parse
    this.nodeTreeProcessor.validationResult$
      .pipe(takeUntil(this.destroy$))
      .subscribe(validation => {
        if (validation) {
          this.validationState.next(validation);
        }
      });
  }

  ngOnDestroy() {
    this.unregisterExecute?.();
    this.namesWait?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  } 

  /**
   * The button stays open for hover, focus and click while Execute is off, so the reason can be read. The click
   * looks at the state of this moment, not at what was last drawn: a query that is not valid runs nothing.
   */
  onExecuteClick() {
    const state = this.currentState();
    if (!canRun(state)) {
      this.showHint();
      return;
    }

    // The common case runs at once, as before
    if (!this.unparsedEdits.hasEdits || this.runsEditorText()) {
      this.execute();
      return;
    }

    void this.executeAfterAnswer();
  }

  /**
   * The Execute key. It goes the way of a click, with two differences. A click takes the focus out of a field of the
   * form, and the field applies its text as the focus leaves: the key does the same first. And the reason that Execute
   * is off is told, not shown in the tooltip, which the key cannot close again.
   */
  private executeFromShortcut(): ShortcutOutcome | Promise<ShortcutOutcome> {
    const field = this.focusedFormField();
    if (!field) {
      return this.executeNow(null);
    }
    field.blur();
    return new Promise(resolve => setTimeout(() => resolve(this.executeNow(field)), FORM_WRITES_SETTLE_MS));
  }

  private executeNow(field: HTMLElement | null): ShortcutOutcome {
    if (!canRun(this.currentState())) {
      field?.focus();
      return { text: this.whyOff(), muted: true };
    }
    this.onExecuteClick();
    return { text: 'Execute' };
  }

  private focusedFormField(): HTMLElement | null {
    const active = document.activeElement;
    const isField = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || (active instanceof HTMLElement && active.isContentEditable);
    return isField && active.closest('app-control-panel') ? active : null;
  }

  private whyOff(): string {
    let reason = '';
    this.hint$.pipe(take(1)).subscribe(hint => reason = hint?.unparsed?.title ?? hint?.title ?? hint?.note ?? '');
    return reason ? `Execute is off. ${reason}` : 'Execute is off';
  }

  /** With "Skip validation" and the editor as the source, the text is what runs: nothing of it is lost. */
  private runsEditorText(): boolean {
    return this.skipValidationService.value && this.executeSourceService.source === 'editor';
  }

  private async executeAfterAnswer() {
    const resolution = await this.unparsedEdits.resolve('execute');

    if (resolution === 'discarded' || resolution === 'clean') {
      this.execute();
    } else if (resolution === 'parsed') {
      this.executeParsedQuery();
    }
  }

  /**
   * The text became the tree, whose names are checked against the environment: until the answer comes the query
   * is not valid and no error says why. Skip validation does not wait for it.
   */
  private executeParsedQuery() {
    if (this.skipValidationService.value) {
      this.execute();
      return;
    }

    this.namesWait?.unsubscribe();
    this.waitingForNames$.next(true);

    const edited$ = merge(
      this.editorTextService.text$.pipe(skip(1)),
      this.nodeTreeProcessor.treeChanged$,
      this.nodeTreeProcessor.getNodeTree().pipe(skip(1))
    );

    this.namesWait = combineLatest([this.nodeTreeProcessor.validationResult$, this.nodeTreeProcessor.errorGroups$]).pipe(
      filter(([validation, groups]) => !isStillChecking(validation.isValid, groups.reduce((sum, group) => sum + group.errors.length, 0))),
      map(([validation]) => validation.isValid),
      take(1),
      // No answer in time: the query does not go out later, by surprise
      timeout({ first: NAMES_CHECK_LIMIT_MS, with: () => of(false) }),
      takeUntil(edited$),
      finalize(() => this.waitingForNames$.next(false))
    ).subscribe(valid => {
      if (valid) {
        this.execute();
      } else {
        this.showHint();
      }
    });
  }

  private currentState(): ExecuteState {
    return {
      isValid: this.validationState.value.isValid,
      skipValidation: this.skipValidationService.value,
      hasEntity: !!this.nodeTreeProcessor.getNodeTree().value?.root?.next,
      source: this.executeSourceService.source,
      editorText: this.editorTextService.text,
      unparsedEdits: this.unparsedEdits.hasEdits
    };
  }

  // The tooltip has no method to open it: hover and focus open it through delay(), and so does a click
  showHint() {
    this.executeTooltip()?.['delay'](true, 0);
  }

  /** Two tooltips side by side would be too much: the hint makes room for the one of Skip validation. */
  hideHint() {
    this.executeTooltip()?.['delay'](false, 0);
  }

  execute() {
    if (this.skipValidationService.value && this.executeSourceService.source === 'editor') {
      this.executeEditorText();
      return;
    }

    // Render synchronously so the executed XML matches the tree as it is now
    const xml = this.queryRenderService.renderXmlRequest();
    const entityNode = this.nodeTreeProcessor.getNodeTree().value.root.next;

    if (!xml || !entityNode) {
      console.error('Cannot execute query: XML or entity node is missing');
      return;
    }

    // The page switches to the results tab, then the query runs
    this.executeXmlRequest.emit({ xml, entityNode });
    this.xmlExecutorService.execute(xml, entityNode);
  }

  /** The text goes as it is: the editor and the query tree stay untouched */
  private executeEditorText() {
    const xml = this.editorTextService.text;

    if (!xml.trim()) {
      return;
    }

    this.executeXmlRequest.emit({ xml, entityNode: null });
    this.xmlExecutorService.executeText(xml);
  }
}

import { Component, EventEmitter, OnInit, Output, OnDestroy, ChangeDetectionStrategy, inject, viewChild } from '@angular/core';
import { Observable, Subject, Subscription, map, takeUntil, BehaviorSubject, combineLatest, distinctUntilChanged, filter, finalize, merge, of, shareReplay, skip, startWith, switchMap, take, timeout, timer } from 'rxjs';
import { BrnTooltip } from '@spartan-ng/brain/tooltip';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { QueryChecksService, isListedByExecute } from '../services/query-checks.service';
import { SkipValidationService } from '../services/skip-validation.service';
import { XmlExecutorService } from '../services/xml-executor.service';
import { render } from '../core/render';
import { QueryStore } from '../store/query-store';
import { SignInState } from '../../../tabs/sign-in-state';
import { TabActivity } from '../../../tabs/tab-activity';
import { EditorTextService } from '../services/editor-text.service';
import { SkipValidationExecuteSourceService } from 'src/app/services/skip-validation-execute-source.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { describeError } from '../models/node-errors';
import { NODE_TYPES } from '../models/node-types';
import { ExecuteHint, ExecuteState, HintGroup, buildHint, canRun, isStillChecking, label } from './execute-hint';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { QueryActionsService } from '../services/shortcuts/query-actions.service';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { ShortcutOutcome } from '../services/shortcuts/shortcut-registry.service';
import { tooltipWithKeys } from '../services/shortcuts/shortcut-table';
import { ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
/** How long Parse and execute waits for the names of the new tree to be checked. */
export const NAMES_CHECK_LIMIT_MS = 10000;
/** The spinner is for a wait that is noticed: a check that ends sooner does not flash it. */
const SPINNER_DELAY_MS = 200;

// Define a safer event type
export interface XmlRequestEvent {
  xml: string;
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
  private readonly checks = inject(QueryChecksService);
  private readonly store = inject(QueryStore);
  private readonly commands = inject(BuilderCommandsService);
  private readonly tab = inject(TabActivity);
  private readonly signIn = inject(SignInState);
  private unregisterExecute: (() => void) | undefined;

  /** The tooltip of an open button: its name, and the key as the user has it now. */
  readonly executeKeysTip$ = inject(ShortcutKeysService).keys$('execute').pipe(map(keys => tooltipWithKeys('Execute', keys)));

  constructor(
    private xmlExecutorService: XmlExecutorService,
    private skipValidationService: SkipValidationService
  ) {
    this.skipValidationControl = new FormControl<boolean | null>(this.skipValidationService.value);

    const state$: Observable<ExecuteState> = combineLatest([
      this.checks.checks$.pipe(map(checks => checks.canExecute), startWith(false)),
      this.skipValidationService.changes$,
      this.store.tree$.pipe(map(tree => !!tree.children.length)),
      this.executeSourceService.source$,
      this.editorTextService.text$,
      this.unparsedEdits.hasEdits$
    ]).pipe(
      map(([isValid, skipValidation, hasEntity, source, editorText, unparsedEdits]) => ({ isValid, skipValidation, hasEntity, source, editorText, unparsedEdits }))
    );

    // While a sign-in is needed Execute is open: it asks for it. Nothing can be checked until then
    this.canExecute$ = combineLatest([state$, this.signIn.needed$]).pipe(
      map(([state, signInNeeded]) => signInNeeded || canRun(state)), distinctUntilChanged());

    this.hint$ = combineLatest([state$, this.hintGroups$(), this.signIn.needed$]).pipe(
      map(([state, groups, signInNeeded]) => signInNeeded ? null : buildHint(state, groups)),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  /** The errors per node, with what the tree shows for the node. */
  private hintGroups$(): Observable<HintGroup[]> {
    return this.checks.executeErrors$.pipe(map(groups => groups.map((group): HintGroup => ({
      type: group.node ? NODE_TYPES[group.node.tag].label : 'Query',
      text: group.label.trim(),
      errors: group.errors.map(error => describeError(group.node, error))
    }))));
  }

  ngOnInit() {
    this.unregisterExecute = this.queryActions.register('execute', { run: () => this.executeFromShortcut() });

    this.skipValidationControl.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(skip => this.skipValidationService.set(!!skip));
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
    if (this.signIn.isNeeded) {
      this.signIn.ask();
      return;
    }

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
  private executeFromShortcut(): ShortcutOutcome {
    const field = this.commands.leaveFormField();
    if (!this.signIn.isNeeded && !canRun(this.currentState())) {
      field?.focus();
      return { text: this.whyOff(), muted: true };
    }
    this.onExecuteClick();
    return { text: 'Execute' };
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
      this.store.tree$.pipe(skip(1))
    );

    // The new tree is read now: the streams below would start with the result of the tree before Parse
    this.checks.current();
    this.namesWait = this.checks.checks$.pipe(
      // A list that failed for the previous query is asked for again for the new one: its answer is awaited too
      filter(checks => !checks.retrying && !isStillChecking(checks.canExecute, checks.problems.filter(isListedByExecute).length)),
      map(checks => checks.canExecute),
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

  /** For event handlers: it reads the query of this moment, not the last one that was checked. */
  private currentState(): ExecuteState {
    return {
      isValid: !!this.checks.current()?.canExecute,
      skipValidation: this.skipValidationService.value,
      hasEntity: !!this.store.state.tree.children.length,
      source: this.executeSourceService.source,
      editorText: this.editorTextService.text,
      unparsedEdits: this.unparsedEdits.hasEdits
    };
  }

  // The tooltip has no method to open it: hover and focus open it through delay(), and so does a click
  showHint() {
    // The tooltip of a hidden tab would open over the tab on screen
    if (this.tab.active) this.executeTooltip()?.['delay'](true, 0);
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

    // One tree for the text, the columns and the entity set name, so that they are of the same query
    const { tree } = this.store.state;
    const xml = render(tree).text;

    if (!xml || !tree.children.length) {
      console.error('Cannot execute query: XML or entity node is missing');
      return;
    }

    // The page switches to the results tab, then the query runs
    this.executeXmlRequest.emit({ xml });
    this.xmlExecutorService.execute(xml, tree);
  }

  /** The text goes as it is: the editor and the query tree stay untouched */
  private executeEditorText() {
    const xml = this.editorTextService.text;

    if (!xml.trim()) {
      return;
    }

    this.executeXmlRequest.emit({ xml });
    this.xmlExecutorService.executeText(xml);
  }
}

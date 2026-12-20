import { Component, EventEmitter, OnInit, Output, OnDestroy, ChangeDetectionStrategy, inject, viewChild } from '@angular/core';
import { Observable, Subject, map, takeUntil, BehaviorSubject, combineLatest, distinctUntilChanged, of, shareReplay, switchMap } from 'rxjs';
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
import { ExecuteHint, ExecuteState, HintGroup, buildHint, canRun, label } from './execute-hint';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmLabel } from '@spartan-ng/helm/label';
// Define a safer event type
export interface XmlRequestEvent {
  xml: string;
  entityNode: QueryNode;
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
        CommonModule,
        ReactiveFormsModule,
    ]
})
export class QueryTreeButtonBlockComponent implements OnInit, OnDestroy {
  @Output() executeXmlRequest = new EventEmitter<XmlRequestEvent>();

  // Use a BehaviorSubject for more control over the disabled state
  private validationState = new BehaviorSubject<ValidationResult>({ isValid: false, errors: ['Initial state'] });
  buttonDisabled$: Observable<ValidationResult> = this.validationState.asObservable();

  skipValidationControl: FormControl<boolean>;

  /** Why Execute is off: the errors per node, or a note. Null while it is on. */
  hint$: Observable<ExecuteHint | null>;
  readonly hintLabel = label;

  private readonly executeTooltip = viewChild('executeButton', { read: BrnTooltip });

  /**
   * Execute is open when the query is valid. With "Skip validation" on it is open whatever the validation
   * says (Dataverse is then the one to check), but still needs an entity to run, or, when it runs the
   * editor text, some text.
   */
  canExecute$: Observable<boolean>;

  private destroy$ = new Subject<void>();
  private readonly executeSourceService = inject(SkipValidationExecuteSourceService);
  private readonly editorTextService = inject(EditorTextService);

  constructor(
    private nodeTreeProcessor: NodeTreeService,
    private xmlExecutorService: XmlExecutorService,
    private queryRenderService: QueryRenderService,
    private skipValidationService: SkipValidationService
  ) {
    this.skipValidationControl = new FormControl<boolean>(this.skipValidationService.value);

    const state$: Observable<ExecuteState> = combineLatest([
      this.validationState,
      this.skipValidationService.changes$,
      this.nodeTreeProcessor.getNodeTree().pipe(map(tree => !!tree?.root?.next)),
      this.executeSourceService.source$,
      this.editorTextService.text$
    ]).pipe(
      map(([validation, skipValidation, hasEntity, source, editorText]) => ({ isValid: validation.isValid, skipValidation, hasEntity, source, editorText }))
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

    this.execute();
  }

  private currentState(): ExecuteState {
    return {
      isValid: this.validationState.value.isValid,
      skipValidation: this.skipValidationService.value,
      hasEntity: !!this.nodeTreeProcessor.getNodeTree().value?.root?.next,
      source: this.executeSourceService.source,
      editorText: this.editorTextService.text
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

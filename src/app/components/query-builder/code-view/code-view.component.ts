import { LiveAnnouncer } from '@angular/cdk/a11y';
import { AsyncPipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Input, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowRight, lucideCheck, lucideCopy, lucideInfo } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip';
import {
  BehaviorSubject, NEVER, Observable, Subject, asapScheduler, combineLatest, defer, distinctUntilChanged, map, observeOn,
  of, scan, startWith, switchMap, tap, timer
} from 'rxjs';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { CodePart, DateZone, isSectioned } from '../code-formats/code-format';
import { CODE_FORMATS, CodeFormatId, codeFormatOf } from '../code-formats/code-formats';
import { MetadataKey } from '../core/metadata';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { MetadataSnapshotService } from '../services/metadata-snapshot.service';
import { QueryChecksService } from '../services/query-checks.service';
import { TreeLabelsService } from '../services/tree-labels.service';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { STATUS_ICONS } from '../../shared/status-icons';
import { CodePanelSettings } from './code-panel-settings';
import { CodeViewState, SectionState, codeViewState } from './code-view-state';
import { ReadOnlyCodeDirective } from './read-only-code.directive';

/** The time a list may take before the panel says that it is loading. */
const LOADING_DELAY = 300;
const COPIED_TIME = 2000;
/** Reasons of a section that are shown before the rest is asked for: the next section stays near. */
const SHOWN_REASONS = 3;

type Shown = CodeViewState & { readonly formatId: CodeFormatId };
/** Waits for a list: the code of before stays on the screen, but cannot be copied. */
type Pending = { readonly kind: 'pending' };
export type SectionModel = (SectionState & { readonly copyText: string }) | { readonly note: string };
export type CodeViewModel = Shown & {
  /** '' while there is nothing to copy. */
  readonly copyText: string;
  readonly blocks: readonly SectionModel[];
};

let instances = 0;

/** The query as code, next to the XML editor or over it. */
@Component({
  selector: 'app-code-view',
  templateUrl: './code-view.component.html',
  styleUrls: ['./code-view.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncPipe, NgTemplateOutlet, ReactiveFormsModule, NgIcon, HlmButtonImports, HlmSelectImports, HlmSpinner, HlmTooltipImports,
    ReadOnlyCodeDirective
  ],
  providers: [provideIcons({ lucideArrowRight, lucideCheck, lucideCopy, lucideInfo, ...STATUS_ICONS })]
})
export class CodeViewComponent {
  /** False while nothing of it is on the screen: it then asks for nothing. */
  @Input() set active(active: boolean) {
    this.active$.next(active);
  }

  /** The editor is under the panel, so its Parse button is not at hand. */
  @Input() covered = false;

  @ViewChild('format', { read: ElementRef }) private formatTrigger?: ElementRef<HTMLElement>;

  private readonly settings = inject(CodePanelSettings);
  private readonly checks = inject(QueryChecksService);
  private readonly metadata = inject(MetadataSnapshotService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly commands = inject(BuilderCommandsService);
  private readonly session = inject(SessionStore);
  private readonly signInState = inject(SignInState);
  private readonly treeLabels = inject(TreeLabelsService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly notifications = inject(NotificationService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly active$ = new BehaviorSubject(false);
  private readonly copied$ = new Subject<string>();
  /** A retry publishes nothing before the answer. */
  private readonly retried$ = new Subject<void>();

  readonly hasEdits$ = this.unparsedEdits.hasEdits$;
  readonly formats = CODE_FORMATS;
  readonly selectId = `code-format-${instances++}`;
  readonly formatControl = new FormControl<CodeFormatId>(this.settings.format, { nonNullable: true });
  readonly formatLabel = (id: CodeFormatId): string => codeFormatOf(id).label;
  readonly dateZoneId = `${this.selectId}-date-zone`;
  readonly dateZones: readonly DateZone[] = ['utc', 'user'];
  readonly dateZoneControl = new FormControl<DateZone>(this.settings.dateZone, { nonNullable: true });
  readonly dateZoneLabel = (zone: DateZone): string => zone === 'user' ? 'User time zone' : 'UTC';
  /** The closed list has no visible label, so its value says what it is about. */
  readonly dateZoneValueLabel = (zone: DateZone): string => zone === 'user' ? 'Dates: user' : 'Dates: UTC';
  readonly shownReasons = SHOWN_REASONS;
  /** The section whose code was just copied, '' for the button of the header. */
  copiedKey: string | null = null;
  /** The sections that show all their reasons. */
  readonly expanded = new Set<string>();

  readonly view$: Observable<CodeViewModel | null> = this.active$.pipe(
    distinctUntilChanged(),
    switchMap(active => active ? this.state$() : NEVER),
    // Asking for a list publishes the metadata at once: that must not happen inside the emission that asks for it
    observeOn(asapScheduler),
    tap(state => {
      const keys = loadsOf(state);
      if (keys.length) {
        this.metadata.load(keys);
      }
    }),
    distinctUntilChanged((a, b) => a.kind === 'loading' && b.kind === 'loading' && a.title === b.title),
    switchMap(state => isWaiting(state)
      ? timer(LOADING_DELAY).pipe(map(() => ({ state, late: true })), startWith({ state, late: false }))
      : of({ state, late: true })),
    scan((previous: CodeViewModel | null, { state, late }) => late ? modelOf(state) : heldOver(previous, state), null)
  );

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.formatControl.valueChanges.pipe(takeUntilDestroyed(destroyRef)).subscribe(format => {
      this.settings.format = format;
      this.expanded.clear();
    });
    this.dateZoneControl.valueChanges.pipe(takeUntilDestroyed(destroyRef)).subscribe(zone => this.settings.dateZone = zone);
    this.copied$.pipe(
      tap(key => this.setCopied(key)),
      switchMap(() => timer(COPIED_TIME)),
      takeUntilDestroyed(destroyRef)
    ).subscribe(() => this.setCopied(null));
  }

  /** A format with several parts has a copy button for each and none for all. */
  get copiesAll(): boolean {
    return !isSectioned(codeFormatOf(this.formatControl.value));
  }

  focusFormat(): void {
    this.formatTrigger?.nativeElement.querySelector('button')?.focus();
  }

  async copy(code: string, section = ''): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      this.notifications.showError('Could not copy the code.');
      return;
    }
    this.announcer.announce(`${section || 'Code'} copied`);
    this.copied$.next(section);
  }

  parse(): void {
    // A failed Parse shows the editor by itself
    if (this.unparsedEdits.parseEdits()) {
      this.focusFormat();
    }
  }

  show(nodeId: string): void {
    this.commands.reveal(nodeId);
    this.unparsedEdits.focusTree$.next();
  }

  retry(keys: readonly MetadataKey[]): void {
    this.metadata.retry(keys);
    this.retried$.next();
    this.focusFormat();
  }

  switchTo(format: CodeFormatId): void {
    this.formatControl.setValue(format);
    this.focusFormat();
  }

  /** The button goes away, so the focus moves to the first of the nodes it opened. */
  showAll(section: string, list: HTMLElement): void {
    this.expanded.add(section);
    this.cdr.detectChanges();
    list.querySelectorAll('button')[SHOWN_REASONS]?.focus();
  }

  private state$(): Observable<Shown> {
    return combineLatest({
      formatId: defer(() => this.formatControl.valueChanges.pipe(startWith(this.formatControl.value))),
      checks: this.checks.checks$,
      signInNeeded: this.signInState.needed$,
      environment: this.session.environment$,
      dateZone: defer(() => this.dateZoneControl.valueChanges.pipe(startWith(this.dateZoneControl.value))),
      retried: this.retried$.pipe(startWith(undefined)),
      labeller: this.treeLabels.labeller$
    }).pipe(map(({ formatId, checks, signInNeeded, environment, dateZone, labeller }) => ({
      ...codeViewState({
        format: codeFormatOf(formatId),
        tree: checks.tree,
        problems: checks.problems,
        context: { metadata: this.metadata.current, environmentUrl: environment?.url ?? null, dateZone },
        signInNeeded,
        retrying: this.metadata.retrying,
        labeller
      }),
      formatId
    })));
  }

  private setCopied(key: string | null): void {
    this.copiedKey = key;
    this.cdr.markForCheck();
  }
}

const textOf = (parts: readonly CodePart[]): string => parts.map(part => part.text).join('\n\n');

function loadsOf(state: CodeViewState): MetadataKey[] {
  if (state.kind === 'sections') {
    return state.blocks.flatMap(block => 'note' in block ? [] : loadsOf(block.state));
  }
  return state.kind === 'loading' ? [...state.load] : [];
}

function isWaiting(state: CodeViewState): boolean {
  return state.kind === 'loading'
    || (state.kind === 'sections' && state.blocks.some(block => !('note' in block) && block.state.kind === 'loading'));
}

function modelOf(state: Shown): CodeViewModel {
  const blocks = state.kind !== 'sections' ? [] : state.blocks.map((block): SectionModel =>
    'note' in block ? block : { ...block, copyText: block.state.kind === 'code' ? textOf(block.state.parts) : '' });
  return { ...state, copyText: state.kind === 'code' ? textOf(state.parts) : '', blocks };
}

/**
 * While a list may still come at once, what was there stays on the screen, but cannot be copied: the whole view,
 * or, of a view with sections, each section that waits.
 */
function heldOver(previous: CodeViewModel | null, state: Shown): CodeViewModel | null {
  const disabled = (block: SectionModel): SectionModel => 'note' in block ? block : { ...block, copyText: '' };
  if (state.kind !== 'sections') {
    return previous && { ...previous, copyText: '', blocks: previous.blocks.map(disabled) };
  }
  const model = modelOf(state);
  const before = previous?.formatId === state.formatId ? previous.blocks : [];
  return {
    ...model,
    blocks: model.blocks.map(block => {
      if ('note' in block || block.state.kind !== 'loading') {
        return block;
      }
      const held = before.find(old => !('note' in old) && old.title === block.title);
      return held ? disabled(held) : { ...block, state: { ...block.state, title: '' } };
    })
  };
}

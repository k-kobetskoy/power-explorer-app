import { LiveAnnouncer } from '@angular/cdk/a11y';
import { AsyncPipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, EventEmitter, Output, ViewChild, afterEveryRender, inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBox, lucideCheck, lucideChevronDown, lucideChevronRight, lucideColumns3, lucideCopy, lucideSearch, lucideX
} from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import {
  BehaviorSubject, Observable, Subject, catchError, combineLatest, debounce, debounceTime, distinctUntilChanged, filter, map, merge, of,
  scan, shareReplay, startWith, switchMap, tap, timer
} from 'rxjs';
import { LinkEntityResponseModel } from 'src/app/models/incoming/link/link-entity-response-model';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { BooleanEntityService } from '../services/entity-services/boolean-entity.service';
import { LinkEntityService } from '../services/entity-services/link-entity.service';
import { ColumnDetails, MetadataDetailsService } from '../services/entity-services/metadata-details.service';
import { PicklistEntityService } from '../services/entity-services/picklist-entity.service';
import { StatusEntityService } from '../services/entity-services/status-entity.service';
import { QueryStore } from '../store/query-store';
import { Load, PanelState, PanelSubject, blockedState, columnState, subjectOf, tableState } from './metadata-panel-state';
import { CHOICE_TYPES, Choice, PanelCell, PanelSection, SearchResult, SectionId, search } from './metadata-rows';
import { MetadataTarget, metadataTargetOf, sameTarget } from './metadata-target';

/** The time an answer may take before the panel says that it is loading. */
const LOADING_DELAY = 300;
/** A name that is typed is looked up after a pause. */
const TYPING_PAUSE = 300;
const ANNOUNCE_DELAY = 500;
const COPIED_TIME = 2000;
const FIRST_ROWS = 50;
const MORE_ROWS = 200;
/** The other sections start closed. */
const OPEN_SECTIONS: readonly SectionId[] = ['choices', 'targets'];

type RetryKey = 'main' | 'links' | 'choices';
/** `held`: the state of the previous node, shown while this one loads. It cannot be copied. */
type Shown = PanelState & { readonly held: boolean };

export interface PanelModel {
  readonly state: Shown;
  readonly query: string;
  /** Null for the states without rows */
  readonly found: SearchResult | null;
}

/** The properties of the table or the column of the selected node. It reads only, and asks for nothing until it is made. */
@Component({
  selector: 'app-metadata-panel',
  templateUrl: './metadata-panel.component.html',
  styleUrls: ['./metadata-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AsyncPipe, NgTemplateOutlet, NgIcon, HlmButtonImports, HlmInputGroupImports, HlmSpinner],
  providers: [provideIcons({
    lucideBox, lucideCheck, lucideChevronDown, lucideChevronRight, lucideColumns3, lucideCopy, lucideSearch, lucideX
  })]
})
export class MetadataPanelComponent {
  @Output() readonly closed = new EventEmitter<void>();

  @ViewChild('searchInput') private searchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('closeButton') private closeButton?: ElementRef<HTMLElement>;
  @ViewChild('body') private body?: ElementRef<HTMLElement>;

  private readonly store = inject(QueryStore);
  private readonly session = inject(SessionStore);
  private readonly signInState = inject(SignInState);
  private readonly details = inject(MetadataDetailsService);
  private readonly links = inject(LinkEntityService);
  private readonly picklists = inject(PicklistEntityService);
  private readonly statuses = inject(StatusEntityService);
  private readonly booleans = inject(BooleanEntityService);
  private readonly notifications = inject(NotificationService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private readonly retried$ = new Subject<RetryKey>();
  private readonly query$ = new BehaviorSubject('');
  private readonly copied$ = new Subject<string>();
  /** The button of the list that takes the Tab key, and the last element of the panel that had the focus */
  private tabStop: HTMLElement | null = null;
  private lastFocused: HTMLElement | null = null;
  private shownSubject = '';

  /** Sections the user opened or closed; the ones a search opened and the user closed */
  private readonly toggled = new Map<SectionId, boolean>();
  private readonly closedInSearch = new Set<SectionId>();
  private readonly limits = new Map<SectionId, number>();
  copiedKey: string | null = null;

  readonly model$: Observable<PanelModel | null>;
  private matches = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);

    this.model$ = combineLatest([this.shown$().pipe(tap(state => this.startOver(state))), this.query$]).pipe(
      map(([state, query]): PanelModel | null => state && {
        state,
        query,
        found: state.kind === 'content' ? search(state.rows, state.sections, query) : null
      }),
      tap(model => this.matches = model?.found?.matches ?? 0),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.query$.pipe(debounceTime(ANNOUNCE_DELAY), filter(query => !!query.trim()), takeUntilDestroyed(destroyRef))
      .subscribe(() => this.announcer.announce(
        this.matches ? `${this.matches} ${this.matches === 1 ? 'match' : 'matches'}` : 'Nothing matches', 'polite'));

    this.copied$.pipe(
      tap(key => this.setCopied(key)),
      switchMap(() => timer(COPIED_TIME)),
      takeUntilDestroyed(destroyRef)
    ).subscribe(() => this.setCopied(null));

    afterEveryRender(() => {
      this.keepOneTabStop();
      this.keepFocus();
    });
  }

  get hasFocus(): boolean {
    return this.host.contains(document.activeElement);
  }

  /** The search field, or the close button while there is nothing to search. */
  focusSearch(): void {
    (this.searchInput?.nativeElement ?? this.closeButton?.nativeElement)?.focus();
  }

  close(): void {
    this.closed.emit();
  }

  signIn(): void {
    this.signInState.ask();
  }

  retry(key: RetryKey): void {
    this.retried$.next(key);
  }

  retrySection(section: PanelSection): void {
    this.retry(section.id === 'choices' ? 'choices' : 'links');
  }

  setQuery(query: string): void {
    this.closedInSearch.clear();
    this.limits.clear();
    this.query$.next(query);
  }

  clearSearch(): void {
    this.setQuery('');
    this.searchInput?.nativeElement.focus();
  }

  isOpen(section: SectionId, query: string): boolean {
    if (query.trim()) {
      return !this.closedInSearch.has(section);
    }
    return this.toggled.get(section) ?? OPEN_SECTIONS.includes(section);
  }

  toggle(section: SectionId, query: string): void {
    const open = this.isOpen(section, query);
    if (!query.trim()) {
      this.toggled.set(section, !open);
    } else if (open) {
      this.closedInSearch.add(section);
    } else {
      this.closedInSearch.delete(section);
    }
  }

  limit(section: SectionId): number {
    return this.limits.get(section) ?? FIRST_ROWS;
  }

  /** The button may go away, so the focus moves to the first of the new rows. */
  showMore(section: SectionId, rows: HTMLElement): void {
    const shown = this.limit(section);
    this.limits.set(section, shown + MORE_ROWS);
    this.cdr.detectChanges();
    const row = rows.querySelectorAll<HTMLElement>('[data-row]')[shown];
    if (row) {
      this.focusCell(cellsOf(row)[0]);
    }
  }

  async copy(cell: PanelCell, key: string, held: boolean): Promise<void> {
    if (held) return;

    try {
      await navigator.clipboard.writeText(cell.copy);
    } catch {
      this.notifications.showError('Could not copy the value.');
      return;
    }
    this.announcer.announce(`${cell.name} copied`);
    this.copied$.next(key);
  }

  /** Esc clears the search first; the next one goes on to the shortcuts, which leave for the tree. */
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.query$.value) {
      event.preventDefault();
      this.clearSearch();
    }
  }

  /** The list is one Tab stop: up and down go over the rows, left and right over the values of a row. */
  onListKeydown(event: KeyboardEvent, list: HTMLElement): void {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;

    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-cell]');
    const row = cell?.closest<HTMLElement>('[data-row]');
    if (!cell || !row) return;

    const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-row]'));
    const cells = cellsOf(row);
    const at = rows.indexOf(row);
    const column = cells.indexOf(cell);
    const inRow = (target: HTMLElement | undefined): HTMLElement | undefined => {
      const others = target ? cellsOf(target) : [];
      return others[Math.min(column, others.length - 1)];
    };

    const targets: Record<string, () => HTMLElement | undefined> = {
      ArrowUp: () => inRow(rows[at - 1]),
      ArrowDown: () => inRow(rows[at + 1]),
      ArrowLeft: () => cells[column - 1],
      ArrowRight: () => cells[column + 1],
      Home: () => inRow(rows[0]),
      End: () => inRow(rows[rows.length - 1])
    };
    const target = targets[event.key];
    if (!target) return;

    event.preventDefault();
    this.focusCell(target());
  }

  onFocusIn(event: FocusEvent): void {
    const element = event.target as HTMLElement;
    this.lastFocused = element;
    if (element.matches('[data-cell]')) {
      if (this.tabStop) setTabIndex(this.tabStop, -1);
      setTabIndex(element, 0);
      this.tabStop = element;
    }
  }

  onFocusOut(event: FocusEvent): void {
    // Not set for an element that is removed: then the focus is brought back
    if (event.relatedTarget && !this.host.contains(event.relatedTarget as Node)) {
      this.lastFocused = null;
    }
  }

  private focusCell(cell: HTMLElement | undefined): void {
    cell?.focus();
  }

  private keepOneTabStop(): void {
    const cells = Array.from(this.body?.nativeElement.querySelectorAll<HTMLElement>('[data-cell]') ?? []);
    if (!this.tabStop || !cells.includes(this.tabStop)) {
      this.tabStop = cells[0] ?? null;
    }
    for (const cell of cells) {
      setTabIndex(cell, cell === this.tabStop ? 0 : -1);
    }
  }

  // A button of the panel can go away while it has the focus, for example "Try again" or a row of the node before
  private keepFocus(): void {
    if (this.lastFocused && !this.lastFocused.isConnected) {
      this.lastFocused = null;
      if (document.activeElement === document.body) {
        this.focusSearch();
      }
    }
  }

  /** Another table or column: the search and the long lists start again, at the top. */
  private startOver(state: Shown | null): void {
    const subject = state && !state.held ? state.subject : null;
    if (!subject) return;

    const key = `${subject.kind}|${subject.table}|${subject.name}`.toLowerCase();
    if (key === this.shownSubject) return;

    const first = !this.shownSubject;
    this.shownSubject = key;
    if (!first) {
      this.setQuery('');
      if (this.body) this.body.nativeElement.scrollTop = 0;
    }
  }

  private setCopied(key: string | null): void {
    this.copiedKey = key;
    this.cdr.markForCheck();
  }

  private shown$(): Observable<Shown | null> {
    const target$ = this.store.state$.pipe(
      map(state => metadataTargetOf(state.tree, state.selectedId)),
      distinctUntilChanged(sameTarget),
      scan((previous: { target: MetadataTarget; typed: boolean } | null, target) =>
        ({ target, typed: previous?.target.nodeId === target.nodeId }), null),
      debounce(change => change!.typed ? timer(TYPING_PAUSE) : of(0)),
      map(change => change!.target),
      distinctUntilChanged(sameTarget)
    );

    return combineLatest([
      target$,
      this.session.environment$.pipe(map(environment => environment?.url ?? null), distinctUntilChanged()),
      this.signInState.needed$
    ]).pipe(
      switchMap(([target, environmentUrl, signInNeeded]) => {
        const blocked = blockedState(target, { hasEnvironment: !!environmentUrl, signInNeeded });
        if (blocked) return of(blocked);
        return target.kind === 'table' ? this.table$(subjectOf(target)) : this.column$(subjectOf(target));
      }),
      distinctUntilChanged((a, b) => a.kind === 'loading' && b.kind === 'loading'
        && a.subject.kind === b.subject.kind && a.subject.table === b.subject.table && a.subject.name === b.subject.name),
      // What was there stays for a moment, so that a quick answer does not flash
      switchMap(state => state.kind === 'loading'
        ? timer(LOADING_DELAY).pipe(map(() => ({ state, late: true })), startWith({ state, late: false }))
        : of({ state, late: true })),
      scan((previous: Shown | null, { state, late }) =>
        late ? { ...state, held: false } : previous && { ...previous, held: true }, null)
    );
  }

  private table$(subject: PanelSubject): Observable<PanelState> {
    return combineLatest([
      this.load$(() => this.details.getTable(subject.table), 'main'),
      this.load$<LinkEntityResponseModel>(() => this.links.getLinkEntities(subject.table), 'links')
    ]).pipe(map(([table, links]) => tableState(subject, table, links)));
  }

  private column$(subject: PanelSubject): Observable<PanelState> {
    return this.load$(() => this.details.getColumn(subject.table, subject.name), 'main').pipe(
      switchMap(column => {
        if (column.status === 'missing') {
          return this.load$(() => this.details.getTable(subject.table), 'main')
            .pipe(map(owner => columnState(subject, column, owner, null)));
        }

        const details = column.status === 'ready' ? column.value : null;
        if (!details || !CHOICE_TYPES.includes(details.attributeType)) {
          return of(columnState(subject, column, null, null));
        }
        return this.load$(() => this.choices$(subject.table, details), 'choices')
          .pipe(map(choices => columnState(subject, column, null, choices)));
      })
    );
  }

  private choices$(table: string, { attributeType, logicalName }: ColumnDetails): Observable<Choice[]> {
    switch (attributeType) {
      case AttributeType.BOOLEAN:
        return this.booleans.getBooleanValues(table, logicalName).pipe(map(values => values ? [values.true, values.false] : []));
      case AttributeType.STATE:
        return this.statuses.getStateOrStatusCodeValues(table, logicalName).pipe(map(states => states.map(({ value, label }) => ({ value, label }))));
      case AttributeType.STATUS:
        return combineLatest([
          this.statuses.getStateOrStatusCodeValues(table, logicalName),
          this.statuses.getStateOrStatusCodeValues(table, 'statecode')
        ]).pipe(map(([reasons, states]) => reasons.map(reason =>
          ({ value: reason.value, label: reason.label, stateName: states.find(state => state.value === reason.state)?.label }))));
      default:
        return this.picklists.getOptions(table, logicalName, attributeType);
    }
  }

  /** The request follows the environment and Reload, and is sent again with "Try again". */
  private load$<T>(request: () => Observable<T>, key: RetryKey): Observable<Load<T>> {
    return merge(this.retried$.pipe(filter(retried => retried === key)), this.details.changes$).pipe(
      startWith(undefined),
      switchMap(() => request().pipe(
        map((value): Load<T> => ({ status: 'ready', value })),
        catchError(error => of<Load<T>>({ status: error instanceof HttpErrorResponse && error.status === 404 ? 'missing' : 'failed' })),
        startWith<Load<T>>({ status: 'loading' })
      ))
    );
  }
}

// Every write restyles the button, also with the same value, and a long list has thousands of them
function setTabIndex(cell: HTMLElement, tabIndex: number): void {
  if (cell.getAttribute('tabindex') !== String(tabIndex)) {
    cell.tabIndex = tabIndex;
  }
}

function cellsOf(row: HTMLElement): HTMLElement[] {
  return row.matches('[data-cell]') ? [row] : Array.from(row.querySelectorAll<HTMLElement>('[data-cell]'));
}

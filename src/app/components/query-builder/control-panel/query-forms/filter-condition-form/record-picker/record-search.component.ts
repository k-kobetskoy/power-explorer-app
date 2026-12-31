import { CdkTrapFocus } from '@angular/cdk/a11y';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, inject, input, output, viewChild
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideSearch } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import { BehaviorSubject, Observable, Subject, combineLatest, of, timer } from 'rxjs';
import { catchError, distinctUntilChanged, map, scan, startWith, switchMap, take } from 'rxjs/operators';
import { SessionStore } from 'src/app/services/session-store';
import { recordIdOf } from '../../../../models/constants/value-format';
import { AttributeEntityService } from '../../../../services/entity-services/attribute-entity.service';
import { DataverseRecord, RECORD_PAGE_SIZE, RecordPage, RecordService, RecordTable } from '../../../../services/entity-services/record.service';
import { RecordColumn } from './record-column';

export const SEARCH_DELAY = 250;

export interface RecordPick {
  table: RecordTable;
  record: DataverseRecord;
}

type Status = 'loading' | 'done' | 'denied' | 'failed' | 'unnamed';

interface Search {
  table: RecordTable;
  term: string;
  status: Status;
  records: DataverseRecord[];
  more: boolean;
}

let panels = 0;

/**
 * The content of the search popover: the table, the text and the records that match it. The focus stays in the
 * search input, and the arrows move through the list (`aria-activedescendant`).
 */
@Component({
  selector: 'app-record-search',
  imports: [
    CdkTrapFocus, DatePipe, ReactiveFormsModule, NgIcon, HlmButtonImports, HlmInputGroupImports, HlmSelectImports, HlmSpinner, HlmToggleGroupImports
  ],
  providers: [provideIcons({ lucideCheck, lucideSearch })],
  templateUrl: './record-search.component.html',
  styleUrls: ['./record-search.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RecordSearchComponent implements OnInit {
  private readonly records = inject(RecordService);
  private readonly attributes = inject(AttributeEntityService);
  private readonly session = inject(SessionStore);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly column = input.required<RecordColumn>();
  readonly multiple = input(false);
  /** The ids the condition has. */
  readonly selected = input<ReadonlySet<string>>(new Set());
  readonly initialText = input('');
  /** The table of the current record, when it is known. */
  readonly currentTable = input<string>();

  readonly picked = output<RecordPick>();
  /** Escape: the popover closes and the field takes the focus back. */
  readonly dismissed = output<void>();

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly listBox = viewChild<ElementRef<HTMLElement>>('rowList');

  readonly listId = `record-list-${++panels}`;
  readonly pageSize = RECORD_PAGE_SIZE;
  readonly term = new FormControl('', { nonNullable: true });
  private readonly chosen$ = new BehaviorSubject<string | undefined>(undefined);
  private readonly retry$ = new Subject<void>();

  tables: RecordTable[] = [];
  search: Search | null = null;
  active = 0;
  /** Read by screen readers: the live region is always in the panel. */
  announcement = '';
  /** Enter was pressed before the rows of the text arrived: the first of them is picked when they do. */
  private enterWaits = false;

  get environment(): boolean {
    return !!this.session.environment;
  }

  get table(): RecordTable | undefined {
    return this.search?.table;
  }

  get loading(): boolean {
    return this.search?.status === 'loading';
  }

  get rows(): DataverseRecord[] {
    return this.search && ['loading', 'done'].includes(this.search.status) ? this.search.records : [];
  }

  get activeId(): string | null {
    return this.rows[this.active] ? this.optionId(this.active) : null;
  }

  /** The text under the list area while there is no row to show. */
  get message(): string {
    if (!this.environment) return 'Connect to an environment to search the records.';

    const column = this.column();
    if (column.state === 'failed') return 'Could not load the tables of this column.';
    if (this.noTables) return 'The tables of this column are not available.';

    const search = this.search;
    if (!search || (search.status === 'loading' && !search.records.length)) return 'Loading the records…';

    const { label } = search.table;
    switch (search.status) {
      case 'unnamed': return 'The records of this table have no name. Paste a GUID instead.';
      case 'denied': return `You do not have access to the records of ${label}. A GUID can still be pasted.`;
      case 'failed': return `Could not load the records of ${label}.`;
      default: break;
    }

    if (search.records.length || search.status === 'loading') return '';
    if (recordIdOf(search.term)) return `No ${label} has this GUID.`;
    return search.term ? `No ${label} has “${search.term}” in its name.` : `${label} has no records.`;
  }

  get waiting(): boolean {
    const column = this.column();
    return this.environment && column.state !== 'failed' && !this.noTables
      && (column.state === 'loading' || !this.search || (this.loading && !this.search.records.length));
  }

  private get noTables(): boolean {
    const column = this.column();
    return column.state === 'ready' && !column.tables.length;
  }

  get canRetry(): boolean {
    return this.environment && (this.column().state === 'failed' || this.search?.status === 'failed');
  }

  constructor() {
    toObservable(this.column).pipe(takeUntilDestroyed()).subscribe(column => {
      this.tables = column.state === 'ready' ? column.tables : [];
      this.cdr.markForCheck();
    });
  }

  ngOnInit(): void {
    this.term.setValue(this.initialText());
    if (!this.environment) {
      this.term.disable();
    }

    const table$ = combineLatest([toObservable(this.column, { injector: this.injector }), this.chosen$]).pipe(
      map(([column, chosen]) => column.state === 'ready' ? this.startTable(column, chosen) : undefined),
      distinctUntilChanged((a, b) => a?.logicalName === b?.logicalName)
    );
    const term$ = this.term.valueChanges.pipe(startWith(this.term.value), map(term => term.trim()), distinctUntilChanged());

    let first = true;
    combineLatest([table$, term$, this.retry$.pipe(startWith(undefined))]).pipe(
      switchMap(([table, term]) => {
        if (!table || !this.environment) return of(null);

        const delay = first ? 0 : SEARCH_DELAY;
        first = false;
        const id = recordIdOf(term);
        const base = { table, term, records: [], more: false };
        if (!table.nameColumn && !id) return of<Search>({ ...base, status: 'unnamed' });

        return timer(delay).pipe(
          switchMap(() => this.hasCreatedOn$(table)),
          switchMap(createdOn => this.records.search(table, { term, id, createdOn })),
          map((page: RecordPage): Search => ({ ...base, ...page, status: 'done' })),
          catchError((error: unknown) => of<Search>({ ...base, status: error instanceof HttpErrorResponse && error.status === 403 ? 'denied' : 'failed' })),
          startWith<Search>({ ...base, status: 'loading' })
        );
      }),
      // The rows of the text before stay while the next ones load
      scan((previous: Search | null, next: Search | null) =>
        next?.status === 'loading' && previous && previous.table.logicalName === next.table.logicalName && ['loading', 'done'].includes(previous.status)
          ? { ...next, records: previous.records, more: previous.more }
          : next, null),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(search => this.show(search));

    afterNextRender(() => (this.searchInput()?.nativeElement.disabled ? this.panel() : this.searchInput()?.nativeElement)?.focus(), { injector: this.injector });
  }

  optionId(index: number): string {
    return `${this.listId}-${index}`;
  }

  chooseTable(logicalName: string | null | undefined): void {
    if (logicalName) {
      this.records.rememberTable(this.column().key, logicalName);
      this.chosen$.next(logicalName);
    }
  }

  focusSearch(): void {
    this.searchInput()?.nativeElement.focus();
  }

  readonly tableLabel = (logicalName: string): string => this.tables.find(table => table.logicalName === logicalName)?.label ?? logicalName;

  retry(): void {
    const column = this.column();
    if (column.state === 'failed') {
      column.retry();
    } else {
      this.retry$.next();
    }
    this.focusSearch();
  }

  onInput(): void {
    this.enterWaits = false;
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.enterWaits = false;
      this.activate(this.active + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      // The text may be ahead of the rows: the delay has not passed, or the answer is not there
      if (this.loading || this.term.value.trim() !== this.search?.term) {
        this.enterWaits = true;
      } else if (this.rows[this.active]) {
        this.choose(this.rows[this.active]);
      }
    }
  }

  onEscape(event: Event): void {
    // The open list of tables closes on this Escape, not the search
    if ((event.target as Element).closest('hlm-select-trigger [aria-expanded="true"]')) return;

    // Prevented and stopped: neither the shortcuts of the tab nor the overlay act on it too
    event.preventDefault();
    event.stopPropagation();
    this.dismissed.emit();
  }

  choose(record: DataverseRecord): void {
    const name = record.name || 'No name';
    if (this.multiple()) {
      this.announcement = `${this.selected().has(record.id) ? 'Removed' : 'Added'} ${name}.`;
    }
    this.picked.emit({ table: this.search!.table, record });
  }

  private activate(index: number): void {
    this.active = Math.min(Math.max(index, 0), Math.max(this.rows.length - 1, 0));
    this.cdr.markForCheck();
    afterNextRender(() => document.getElementById(this.optionId(this.active))?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
  }

  private show(search: Search | null): void {
    this.search = search;
    if (search?.status !== 'loading') {
      this.active = 0;
      const list = this.listBox()?.nativeElement;
      if (list) {
        list.scrollTop = 0;
      }
      const count = search?.records.length;
      this.announcement = count ? (search.more ? `First ${count} records` : `${count} ${count === 1 ? 'record' : 'records'}`) : this.message;
      const waited = this.enterWaits;
      this.enterWaits = false;
      if (waited && search?.status === 'done' && search.records[0]) {
        this.choose(search.records[0]);
      }
    }
    this.cdr.markForCheck();
  }

  private startTable({ key, tables }: RecordColumn & { state: 'ready' }, chosen: string | undefined): RecordTable | undefined {
    const wanted = [chosen, this.currentTable(), this.records.lastTableOf(key)];
    return wanted.map(name => tables.find(table => table.logicalName === name?.toLowerCase())).find(Boolean) ?? tables[0];
  }

  // Asking for a column the table does not have fails the whole request
  private hasCreatedOn$(table: RecordTable): Observable<boolean> {
    return this.attributes.getAttributes(table.logicalName).pipe(
      map(columns => columns.some(column => column.logicalName === 'createdon')),
      take(1),
      catchError(() => of(false))
    );
  }

  private panel(): HTMLElement | null {
    return this.host.querySelector<HTMLElement>('[data-record-panel]');
  }
}

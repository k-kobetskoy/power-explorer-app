import { Component, OnInit, OnDestroy, ViewEncapsulation, ChangeDetectionStrategy, ElementRef, ViewChild, Output, EventEmitter, Injector, NgZone, HostListener, afterNextRender, computed, inject, signal, Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { CdkDrag, CdkDragPreview, CdkDropList, Point } from '@angular/cdk/drag-drop';
import { CdkContextMenuTrigger } from '@angular/cdk/menu';
import { map, takeUntil, Subject, BehaviorSubject, debounceTime, of, switchMap, timer } from 'rxjs';
import { ExecutionState, MatTableRawData, QueryContinuation, TotalRecordCount, XmlExecutorService } from '../services/xml-executor.service';
import { ResultColumn, ResultRow, buildResultModel, headerTooltip, ROW_NUMBER_COLUMN } from '../services/result-table/result-rows';
import { RAW_PANEL_MAX_WIDTH, rawPanelInitialWidth } from './raw-panel-width';
import { rowCountLabel } from './row-count-label';
import { queryTimeLabel } from './query-time-label';
import { LoadAnnouncer } from './load-announcer';
import {
  CELL_EMPTY, COPIED_LINKED_RECORD, COPIED_VALUE, COPY_LINK_FAILED, COPY_ROWS_FAILED, COPY_VALUE_FAILED, CSV_FAILED, CUT_OFF_NOTICE,
  ENVIRONMENT_CHANGED, FILTER_CLEARED, LAYOUT_RESET, LOADED_ROWS_ONLY, NO_RECORD_ID, PAUSED_NOTICE, RowScope, SELECTION_CLEARED,
  STILL_LOADING, STOPPED_BEFORE_ROWS, columnHidden, columnMoved, columnShown, columnWidth, columnsShown, copiedLookupLink,
  copiedRecordLink, copiedRows, copyAllLabel, copyRowsLabel, copySelectedLabel, exportLabel, exportingRows, hiddenColumnsLeftOut,
  matchCount, matchesAnnouncement, noMatch, onlyLoadedSearched, rowsSelected
} from './result-messages';
import {
  COLUMN_WIDTH_STEP, ColumnLayout, DEFAULT_LAYOUT, MAX_FITTED_WIDTH, MAX_NEW_COLUMN_WIDTH, clampWidth, isDefaultLayout, moveColumn,
  orderedIds, setHidden, setWidths, shownIds
} from './column-layout';
import { matchingRows, searchTexts } from './row-filter';
import { contentWidth, headerCells, scrollCellIntoView, scrollHeaderIntoView } from './header-geometry';
import { NO_SELECTION, RowSelection, inTableOrder, selectAll, selectOnly, selectRange, toggleRow } from './row-selection';
import { CsvSeparator, ExportColumn, csvFileName, toCsv, toTsv } from './row-export';
import { cellAfterKey } from './grid-keys';
import { CopyFeedback } from './copy-feedback';
import { FileService } from '../../../services/file.service';
import { CsvSeparatorService } from '../../../services/csv-separator.service';
import { NotificationService } from '../../../services/notification.service';
import { isMacPlatform, keysLabel, matchesKeys } from '../services/shortcuts/shortcut-table';
import { HeaderDrag, TableElements } from './header-drag';
import { followResize } from './follow-resize';
import { ColumnListComponent, ColumnVisibilityChange, ListedColumn } from './column-list.component';
import { TabActivity } from '../../../tabs/tab-activity';
import { QueryActionsService } from '../services/shortcuts/query-actions.service';
import { DEFAULT_PAGE_SIZE_OPTIONS, FALLBACK_PAGE_SIZE, PageSizePreference, fitPageSize } from './page-size';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { HlmProgress, HlmProgressIndicator } from '@spartan-ng/helm/progress';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmPopoverImports } from '@spartan-ng/helm/popover';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowDownToLine, lucideArrowLeft, lucideArrowLeftToLine, lucideArrowRight, lucideArrowRightToLine, lucideBanknote, lucideCalendar, lucideCheck, lucideChevronDown, lucideChevronLeft, lucideChevronRight, lucideChevronsLeft, lucideChevronsRight, lucideColumns3, lucideCopy, lucideDownload, lucideEyeOff, lucideHash, lucideKeyRound, lucideLink, lucideList, lucideMoveHorizontal, lucideRows3, lucideSearch, lucideText, lucideToggleLeft, lucideType, lucideX } from '@ng-icons/lucide';
import { STATUS_ICONS } from '../../shared/status-icons';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ExternalLinkService } from '../../../services/external-link.service';
import { SessionStore } from 'src/app/services/session-store';
import { RawContent, RawResultPanelComponent } from '../../raw-result-panel/raw-result-panel.component';
import { AngularSplitModule } from 'angular-split';
import { ResultValueFormatService } from 'src/app/services/result-value-format.service';
import { ResultHeaderType, ResultHeaderTypeService } from 'src/app/services/result-header-type.service';

/** How long after the last key the filter is applied */
export const FILTER_DELAY_MS = 150;
/** How long the filter has to rest before a screen reader hears the count */
export const FILTER_ANNOUNCE_DELAY_MS = 500;
/** A range that grows by the keys is told once, this long after the last key */
export const SELECTION_ANNOUNCE_DELAY_MS = 500;

let instances = 0;

/** A move to another page or page size; the page index counts from 0. */
export interface PageChange {
  pageIndex: number;
  pageSize: number;
  length: number;
}

/** A cell of the body: the number of its row and the key of its column */
interface GridCell {
  row: number;
  column: string;
}

/** What Ctrl+C takes: the value of one cell, or the selected rows */
type CopyTarget = { row: ResultRow; column: string } | 'rows' | null;

/** The view options the strip above the table shows; the table owns them */
export interface ResultViewOptions {
  showFormattedValues: boolean;
  rawPanelOpen: boolean;
}

@Component({
    selector: 'app-result-table',
    imports: [
        CommonModule,
        FormsModule,
        HlmButtonImports,
        HlmSelectImports,
        HlmTooltip,
        HlmTableImports,
        HlmProgress,
        HlmProgressIndicator,
        NgIcon,
        RawResultPanelComponent,
        AngularSplitModule,
        CdkContextMenuTrigger,
        CdkDrag,
        CdkDragPreview,
        CdkDropList,
        HlmDropdownMenuImports,
        HlmInputGroupImports,
        HlmPopoverImports,
        ColumnListComponent,
    ],
    providers: [LoadAnnouncer, CopyFeedback, provideIcons({
        lucideArrowLeft, lucideArrowLeftToLine, lucideArrowRight, lucideArrowRightToLine, lucideColumns3, lucideEyeOff,
        lucideMoveHorizontal, lucideSearch, lucideX,
        lucideArrowDownToLine, lucideCheck, lucideChevronDown, lucideCopy, lucideDownload, lucideRows3,
        lucideType, lucideText, lucideHash, lucideBanknote, lucideToggleLeft, lucideCalendar, lucideLink, lucideKeyRound, lucideList,
        lucideChevronsLeft, lucideChevronLeft, lucideChevronRight, lucideChevronsRight, ...STATUS_ICONS
    })],
    templateUrl: './result-table.component.html',
    styleUrls: ['./result-table.component.css'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResultTableComponent implements OnInit, OnDestroy {
  /** The row number column, for the template */
  readonly rowNumberColumn = ROW_NUMBER_COLUMN;

  readonly closedPanel = signal(true);
  /** Width of the raw panel in pixels, set each time the panel opens */
  readonly rawPanelSize = signal(RAW_PANEL_MAX_WIDTH);

  readonly selection = signal<RowSelection>(NO_SELECTION);
  readonly selectedCount = computed(() => this.selection().rows.size);
  /** The outlined cell: its row and, below, its column */
  readonly selectedOverflowCell = signal<ResultRow | null>(null);
  readonly selectedColumn = signal<string | null>(null);

  /** Toggle for formatted/raw values */
  readonly showFormattedValues = signal(true);

  /** The strip above the table shows these; it is told on every change, and tells the table through the setters below */
  @Output() viewOptionsChange = new EventEmitter<ResultViewOptions>();

  /** How the header shows the type of a column */
  readonly headerType = signal<ResultHeaderType>('icon');

  /** The result that is shown, null while there is none */
  private readonly result = signal<MatTableRawData | null>(null);
  /** Rows and headers, worked out once per result; the formatted/raw toggle only picks from them */
  private readonly model = computed(() => { const result = this.result(); return result ? buildResultModel(result) : null; });

  /** The message shown instead of the table: no query run yet, or no rows */
  readonly placeholder = signal('');
  readonly dataSource = computed(() => this.model()?.rows ?? []);

  // The layout of the columns. It is kept while the query asks for the same columns
  private readonly layout = signal<ColumnLayout>(DEFAULT_LAYOUT);
  private columnSet: string | undefined;
  /** Widths held only while the filter is on, so that the columns do not jump with every letter */
  private readonly filterWidths = signal<ReadonlyMap<string, number>>(new Map());

  /** The columns of the result without "#" */
  private readonly dataColumns = computed(() => this.model()?.columns.slice(1) ?? []);
  private readonly presentIds = computed(() => this.dataColumns().map(column => column.id));
  private readonly orderedColumns = computed(() => {
    const byId = new Map(this.dataColumns().map(column => [column.id, column]));
    return orderedIds(this.presentIds(), this.layout().order).map(id => byId.get(id)!);
  });
  private readonly shownColumns = computed(() => {
    const shown = new Set(shownIds(this.orderedColumns().map(column => column.id), this.layout().hidden));
    return this.orderedColumns().filter(column => shown.has(column.id));
  });
  /** The keys of the columns on screen, "#" first, in the order shown */
  readonly displayedColumns = computed(() => this.model()
    ? [ROW_NUMBER_COLUMN, ...this.shownColumns().map(column => column.key)]
    : []);
  /** The headers on screen, as the current toggle and header type show them */
  readonly headers = computed(() => {
    const model = this.model();
    if (!model) return [];

    const showFormatted = this.showFormattedValues();
    const includeType = this.headerType() === 'icon';
    const widths = this.layout().widths;
    const filterWidths = this.filterWidths();

    return [model.columns[0], ...this.shownColumns()].map(column => ({
      column,
      name: this.nameOf(column, showFormatted),
      tooltip: headerTooltip(column, showFormatted, includeType),
      width: widths.get(column.id) ?? filterWidths.get(column.id)
    }));
  });
  /** Every column for the Columns list, hidden ones in their places */
  readonly listedColumns = computed((): ListedColumn[] => {
    const showFormatted = this.showFormattedValues();
    const shown = new Set(this.shownColumns());

    return this.orderedColumns().map(column => ({
      id: column.id,
      name: this.nameOf(column, showFormatted),
      otherName: showFormatted ? column.secondName.formatted : column.secondName.raw,
      icon: column.description?.icon ?? null,
      hidden: !shown.has(column)
    }));
  });
  readonly columnCount = computed(() => this.dataColumns().length);
  readonly shownCount = computed(() => this.shownColumns().length);
  readonly hiddenCount = computed(() => this.columnCount() - this.shownCount());
  readonly columnsLabel = computed(() => this.hiddenCount() ? `Columns, ${this.hiddenCount()} hidden` : 'Columns');
  readonly canResetLayout = computed(() => !isDefaultLayout(this.layout()));

  // The quick filter
  /** The text in the field */
  readonly filterText = signal('');
  /** The text the rows are filtered by: trimmed, a moment after the last key */
  readonly filter = signal('');
  private readonly isFiltering = computed(() => this.filter() !== '');
  /** The same list while the same columns are shown, whatever their order and widths */
  private readonly searchedKeys = computed(() => this.shownColumns().map(column => column.key), {
    equal: (first, second) => first.length === second.length && first.every(key => second.includes(key))
  });
  private readonly searchedTexts = computed(() => this.isFiltering()
    ? searchTexts(this.dataSource(), this.searchedKeys(), this.showFormattedValues())
    : null);
  readonly filteredRows = computed(() => {
    const texts = this.searchedTexts();
    return texts ? matchingRows(this.dataSource(), texts, this.filter()) : this.dataSource();
  });
  /** Whether the columns have set widths */
  readonly pinned = computed(() => this.layout().widths.size > 0 || this.isFiltering());
  /** The row with the filter; it stays while the query runs again */
  readonly showToolbar = signal(false);

  // Pagination
  readonly pageSize = signal(FALLBACK_PAGE_SIZE);
  readonly pageSizeOptions = signal<number[]>([...DEFAULT_PAGE_SIZE_OPTIONS]);
  readonly pageIndex = signal(0);
  readonly totalRows = computed(() => this.dataSource().length);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filteredRows().length / this.pageSize())));
  readonly paginatedData = computed(() => {
    const start = this.pageIndex() * this.pageSize();
    return this.filteredRows().slice(start, start + this.pageSize());
  });

  /** The footer counts the selected rows when they are more than one, or when the only one is on another page */
  readonly selectionInFooter = computed(() => this.selectedCount() > 1
    || this.selectedCount() === 1 && !this.paginatedData().some(row => this.selection().rows.has(row)));

  // The keyboard moves over the body of the table; one of its cells is reached by Tab
  private readonly activeCell = signal<GridCell | null>(null);
  readonly tabStopCell = computed((): GridCell | null => {
    const rows = this.paginatedData();
    const columns = this.displayedColumns();
    const active = this.activeCell();
    if (!rows.length) return null;

    return {
      row: rows.some(row => row.number === active?.row) ? active!.row : rows[0].number,
      column: active && columns.includes(active.column) ? active.column : columns[0]
    };
  });

  // BehaviorSubject for raw result panel
  dataSourceSubject = new BehaviorSubject<RawContent | null>(null);
  rawDataverseResult = new BehaviorSubject<any>(null);

  readonly isLoading = signal(false);
  readonly hasError = signal(false);
  readonly errorMessage = signal('');

  // Set while Dataverse has more rows than the table holds
  readonly continuation = signal<QueryContinuation | null>(null);
  readonly isLoadingMore = signal(false);
  readonly isLoadingAll = signal(false);
  readonly isBusy = computed(() => this.isLoadingMore() || this.isLoadingAll());
  /** Set only when the query asked for the count */
  readonly totalRecordCount = signal<TotalRecordCount | null>(null);
  /** While Load all runs the table keeps its rows, and the count runs ahead of it */
  private readonly receivedCount = signal<number | null>(null);
  readonly rowCountText = computed(() => rowCountLabel(this.receivedCount() ?? this.totalRows(), this.totalRecordCount()));
  private readonly queryTimeMs = signal<number | null>(null);
  readonly queryTime = computed(() => {
    const milliseconds = this.queryTimeMs();
    return milliseconds === null ? '' : queryTimeLabel(milliseconds);
  });
  private readonly isPaused = signal(false);
  private readonly isCutOff = signal(false);
  /** Why the loading stopped short of the end, when it was not the user */
  readonly notice = computed(() => this.isPaused() ? PAUSED_NOTICE : this.isCutOff() ? CUT_OFF_NOTICE : '');
  private executionId: number | undefined;

  private readonly environmentUrl: Signal<string | undefined>;
  /** The query has rows that are not loaded */
  private readonly isPartial = computed(() => this.continuation() !== null || this.isCutOff());
  readonly filterLabel = computed(() => this.isPartial() ? 'Filter loaded rows' : 'Filter rows');
  readonly matchCountText = computed(() => this.isFiltering() && this.totalRows()
    ? matchCount(this.filteredRows().length, this.totalRows(), this.isPartial())
    : '');
  readonly noMatchText = computed(() => this.isFiltering() && this.totalRows() && !this.filteredRows().length
    ? noMatch(this.filter(), this.isPartial())
    : '');
  readonly onlyLoadedText = computed(() => this.isPartial() ? onlyLoadedSearched(this.totalRows()) : '');

  // Copying and export
  readonly instance = ++instances;
  readonly copyShortcut = keysLabel('Mod+C', isMacPlatform());
  readonly menuNoteId = `result-export-note-${this.instance}`;
  readonly noRecordId = `result-no-record-${this.instance}`;
  readonly noRecordText = NO_RECORD_ID;
  readonly environmentChangedText = ENVIRONMENT_CHANGED;
  /** The cell the menu was opened on; its column is null beside the last column */
  readonly menuCell = signal<{ row: ResultRow; column: string | null } | null>(null);

  /** What the Export menu offers */
  readonly exportMenu = computed(() => {
    const count = this.filteredRows().length;
    const scope: RowScope = this.isFiltering() ? 'matching' : this.isPartial() ? 'loaded' : 'all';
    // while rows arrive, the result is incomplete in a way that the file would not tell
    const unavailable = this.isBusy() || !count;
    const canLoadAll = !this.isBusy() && !this.isCutOff() && !!this.continuation() && this.canLoadMore();
    const note = this.isBusy() ? STILL_LOADING
      : this.isCutOff() ? CUT_OFF_NOTICE
        : !this.continuation() ? ''
          : this.canLoadMore() ? LOADED_ROWS_ONLY : ENVIRONMENT_CHANGED;

    return {
      copyAll: copyAllLabel(count, scope),
      csv: exportLabel(count, scope),
      unavailable,
      note,
      canLoadAll,
      hidden: this.hiddenCount() ? hiddenColumnsLeftOut(this.hiddenCount()) : ''
    };
  });
  readonly copySelectedText = computed(() => copySelectedLabel(this.selectedCount()));

  // The header
  readonly headerHintId = `result-column-hint-${this.instance}`;
  /** The header that Tab reaches */
  private readonly activeHeader = signal<string | null>(null);
  readonly tabStop = computed(() => {
    const active = this.activeHeader();
    return this.shownColumns().some(column => column.id === active) ? active : this.shownColumns()[0]?.id;
  });
  readonly resizedColumn = signal<string | null>(null);
  private endResize: (() => void) | null = null;
  /** The preview of a dragged header hangs at the pointer, whatever the width of the column */
  readonly previewAtPointer = ({ x, y }: Point): Point => ({ x: x - 12, y: y - 14 });

  private readonly filterInput$ = new Subject<{ text: string; now: boolean }>();
  private readonly filterTyped$ = new Subject<void>();
  /** The delay before the count of the selected rows is told */
  private readonly selectionChanged$ = new Subject<number>();

  private readonly announcer = inject(LiveAnnouncer);
  private readonly tab = inject(TabActivity);
  readonly headerDrag = new HeaderDrag(inject(NgZone), () => this.elements());
  private readonly queryActions = inject(QueryActionsService, { optional: true });
  readonly feedback = inject(CopyFeedback);
  private readonly fileService = inject(FileService);
  private readonly csvSeparatorService = inject(CsvSeparatorService);
  private readonly notifications = inject(NotificationService);
  private readonly isMac = isMacPlatform();
  private unregisterFilterKey: (() => void) | undefined;

  /** Whether more rows can be loaded depends on the active environment */
  readonly canLoadMore = computed(() => this.environmentUrl() === this.continuation()?.environmentUrl);

  @ViewChild('resultView', { static: true }) private resultView: ElementRef<HTMLElement>;
  @ViewChild('resultSplit', { read: ElementRef }) private resultSplit: ElementRef<HTMLElement>;
  @ViewChild('tableScroll') private tableScroll: ElementRef<HTMLElement>;
  @ViewChild('footerRows') private footerRows?: ElementRef<HTMLElement>;
  @ViewChild('tableFrame') private tableFrame?: ElementRef<HTMLElement>;
  @ViewChild('filterInput') private filterInput?: ElementRef<HTMLInputElement>;

  private destroy$ = new Subject<void>();

  constructor(
    private xmlExecutor: XmlExecutorService,
    private externalLinkService: ExternalLinkService,
    private pageSizePreference: PageSizePreference,
    private headerTypeService: ResultHeaderTypeService,
    private valueFormatService: ResultValueFormatService,
    private injector: Injector,
    private loadAnnouncer: LoadAnnouncer,
    session: SessionStore
  ) {
    this.environmentUrl = toSignal(session.environment$.pipe(map(environment => environment?.url)));
  }

  // A hidden panel cannot be measured: the widths it still needs are taken when it is shown
  private readonly panelSize = new ResizeObserver(() => this.fitMissingWidths());

  ngOnInit() {
    this.panelSize.observe(this.resultView.nativeElement);

    // Emits the starting mode at once, then follows the setting
    this.valueFormatService.format$
      .pipe(takeUntil(this.destroy$))
      .subscribe(format => this.setShowFormattedValues(format === 'formatted'));

    this.headerTypeService.type$
      .pipe(takeUntil(this.destroy$))
      .subscribe(type => this.headerType.set(type));

    this.rawDataverseResult = this.xmlExecutor.getRawDataverseRawResult();

    this.rawDataverseResult
      .pipe(takeUntil(this.destroy$))
      // an answer that comes while more rows load is the one before with those rows added
      .subscribe(result => this.dataSourceSubject.next({ json: result, kind: this.isBusy() ? 'moreRows' : 'answer' }));

    this.filterInput$.pipe(
      switchMap(({ text, now }) => now ? of(text) : timer(FILTER_DELAY_MS).pipe(map(() => text))),
      takeUntil(this.destroy$)
    ).subscribe(text => this.applyFilter(text.trim()));
    this.filterTyped$.pipe(debounceTime(FILTER_ANNOUNCE_DELAY_MS), takeUntil(this.destroy$))
      .subscribe(() => this.announceMatches());
    this.selectionChanged$.pipe(switchMap(delay => delay ? timer(delay) : of(0)), takeUntil(this.destroy$))
      .subscribe(() => this.announce(this.selectedCount() ? rowsSelected(this.selectedCount()) : SELECTION_CLEARED));

    // The key works while the field is on screen and does not have the focus: a second press goes to the browser
    this.unregisterFilterKey = this.queryActions?.register('filter-rows', {
      canRun: () => {
        const field = this.filterInput?.nativeElement;
        return !!field && field.checkVisibility() && document.activeElement !== field;
      },
      run: () => this.filterInput!.nativeElement.select()
    });

    // The table is drawn from the execution state only
    this.xmlExecutor.state$
      .pipe(takeUntil(this.destroy$))
      .subscribe(state => this.applyState(state));
  }

  ngOnDestroy() {
    this.unregisterFilterKey?.();
    this.endResize?.();
    this.headerDrag.release();
    this.panelSize.disconnect();
    this.destroy$.next();
    this.destroy$.complete();
  }

  private applyState(state: ExecutionState) {
    this.keepFocusInFooter();
    this.loadAnnouncer.follow(state);

    const failed = state.status === 'requestError' || state.status === 'processingError';
    this.isLoading.set(state.status === 'loading');
    if (state.status !== 'loading') {
      this.showToolbar.set(state.status === 'rows');
    }
    this.hasError.set(failed);
    this.errorMessage.set(failed ? state.message : '');

    if (state.status === 'rows') {
      this.continuation.set(state.continuation ?? null);
      this.totalRecordCount.set(state.totalRecordCount ?? null);
      this.isLoadingMore.set(!!state.isLoadingMore);
      this.isLoadingAll.set(!!state.isLoadingAll);
      this.receivedCount.set(state.isLoadingAll ? state.continuation!.receivedRows.length : null);
      this.queryTimeMs.set(state.queryTimeMs ?? null);
      this.isPaused.set(!!state.isPaused);
      this.isCutOff.set(!!state.isCutOff);
      if (state.loadMoreError) {
        this.hasError.set(true);
        this.errorMessage.set(state.loadMoreError.message);
      }

      // further states of the same execution keep the page the user is on
      const isSameExecution = state.executionId !== undefined && state.executionId === this.executionId;
      if (!isSameExecution || state.result !== this.result()) {
        this.executionId = state.executionId;
        this.processResultData(state.result, isSameExecution);
      }
    } else {
      this.clearResult();
      this.placeholder.set(state.status === 'idle' ? 'No results available'
        : state.status === 'empty' ? 'No results'
          : state.status === 'stopped' ? STOPPED_BEFORE_ROWS : '');
    }
  }

  loadMore() {
    this.xmlExecutor.loadMore();
  }

  loadAll() {
    this.xmlExecutor.loadAll();
  }

  /** A focused Load button that goes away leaves the focus to the count, not to the page */
  private keepFocusInFooter() {
    const footer = this.footerRows?.nativeElement;
    const focused = footer?.ownerDocument.activeElement;
    if (!focused || focused === footer || !footer.contains(focused)) {
      return;
    }

    afterNextRender(() => {
      if (!focused.isConnected) {
        this.footerRows?.nativeElement.focus();
      }
    }, { injector: this.injector });
  }

  private clearResult() {
    this.continuation.set(null);
    this.totalRecordCount.set(null);
    this.isLoadingMore.set(false);
    this.isLoadingAll.set(false);
    this.receivedCount.set(null);
    this.queryTimeMs.set(null);
    this.isPaused.set(false);
    this.isCutOff.set(false);
    this.cancelHeaderGestures();
    this.result.set(null);
    this.dropSelection();
    this.feedback.clear();
    this.activeCell.set(null);
    this.pageIndex.set(0);
    this.placeholder.set('');
  }

  private processResultData(result: MatTableRawData, keepPage: boolean) {
    this.dropSelection();
    this.placeholder.set('');
    this.cancelHeaderGestures();
    this.followColumns(result);

    if (!keepPage) {
      // Reset to first page, unless rows were only appended
      this.pageIndex.set(0);
      this.activeCell.set(null);
      if (this.pageSizePreference.userPageSize) {
        this.setPageSize(this.pageSizePreference.userPageSize);
      }
    }
    this.result.set(result);

    if (!keepPage) {
      // the table is on screen after the next render and can be measured
      afterNextRender(() => this.fitPageSizeToTable(), { injector: this.injector });
    }
    this.pinMissingWidths();
  }

  /** A query that asks for other columns starts with its own layout and no filter */
  private followColumns(result: MatTableRawData) {
    const columnSet = result.columnSet ?? JSON.stringify(Object.keys(result.header));
    if (columnSet === this.columnSet) return;

    this.columnSet = columnSet;
    this.layout.set(DEFAULT_LAYOUT);
    this.filterWidths.set(new Map());
    this.activeHeader.set(null);
    this.filterText.set('');
    this.filter.set('');
    this.filterInput$.next({ text: '', now: true });
  }

  private fitPageSizeToTable() {
    const container = this.tableScroll?.nativeElement;
    const row = container?.querySelector('tr.result-row');

    if (!row || this.pageSizePreference.userPageSize) {
      return;
    }

    const headerHeight = container.querySelector('tr.result-header-row')?.getBoundingClientRect().height ?? 0;
    // clientHeight leaves out a horizontal scrollbar; 0 means the panel is not shown
    const rowsAreaHeight = container.clientHeight ? Math.max(1, container.clientHeight - headerHeight) : 0;

    this.setPageSize(fitPageSize(rowsAreaHeight, row.getBoundingClientRect().height));
  }

  private setPageSize(pageSize: number) {
    this.pageSize.set(pageSize);
    // the page size select shows an empty selection for a size that is not among the options
    this.pageSizeOptions.set([...new Set([...DEFAULT_PAGE_SIZE_OPTIONS, pageSize])].sort((a, b) => a - b));
  }

  // Selection

  /** A click on a row or on one of its cells, with the modifiers of a file manager */
  onRowClick(row: ResultRow, event: MouseEvent) {
    const cell = (event.target as HTMLElement).closest('td');
    // the filler beside the last column has no key
    const column = cell ? this.displayedColumns()[cell.cellIndex] : undefined;

    // a click that ends a selection of text is not a click on the row
    if (!event.shiftKey && this.selectedText(this.table())) return;
    // a press with Shift does not move the focus by itself
    cell?.focus({ preventScroll: true });

    if (event.shiftKey) {
      this.clearOutline();
      this.select(selectRange(this.selection(), this.filteredRows(), row));
    } else if (event.ctrlKey || event.metaKey) {
      this.toggleSelected(row);
    } else {
      this.pickCell(row, column);
    }
  }

  /** A press with Shift would also select the text between the two places */
  onRowsMouseDown(event: MouseEvent) {
    if (event.shiftKey) {
      event.preventDefault();
      window.getSelection()?.removeAllRanges();
    }
  }

  /** A plain click or Enter: the row alone, with its cell outlined; on the outlined cell again, nothing */
  private pickCell(row: ResultRow, column: string | undefined) {
    if (column && this.selectedOverflowCell() === row && this.selectedColumn() === column) {
      this.clearSelection();
      return;
    }

    this.outline(row, column);
    this.select(selectOnly(row));
  }

  private toggleSelected(row: ResultRow) {
    this.clearOutline();
    this.select(toggleRow(this.selection(), row));
  }

  clearSelection() {
    this.clearOutline();
    this.select(NO_SELECTION);
  }

  /** The button of the footer goes away with the selection: the focus goes back to the table */
  clearSelectionFromFooter() {
    const stop = this.tabStopCell();
    const cell = stop && this.cellElement(stop);
    (cell ?? this.footerRows?.nativeElement)?.focus({ preventScroll: true });
    this.clearSelection();
  }

  onTableEscape(event: Event) {
    if (!this.selectedCount() && !this.selectedOverflowCell()) return;
    event.preventDefault();
    this.clearSelection();
  }

  private outline(row: ResultRow, column: string | undefined) {
    this.selectedOverflowCell.set(column ? row : null);
    this.selectedColumn.set(column ?? null);
  }

  private clearOutline() {
    this.outline(null!, undefined);
  }

  /** A change the user asked for: the screen reader hears the new count */
  private select(selection: RowSelection, announceDelay = 0) {
    if (this.setSelection(selection)) {
      this.selectionChanged$.next(announceDelay);
    }
  }

  /** The rows changed under the selection: it goes without a word */
  private dropSelection() {
    this.clearOutline();
    this.setSelection(NO_SELECTION);
  }

  /** Returns whether other rows are selected now */
  private setSelection(selection: RowSelection): boolean {
    const before = this.selection().rows;
    this.selection.set(selection);
    const changed = before.size !== selection.rows.size || [...selection.rows].some(row => !before.has(row));
    if (changed) {
      this.showInRawPanel();
    }
    return changed;
  }

  /** The raw panel shows the selected row, the selected rows as a list, or without them the whole answer */
  private showInRawPanel() {
    const rows = this.selectedRows();
    this.dataSourceSubject.next(rows.length === 0 ? { json: this.rawDataverseResult.value, kind: 'answer' }
      : { json: rows.length === 1 ? rows[0].rowData.rowJson : rows.map(row => row.rowData.rowJson), kind: 'selection' });
  }

  private selectedRows(): ResultRow[] {
    return this.selection().rows.size ? inTableOrder(this.selection(), this.filteredRows()) : [];
  }

  // The keys of the body

  onCellFocus(event: FocusEvent) {
    const cell = (event.target as HTMLElement).closest('td');
    const column = cell && this.displayedColumns()[cell.cellIndex];
    if (column) {
      this.activeCell.set({ row: this.rowOf(cell!).number, column });
    }
  }

  onGridKey(event: KeyboardEvent) {
    const cell = (event.target as HTMLElement).closest('td');
    const column = cell && this.displayedColumns()[cell.cellIndex];
    if (!column || event.altKey) return;

    const row = this.rowOf(cell!);
    const mod = event.ctrlKey || event.metaKey;
    const plain = !mod && !event.shiftKey;
    const from = { row: this.paginatedData().indexOf(row), column: cell!.cellIndex };
    const to = cellAfterKey(event.key, mod, from, this.paginatedData().length, this.displayedColumns().length);

    if (to) {
      const upOrDown = event.key === 'ArrowUp' || event.key === 'ArrowDown';
      // with Shift only the range of rows grows, up or down
      if (!event.shiftKey || upOrDown) {
        if (event.shiftKey) {
          this.extendRange(row, this.paginatedData()[to.row]);
        }
        this.focusCell({ row: this.paginatedData()[to.row].number, column: this.displayedColumns()[to.column] });
      }
    } else if (plain && (event.key === 'PageUp' || event.key === 'PageDown')) {
      this.turnPage(event.key === 'PageUp' ? -1 : 1, from.row, column);
    } else if (!mod && event.key === ' ') {
      this.toggleSelected(row);
    } else if (!event.shiftKey && matchesKeys('Mod+A', event, this.isMac)) {
      this.clearOutline();
      this.select(selectAll(this.selection(), this.filteredRows()));
    } else if (plain && event.key === 'Enter') {
      const link = column === ROW_NUMBER_COLUMN ? row.rowData.dataverseRowLink : row.cells[column].link;
      if (link) {
        this.openExternalLink(link);
      } else {
        this.pickCell(row, column);
      }
    } else if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) {
      const box = cell!.getBoundingClientRect();
      cell!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom }));
    } else {
      return;
    }
    // the keys would also scroll the table, or select the text of the page
    event.preventDefault();
  }

  /** Shift with an arrow: the range goes on from its anchor, or starts at a row that is not selected */
  private extendRange(from: ResultRow, to: ResultRow) {
    const selection = this.selection().rows.has(from) ? this.selection() : { rows: this.selection().rows, anchor: from };
    this.clearOutline();
    this.select(selectRange(selection, this.filteredRows(), to), SELECTION_ANNOUNCE_DELAY_MS);
  }

  private turnPage(step: -1 | 1, row: number, column: string) {
    const page = this.pageIndex() + step;
    if (page < 0 || page >= this.pageCount()) return;

    this.goToPage(page);
    const rows = this.paginatedData();
    this.activeCell.set({ row: rows[Math.min(row, rows.length - 1)].number, column });
    this.focusCell(this.activeCell()!, true);
  }

  private rowOf(cell: HTMLTableCellElement): ResultRow {
    return this.paginatedData()[(cell.parentElement as HTMLTableRowElement).sectionRowIndex];
  }

  private cellElement({ row, column }: GridCell): HTMLTableCellElement | undefined {
    const rowIndex = this.paginatedData().findIndex(other => other.number === row);
    return this.table()?.tBodies[0]?.rows[rowIndex]?.cells[this.displayedColumns().indexOf(column)];
  }

  /** `afterRender` for a cell that is not on screen yet */
  private focusCell(target: GridCell, afterRender = false) {
    const focus = () => {
      const cell = this.cellElement(target);
      if (cell) {
        cell.focus({ preventScroll: true });
        scrollCellIntoView(this.tableScroll.nativeElement, this.table()!, cell);
      }
    };
    if (afterRender) {
      afterNextRender(focus, { injector: this.injector });
    } else {
      focus();
    }
  }

  // The menu of a cell

  /** Runs before the menu of the row opens */
  onCellMenu(row: ResultRow, column: string | null) {
    if (!this.selection().rows.has(row)) {
      this.select(selectOnly(row));
    }
    this.outline(row, column ?? undefined);
    this.menuCell.set({ row, column });
  }

  onCellMenuClosed() {
    if (this.selectedCount() > 1) {
      this.clearOutline();
    }
    const focused = document.activeElement;
    const menuCell = this.menuCell();
    if (menuCell?.column && (!focused || focused === document.body || focused.closest('.cdk-overlay-container'))) {
      this.focusCell({ row: menuCell.row.number, column: menuCell.column });
    }
  }

  /** What the menu of a cell offers, and which of its items Ctrl+C does */
  cellMenuState(row: ResultRow, column: string | null) {
    const rows = this.selection().rows.has(row) ? this.selectedCount() : 1;
    const cell = column && column !== ROW_NUMBER_COLUMN ? row.cells[column] : null;
    const mode = this.showFormattedValues() ? 'formatted' : 'raw';
    const name = cell?.link ? row.rowData.attributes.get(column!)?.attributeFormattedValue : undefined;

    return {
      hasValue: !!cell,
      empty: !cell?.[mode].text,
      rowsLabel: copyRowsLabel(rows),
      lookupLink: cell?.link,
      lookupName: name ? String(name) : '',
      shortcut: rows > 1 || !cell ? 'rows' : cell[mode].text ? 'value' : null
    };
  }

  // Copying and export

  /** Ctrl+C, and the Copy of the menu bar, while the focus is in the result or in one of its menus */
  @HostListener('document:copy', ['$event'])
  onCopy(event: ClipboardEvent) {
    const focused = document.activeElement as HTMLElement | null;
    if (!focused || !event.clipboardData) return;
    // the menus show the key, but they are drawn outside of the result
    const inMenu = !!focused.closest(`[data-result-menu="${this.instance}"]`);
    if (!inMenu && !this.resultView.nativeElement.contains(focused)) return;
    // selected text, a field and the raw panel copy as they always do
    if (this.selectedText(document.body) || focused.closest('input, textarea, [contenteditable="true"], .raw-frame')) return;

    // with several rows the menu of a cell shows the key on the rows, not on the value of its outlined cell
    const target = inMenu && this.selectedCount() > 1 ? 'rows' : this.copyTarget(focused);
    if (!target) return;
    event.preventDefault();

    const rows = target === 'rows' ? this.selectedRows() : null;
    const done = rows ? copiedRows(rows.length) : COPIED_VALUE;
    const failed = rows ? COPY_ROWS_FAILED : COPY_VALUE_FAILED;
    try {
      const text = rows ? this.tsv(rows) : this.cellValue(target as { row: ResultRow; column: string });
      if (!text) {
        this.announce(CELL_EMPTY);
        return;
      }
      event.clipboardData.setData('text/plain', text);
    } catch {
      this.notifications.showError(failed);
      return;
    }
    this.feedback.copied(done);
  }

  /** The outlined cell, else the selected rows, else the cell with the focus */
  copyTarget(focused?: HTMLElement): CopyTarget {
    const row = this.selectedOverflowCell();
    const column = this.selectedColumn();
    // "#" has no value of its own: its row is what was picked
    if (row && column && column !== ROW_NUMBER_COLUMN) return { row, column };
    if (this.selectedCount()) return 'rows';

    const cell = focused?.closest<HTMLTableCellElement>('td.result-cell');
    const focusedColumn = cell && this.displayedColumns()[cell.cellIndex];
    return focusedColumn ? { row: this.rowOf(cell!), column: focusedColumn } : null;
  }

  private cellValue({ row, column }: { row: ResultRow; column: string }): string {
    if (column === ROW_NUMBER_COLUMN) return String(row.number);
    return row.cells[column][this.showFormattedValues() ? 'formatted' : 'raw'].text;
  }

  copyValue(row: ResultRow, column: string) {
    void this.feedback.write(this.cellValue({ row, column }), COPIED_VALUE, COPY_VALUE_FAILED);
  }

  copyRows(rows: readonly ResultRow[]) {
    let text: string;
    try {
      text = this.tsv(rows);
    } catch {
      this.notifications.showError(COPY_ROWS_FAILED);
      return;
    }
    void this.feedback.write(text, copiedRows(rows.length), COPY_ROWS_FAILED);
  }

  copySelected() {
    this.copyRows(this.selectedRows());
  }

  /** The row of the menu, or all selected rows when it is one of them */
  copyMenuRows(row: ResultRow) {
    this.copyRows(this.selection().rows.has(row) ? this.selectedRows() : [row]);
  }

  copyRecordLink(row: ResultRow) {
    void this.feedback.write(row.rowData.dataverseRowLink, copiedRecordLink(row.number), COPY_LINK_FAILED);
  }

  copyLookupLink(url: string, name: string) {
    void this.feedback.write(url, name ? copiedLookupLink(name) : COPIED_LINKED_RECORD, COPY_LINK_FAILED);
  }

  exportCsv() {
    const rows = this.filteredRows();
    const separator: CsvSeparator = this.csvSeparatorService.separator === 'semicolon' ? ';' : ',';
    this.announce(exportingRows(rows.length));
    try {
      const text = toCsv(this.exportColumns(), rows, this.showFormattedValues(), separator);
      this.fileService.save(csvFileName(this.result()?.entityName, new Date()), text, 'text/csv;charset=utf-8');
    } catch {
      this.notifications.showError(CSV_FAILED);
    }
  }

  private tsv(rows: readonly ResultRow[]): string {
    return toTsv(this.exportColumns(), rows, this.showFormattedValues());
  }

  /** The columns on screen without "#", with the names they are shown under */
  private exportColumns(): ExportColumn[] {
    return this.headers().slice(1).map(({ column, name }) => ({ key: column.key, name, numeric: !!column.description?.numeric }));
  }

  private selectedText(within: Node | undefined): boolean {
    const selection = window.getSelection();
    return !!selection && !selection.isCollapsed && !!selection.toString() && !!within?.contains(selection.anchorNode);
  }

  // The rows hold both values and the template picks one, so they are not rebuilt:
  // the page and the selected row stay as they are
  toggleValueFormat() {
    this.setShowFormattedValues(!this.showFormattedValues());
  }

  setShowFormattedValues(show: boolean) {
    if (this.showFormattedValues() === show) return;
    const rows = this.filteredRows();
    this.showFormattedValues.set(show);

    // Reset cell selection when toggling format
    this.clearOutline();
    this.dropSelectionIfFiltered(rows);
    // the other values have other lengths, and other rows may match them
    this.filterWidths.set(new Map());
    this.clampPage();
    this.pinMissingWidths();

    this.emitViewOptions();
  }

  // A new page size keeps the first row of the page on screen
  onPageSizeChange(pageSize: number) {
    this.onPageChange({
      pageIndex: Math.floor(this.pageIndex() * this.pageSize() / pageSize),
      pageSize,
      length: this.filteredRows().length
    });
  }

  // Handle page events from the pagination
  onPageChange(event: PageChange) {
    // a size picked by the user wins over the fitted one
    if (event.pageSize !== this.pageSize()) {
      this.pageSizePreference.userPageSize = event.pageSize;
    }
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);

    // Reset cell selection on page change
    this.clearOutline();
  }

  togglePanel() {
    this.setRawPanelOpen(this.closedPanel());
  }

  setRawPanelOpen(open: boolean) {
    if (this.closedPanel() === !open) return;
    if (open) {
      this.fitRawPanelSize();
    }
    this.closedPanel.set(!open);
    this.emitViewOptions();
  }

  /**
   * Sets the width the raw panel opens with: 300 px, at most half of the split.
   * When the split is not laid out yet (the state is restored on start), 300 is used
   * and the width is calculated again after the next render.
   */
  private fitRawPanelSize() {
    const width = this.resultSplit?.nativeElement.clientWidth ?? 0;
    this.rawPanelSize.set(rawPanelInitialWidth(width));

    if (!(width > 0)) {
      afterNextRender(() => {
        if (!this.closedPanel()) {
          this.rawPanelSize.set(rawPanelInitialWidth(this.resultSplit?.nativeElement.clientWidth ?? 0));
        }
      }, { injector: this.injector });
    }
  }

  private emitViewOptions() {
    this.viewOptionsChange.emit({ showFormattedValues: this.showFormattedValues(), rawPanelOpen: !this.closedPanel() });
  }

  /** Moves to a page by its index (from 0); the first and the last page are one click away */
  goToPage(pageIndex: number) {
    const index = Math.min(Math.max(pageIndex, 0), this.pageCount() - 1);
    if (index === this.pageIndex()) return;
    this.onPageChange({ pageIndex: index, pageSize: this.pageSize(), length: this.filteredRows().length });
  }

  // The quick filter

  onFilterInput(text: string) {
    this.filterText.set(text);
    this.filterInput$.next({ text, now: false });
  }

  onFilterKey(event: KeyboardEvent) {
    if (event.isComposing) return;

    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      this.filterInput$.next({ text: this.filterText(), now: true });
    } else if (event.key === 'Escape' && this.filterText()) {
      event.preventDefault();
      this.clearFilter();
    }
  }

  clearFilter() {
    this.filterInput?.nativeElement.focus();
    this.filterText.set('');
    this.filterInput$.next({ text: '', now: true });
  }

  private applyFilter(text: string) {
    if (text === this.filter()) return;

    // before the rows change: these are the widths the user is looking at
    if (text && !this.filter()) {
      this.filterWidths.set(new Map(this.measuredWidths()));
    } else if (!text) {
      this.filterWidths.set(new Map());
    }

    this.filter.set(text);
    this.pageIndex.set(0);
    this.dropSelection();
    this.filterTyped$.next();
    this.pinMissingWidths();
  }

  private announceMatches() {
    if (!this.filter()) {
      this.announce(FILTER_CLEARED);
    } else if (this.totalRows()) {
      this.announce(matchesAnnouncement(this.filteredRows().length, this.totalRows(), this.isPartial()));
    }
  }

  // Columns

  onColumnVisibility({ ids, shown }: ColumnVisibilityChange) {
    this.changeLayout(setHidden(this.layout(), this.presentIds(), ids, !shown));

    const column = ids.length === 1 ? this.dataColumns().find(other => other.id === ids[0]) : undefined;
    if (column) {
      // the last column on screen stays, whatever was asked
      const message = this.shownColumns().some(other => other.id === column.id) ? columnShown : columnHidden;
      this.announce(message(this.nameOf(column), this.shownCount(), this.columnCount()));
    } else {
      this.announce(columnsShown(this.shownCount(), this.columnCount()));
    }
  }

  /** Hides a column from its header; the focus goes on to the next one */
  hideColumn(id: string) {
    const at = this.shownColumns().findIndex(column => column.id === id);
    if (at < 0 || this.shownCount() === 1) return;

    this.onColumnVisibility({ ids: [id], shown: false });
    this.focusHeader(this.shownColumns()[Math.min(at, this.shownCount() - 1)].id);
  }

  resetLayout() {
    this.filterWidths.set(new Map());
    this.changeLayout(DEFAULT_LAYOUT);
    this.announce(LAYOUT_RESET);
  }

  /** What the header menu of a column can do */
  menuState(id: string) {
    const at = this.shownColumns().findIndex(column => column.id === id);
    return { first: at === 0, last: at === this.shownCount() - 1, only: this.shownCount() === 1 };
  }

  moveColumnBy(id: string, step: -1 | 1) {
    const shown = this.shownColumns().map(column => column.id);
    const neighbor = shown[shown.indexOf(id) + step];
    if (neighbor === undefined) return;

    if (step < 0) {
      this.moveColumnBefore(id, neighbor);
    } else {
      const ordered = this.orderedColumns().map(column => column.id);
      this.moveColumnBefore(id, ordered[ordered.indexOf(neighbor) + 1] ?? null);
    }
  }

  moveColumnToEdge(id: string, edge: 'start' | 'end') {
    this.moveColumnBefore(id, edge === 'start' ? this.orderedColumns()[0].id : null);
  }

  private moveColumnBefore(id: string, beforeId: string | null) {
    this.changeLayout(moveColumn(this.layout(), this.presentIds(), id, beforeId));

    const at = this.shownColumns().findIndex(column => column.id === id);
    this.announce(columnMoved(this.nameOf(this.shownColumns()[at]), at + 1, this.shownCount()));
    this.focusHeader(id);
  }

  private changeLayout(layout: ColumnLayout) {
    const rows = this.filteredRows();
    this.layout.set(layout);
    this.clearOutline();
    this.dropSelectionIfFiltered(rows);
    this.clampPage();
    this.pinMissingWidths();
  }

  /** Other rows than before match the filter: a selection could hold rows that are not on screen */
  private dropSelectionIfFiltered(rowsBefore: ResultRow[]) {
    if (this.isFiltering() && this.filteredRows() !== rowsBefore) {
      this.dropSelection();
    }
  }

  /** Hidden columns and other values can leave fewer matches than the page on screen needs */
  private clampPage() {
    this.pageIndex.set(Math.min(this.pageIndex(), this.pageCount() - 1));
  }

  // Widths

  fitColumn(id: string) {
    this.freezeWidths();
    const table = this.table();
    const index = this.headers().findIndex(header => header.column.id === id);
    const width = table && index > 0 ? contentWidth(table, index) : 0;
    if (width) {
      this.setColumnWidth(id, clampWidth(width, MAX_FITTED_WIDTH));
      this.announceWidth(id);
    }
  }

  resizeColumnBy(id: string, step: number) {
    this.freezeWidths();
    const width = this.headers().find(header => header.column.id === id)?.width;
    if (width !== undefined) {
      this.setColumnWidth(id, clampWidth(width + step));
      this.announceWidth(id);
    }
  }

  /** Follows the pointer until it is released; Escape brings the old widths back */
  startResize(event: PointerEvent, id: string) {
    if (event.button !== 0) return;
    // no text selection, and no drag of the header
    event.preventDefault();
    event.stopPropagation();

    this.endResize?.();
    const before = this.layout();
    const width = (event.currentTarget as HTMLElement).closest('th')!.getBoundingClientRect().width;
    this.resizedColumn.set(id);
    this.endResize = followResize(event, width, {
      resize: wanted => {
        this.freezeWidths();
        this.setColumnWidth(id, clampWidth(wanted));
      },
      cancel: () => this.layout.set(before),
      end: resized => {
        this.resizedColumn.set(null);
        this.endResize = null;
        if (resized) this.announceWidth(id);
      }
    });
  }

  private setColumnWidth(id: string, width: number) {
    this.layout.set(setWidths(this.layout(), [[id, width]]));
  }

  private announceWidth(id: string) {
    const header = this.headers().find(other => other.column.id === id);
    if (header?.width !== undefined) {
      this.announce(columnWidth(header.name, header.width));
    }
  }

  /** The first change of a width gives every column on screen the one it has, so that the others do not move */
  private freezeWidths() {
    if (!this.layout().widths.size) {
      const widths = this.measuredWidths().filter(([id]) => id !== ROW_NUMBER_COLUMN);
      this.layout.set(setWidths(this.layout(), widths));
    }
  }

  /** The widths on screen by column; empty while the table is not drawn */
  private measuredWidths(): [string, number][] {
    const table = this.table();
    if (!table) return [];

    const cells = headerCells(table);
    return this.headers().flatMap((header, index): [string, number][] => {
      const width = cells[index]?.getBoundingClientRect().width;
      return width ? [[header.column.id, width]] : [];
    });
  }

  /** While widths are set, a column that came back or arrived with more rows is fitted to its content once */
  private pinMissingWidths() {
    afterNextRender(() => this.fitMissingWidths(), { injector: this.injector });
  }

  private fitMissingWidths() {
    const table = this.table();
    if (!table || !this.pinned()) return;

    const missing = this.headers().flatMap((header, index): [string, number][] => {
      const width = index && header.width === undefined ? contentWidth(table, index) : 0;
      return width ? [[header.column.id, clampWidth(width, MAX_NEW_COLUMN_WIDTH)]] : [];
    });
    if (!missing.length) return;

    if (this.layout().widths.size) {
      this.layout.set(setWidths(this.layout(), missing));
    } else {
      this.filterWidths.set(new Map([...this.filterWidths(), ...missing]));
    }
  }

  // The header row

  onHeaderFocus(id: string, cell: HTMLElement) {
    this.activeHeader.set(id);
    const table = this.table();
    // a press of the mouse must not move the header from under the pointer
    if (table && cell.matches(':focus-visible')) {
      scrollHeaderIntoView(this.tableScroll.nativeElement, table, cell);
    }
  }

  onHeaderKey(event: KeyboardEvent, id: string) {
    if (event.ctrlKey || event.metaKey) return;

    const shown = this.shownColumns().map(column => column.id);
    const at = shown.indexOf(id);
    const cell = event.target as HTMLElement;
    const plain = !event.altKey && !event.shiftKey;

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const step = event.key === 'ArrowLeft' ? -1 : 1;
      if (event.altKey && !event.shiftKey) {
        this.moveColumnBy(id, step);
      } else if (event.shiftKey && !event.altKey) {
        this.resizeColumnBy(id, step * COLUMN_WIDTH_STEP);
      } else if (plain && shown[at + step] !== undefined) {
        this.focusHeader(shown[at + step]);
      }
    } else if (plain && (event.key === 'Home' || event.key === 'End')) {
      this.focusHeader(shown[event.key === 'Home' ? 0 : shown.length - 1]);
    } else if (plain && event.key === 'Delete') {
      this.hideColumn(id);
    } else if ((plain && (event.key === 'Enter' || event.key === ' ' || event.key === 'ContextMenu'))
      || (event.key === 'F10' && event.shiftKey)) {
      const box = cell.getBoundingClientRect();
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom }));
    } else {
      return;
    }
    // Alt+Left is "Back" in a browser
    event.preventDefault();
  }

  /** A closed menu leaves the focus to its header, unless the user has put it elsewhere */
  onColumnMenuClosed() {
    const focused = document.activeElement;
    const id = this.tabStop();
    if (id && (!focused || focused === document.body || focused.closest('.cdk-overlay-container'))) {
      this.focusHeader(id);
    }
  }

  private focusHeader(id: string) {
    this.activeHeader.set(id);
    afterNextRender(() => {
      const table = this.table();
      const index = this.headers().findIndex(header => header.column.id === id);
      const cell = table && index > 0 ? headerCells(table)[index] : undefined;
      if (cell) {
        cell.focus({ preventScroll: true });
        scrollHeaderIntoView(this.tableScroll.nativeElement, table!, cell);
      }
    }, { injector: this.injector });
  }

  // A header that was dragged

  onDropped() {
    const drop = this.headerDrag.drop();
    if (!drop) return;

    const shown = this.shownColumns().map(column => column.id);
    const from = shown.indexOf(drop.id);
    // dropped on either of its own edges
    if (from < 0 || drop.index === from || drop.index === from + 1) return;

    this.moveColumnBefore(drop.id, shown[drop.index] ?? null);
  }

  private cancelHeaderGestures() {
    this.endResize?.();
    this.headerDrag.cancel();
  }

  private elements(): TableElements | null {
    const table = this.table();
    return table && this.tableFrame
      ? { frame: this.tableFrame.nativeElement, scroll: this.tableScroll.nativeElement, table }
      : null;
  }

  private table(): HTMLTableElement | undefined {
    return this.tableScroll?.nativeElement.querySelector('table') ?? undefined;
  }

  private nameOf(column: ResultColumn, showFormatted = this.showFormattedValues()): string {
    return showFormatted ? column.name.formatted : column.name.raw;
  }

  private announce(message: string) {
    if (this.tab.active) {
      void this.announcer.announce(message, 'polite');
    }
  }

  /** With Ctrl or Shift the click selects rows and the link stays closed */
  onLinkClick(event: MouseEvent, url: string): void {
    event.preventDefault();
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
      this.openExternalLink(url);
    }
  }

  // Add a method to handle external link clicks
  openExternalLink(url: string): void {
    if (url) {
      this.externalLinkService.openExternalLink(url);
    }
  }
}

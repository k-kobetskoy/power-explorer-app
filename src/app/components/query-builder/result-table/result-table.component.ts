import { Component, OnInit, OnDestroy, ViewEncapsulation, ChangeDetectionStrategy, ElementRef, ViewChild, Output, EventEmitter, Injector, afterNextRender, computed, signal, Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, takeUntil, Subject, BehaviorSubject } from 'rxjs';
import { ExecutionState, MatTableRawData, QueryContinuation, TotalRecordCount, XmlExecutorService } from '../services/xml-executor.service';
import { ResultRow, buildResultModel, headerTooltip, ROW_NUMBER_COLUMN } from '../services/result-table/result-rows';
import { RAW_PANEL_MAX_WIDTH, rawPanelInitialWidth } from './raw-panel-width';
import { rowCountLabel } from './row-count-label';
import { DEFAULT_PAGE_SIZE_OPTIONS, FALLBACK_PAGE_SIZE, PageSizePreference, fitPageSize } from './page-size';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { HlmProgress, HlmProgressIndicator } from '@spartan-ng/helm/progress';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBanknote, lucideCalendar, lucideChevronLeft, lucideChevronRight, lucideChevronsLeft, lucideChevronsRight, lucideHash, lucideKeyRound, lucideLink, lucideList, lucideText, lucideToggleLeft, lucideType } from '@ng-icons/lucide';
import { STATUS_ICONS } from '../../shared/status-icons';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ExternalLinkService } from '../../../services/external-link.service';
import { SessionStore } from 'src/app/services/session-store';
import { RawResultPanelComponent } from '../../raw-result-panel/raw-result-panel.component';
import { AngularSplitModule } from 'angular-split';
import { ResultValueFormatService } from 'src/app/services/result-value-format.service';
import { ResultHeaderType, ResultHeaderTypeService } from 'src/app/services/result-header-type.service';

/** A move to another page or page size; the page index counts from 0. */
export interface PageChange {
  pageIndex: number;
  pageSize: number;
  length: number;
}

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
    ],
    providers: [provideIcons({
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

  readonly selectedRow = signal<ResultRow | null>(null);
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
  readonly displayedColumns = computed(() => this.model()?.columns.map(column => column.key) ?? []);
  /** The headers as the current toggle and header type show them */
  readonly headers = computed(() => {
    const showFormatted = this.showFormattedValues();
    const includeType = this.headerType() === 'icon';
    return (this.model()?.columns ?? []).map(column => ({
      column,
      name: showFormatted ? column.name.formatted : column.name.raw,
      tooltip: headerTooltip(column, showFormatted, includeType)
    }));
  });
  readonly dataSource = computed(() => this.model()?.rows ?? []);

  // Pagination
  readonly pageSize = signal(FALLBACK_PAGE_SIZE);
  readonly pageSizeOptions = signal<number[]>([...DEFAULT_PAGE_SIZE_OPTIONS]);
  readonly pageIndex = signal(0);
  readonly totalRows = computed(() => this.dataSource().length);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalRows() / this.pageSize())));
  readonly paginatedData = computed(() => {
    const start = this.pageIndex() * this.pageSize();
    return this.dataSource().slice(start, start + this.pageSize());
  });

  // BehaviorSubject for raw result panel
  dataSourceSubject = new BehaviorSubject<any>(null);
  rawDataverseResult = new BehaviorSubject<any>(null);

  readonly isLoading = signal(false);
  readonly hasError = signal(false);
  readonly errorMessage = signal('');

  // Set while Dataverse has more rows than the table holds
  readonly continuation = signal<QueryContinuation | null>(null);
  readonly isLoadingMore = signal(false);
  /** Set only when the query asked for the count */
  readonly totalRecordCount = signal<TotalRecordCount | null>(null);
  readonly rowCountText = computed(() => rowCountLabel(this.totalRows(), this.totalRecordCount(), !!this.continuation()));
  private executionId: number | undefined;

  private readonly environmentUrl: Signal<string | undefined>;
  /** Whether more rows can be loaded depends on the active environment */
  readonly canLoadMore = computed(() => this.environmentUrl() === this.continuation()?.environmentUrl);

  @ViewChild('resultSplit', { read: ElementRef }) private resultSplit: ElementRef<HTMLElement>;
  @ViewChild('tableScroll') private tableScroll: ElementRef<HTMLElement>;

  private destroy$ = new Subject<void>();

  constructor(
    private xmlExecutor: XmlExecutorService,
    private externalLinkService: ExternalLinkService,
    private pageSizePreference: PageSizePreference,
    private headerTypeService: ResultHeaderTypeService,
    private valueFormatService: ResultValueFormatService,
    private injector: Injector,
    session: SessionStore
  ) {
    this.environmentUrl = toSignal(session.environment$.pipe(map(environment => environment?.url)));
  }

  ngOnInit() {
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
      .subscribe(result => this.dataSourceSubject.next(result));

    // The table is drawn from the execution state only
    this.xmlExecutor.state$
      .pipe(takeUntil(this.destroy$))
      .subscribe(state => this.applyState(state));
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private applyState(state: ExecutionState) {
    const failed = state.status === 'requestError' || state.status === 'processingError';
    this.isLoading.set(state.status === 'loading');
    this.hasError.set(failed);
    this.errorMessage.set(failed ? state.message : '');

    if (state.status === 'rows') {
      this.continuation.set(state.continuation ?? null);
      this.totalRecordCount.set(state.totalRecordCount ?? null);
      this.isLoadingMore.set(!!state.isLoadingMore);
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
      this.placeholder.set(state.status === 'idle' ? 'No results available' : state.status === 'empty' ? 'No results' : '');
    }
  }

  loadMore() {
    this.xmlExecutor.loadMore();
  }

  private clearResult() {
    this.continuation.set(null);
    this.totalRecordCount.set(null);
    this.isLoadingMore.set(false);
    this.result.set(null);
    this.selectedRow.set(null);
    this.selectedOverflowCell.set(null);
    this.selectedColumn.set(null);
    this.pageIndex.set(0);
    this.placeholder.set('');
  }

  private processResultData(result: MatTableRawData, keepPage: boolean) {
    // Reset cell selection when new data is loaded
    this.selectedOverflowCell.set(null);
    this.selectedColumn.set(null);
    this.selectedRow.set(null);
    this.placeholder.set('');

    if (!keepPage) {
      // Reset to first page, unless rows were only appended
      this.pageIndex.set(0);
      if (this.pageSizePreference.userPageSize) {
        this.setPageSize(this.pageSizePreference.userPageSize);
      }
    }
    this.result.set(result);

    if (!keepPage) {
      // the table is on screen after the next render and can be measured
      afterNextRender(() => this.fitPageSizeToTable(), { injector: this.injector });
    }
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

  selectRow(row: ResultRow) {
    // If clicking on the same row as previously selected, deselect it
    if (this.selectedRow() === row) {
      this.selectedRow.set(null);
      this.dataSourceSubject.next(this.rawDataverseResult.value);
    } else {
      this.selectedRow.set(row);
      this.dataSourceSubject.next(row.rowData.rowJson);
    }
  }

  selectCell(element: ResultRow, event: MouseEvent) {
    const cell = event.target as HTMLElement;
    const td = cell.closest('td');

    if (!td) return;

    // Get the column index
    const columnIndex = Array.from(td.parentElement?.children || []).indexOf(td);
    if (columnIndex < 0) return;

    // Get the column name
    const columnName = this.displayedColumns()[columnIndex];

    // If clicking on the same cell as previously selected, toggle it off
    if (this.selectedOverflowCell() === element && this.selectedColumn() === columnName) {
      this.selectedOverflowCell.set(null);
      this.selectedColumn.set(null);
    } else {
      // Otherwise, select this cell
      this.selectedOverflowCell.set(element);
      this.selectedColumn.set(columnName);
    }
  }

  // The rows hold both values and the template picks one, so they are not rebuilt:
  // the page and the selected row stay as they are
  toggleValueFormat() {
    this.setShowFormattedValues(!this.showFormattedValues());
  }

  setShowFormattedValues(show: boolean) {
    if (this.showFormattedValues() === show) return;
    this.showFormattedValues.set(show);

    // Reset cell selection when toggling format
    this.selectedOverflowCell.set(null);
    this.selectedColumn.set(null);

    this.emitViewOptions();
  }

  // A new page size keeps the first row of the page on screen
  onPageSizeChange(pageSize: number) {
    this.onPageChange({
      pageIndex: Math.floor(this.pageIndex() * this.pageSize() / pageSize),
      pageSize,
      length: this.totalRows()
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
    this.selectedOverflowCell.set(null);
    this.selectedColumn.set(null);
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
    this.onPageChange({ pageIndex: index, pageSize: this.pageSize(), length: this.totalRows() });
  }

  // Add a method to handle external link clicks
  openExternalLink(url: string): void {
    if (url) {
      this.externalLinkService.openExternalLink(url);
    }
  }
}

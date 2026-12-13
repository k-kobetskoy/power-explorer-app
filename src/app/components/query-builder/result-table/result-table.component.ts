import { Component, OnInit, OnDestroy, ViewEncapsulation, ChangeDetectionStrategy, ChangeDetectorRef, Inject, ElementRef, ViewChild, Output, EventEmitter } from '@angular/core';
import {  Subscription, takeUntil, tap, Subject, BehaviorSubject } from 'rxjs';
import { ExecutionState, MatTableRawData, QueryContinuation, XmlExecutorService } from '../services/xml-executor.service';
import { DEFAULT_PAGE_SIZE_OPTIONS, FALLBACK_PAGE_SIZE, PageSizePreference, fitPageSize } from './page-size';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { HlmProgress, HlmProgressIndicator } from '@spartan-ng/helm/progress';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBanknote, lucideCalendar, lucideChevronLeft, lucideChevronRight, lucideChevronsLeft, lucideChevronsRight, lucideCircleAlert, lucideHash, lucideKeyRound, lucideLink, lucideList, lucideText, lucideToggleLeft, lucideType } from '@ng-icons/lucide';
import { QueryNode } from '../models/query-node';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ExternalLinkService } from '../../../services/external-link.service';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { RawResultPanelComponent } from '../../raw-result-panel/raw-result-panel.component';
import { AngularSplitModule } from 'angular-split';
import { ResultHeaderType, ResultHeaderTypeService } from 'src/app/services/result-header-type.service';
import { ColumnDescription, cellText as cellTextOf, describeColumn, isGuidText as isGuid } from './result-columns';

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

/** The first column, the row number. Its key stays as it was; it is shown as "#". */
const ROW_NUMBER_COLUMN = 'No.';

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
        lucideChevronsLeft, lucideChevronLeft, lucideChevronRight, lucideChevronsRight, lucideCircleAlert
    })],
    templateUrl: './result-table.component.html',
    styleUrls: ['./result-table.component.css'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResultTableComponent implements OnInit, OnDestroy {
  closedPanel = true;
  
  selectedRow: any;
  selectedOverflowCell: any;
  selectedColumn: string | null = null;

  showFormattedValues = true; // Toggle for formatted/raw values

  /** The strip above the table shows these; it is told on every change, and tells the table through the setters below */
  @Output() viewOptionsChange = new EventEmitter<ResultViewOptions>();

  /** How the header shows the type of a column */
  headerType: ResultHeaderType = 'icon';
  private columnDescriptions = new Map<string, ColumnDescription>();

  displayedColumns: string[] = [];
  dataSource: any[] = [];
  
  // Pagination properties
  paginatedData: any[] = [];
  pageSize = FALLBACK_PAGE_SIZE;
  pageSizeOptions: number[] = [...DEFAULT_PAGE_SIZE_OPTIONS];
  pageIndex = 0;
  totalRows = 0;

  // Store the complete result data
  resultData: MatTableRawData | null = null;
  
  // BehaviorSubject for raw result panel
  dataSourceSubject = new BehaviorSubject<any>(null);
  rawDataverseResult = new BehaviorSubject<any>(null);
  formattedDataverseResult = new BehaviorSubject<any>(null);
  
  isLoading = false;
  hasError = false;
  errorMessage = '';

  // Set while Dataverse has more rows than the table holds
  continuation: QueryContinuation | null = null;
  isLoadingMore = false;
  private executionId: number | undefined;

  @ViewChild('tableScroll') private tableScroll: ElementRef<HTMLElement>;

  private environmentSubscription: Subscription;

  // Add destroy$ Subject
  private destroy$ = new Subject<void>();
  
  constructor(
    private xmlExecutor: XmlExecutorService,
    private cdr: ChangeDetectorRef,
    private externalLinkService: ExternalLinkService,
    private pageSizePreference: PageSizePreference,
    private headerTypeService: ResultHeaderTypeService,
    @Inject(ACTIVE_ENVIRONMENT_MODEL) private activeEnvironmentModel: BehaviorSubject<EnvironmentModel>
  ) {
    this.destroy$ = new Subject<void>();
  }

  ngOnInit() {
    this.headerTypeService.type$
      .pipe(takeUntil(this.destroy$))
      .subscribe(type => {
        this.headerType = type;
        this.cdr.markForCheck();
      });

    this.rawDataverseResult = this.xmlExecutor.getRawDataverseRawResult();
    
    this.rawDataverseResult
      .pipe(takeUntil(this.destroy$))
      .subscribe(result => this.dataSourceSubject.next(result));

    // The table is drawn from the execution state only
    this.xmlExecutor.state$
      .pipe(takeUntil(this.destroy$))
      .subscribe(state => this.applyState(state));

    // Subscribe to environment changes
    this.environmentSubscription = this.activeEnvironmentModel
      .pipe(takeUntil(this.destroy$))
      .subscribe(env => {
        if (env && env.apiUrl) {
          // If we already have results, refresh the data source
          if (this.resultData && this.resultData.rows?.length > 0) {
            this.refreshDataSource();
          }
        }
        // whether more rows can be loaded depends on the active environment
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy() {
    if (this.environmentSubscription) {
      this.environmentSubscription.unsubscribe();
    }
    // Complete the destroy$ Subject
    this.destroy$.next();
    this.destroy$.complete();
  }

  private applyState(state: ExecutionState) {
    this.isLoading = state.status === 'loading';
    this.hasError = state.status === 'requestError' || state.status === 'processingError';
    this.errorMessage = state.status === 'requestError' || state.status === 'processingError' ? state.message : '';

    if (state.status === 'rows') {
      this.continuation = state.continuation ?? null;
      this.isLoadingMore = !!state.isLoadingMore;
      if (state.loadMoreError) {
        this.hasError = true;
        this.errorMessage = state.loadMoreError.message;
      }

      // further states of the same execution keep the page the user is on
      const isSameExecution = state.executionId !== undefined && state.executionId === this.executionId;
      if (!isSameExecution || state.result !== this.resultData) {
        this.executionId = state.executionId;
        this.resultData = state.result;
        this.processResultData(isSameExecution);
      }
    } else {
      this.clearResult();
      if (state.status === 'idle') {
        this.displayedColumns = ['No results available'];
      } else if (state.status === 'empty') {
        this.displayedColumns = ['No results'];
      }
    }

    this.cdr.markForCheck();
  }

  get canLoadMore(): boolean {
    return this.activeEnvironmentModel.value?.url === this.continuation?.environmentUrl;
  }

  loadMore() {
    this.xmlExecutor.loadMore();
  }

  private clearResult() {
    this.continuation = null;
    this.isLoadingMore = false;
    this.resultData = null;
    this.selectedRow = null;
    this.selectedOverflowCell = null;
    this.selectedColumn = null;
    this.displayedColumns = [];
    this.dataSource = [];
    this.paginatedData = [];
    this.totalRows = 0;
    this.pageIndex = 0;
    this.formattedDataverseResult.next(null);
  }

  private processResultData(keepPage = false) {
    if (!this.resultData) {
      this.displayedColumns = ['No data'];
      this.dataSource = [];
      this.cdr.markForCheck();
      return;
    }

    // Reset cell selection when new data is loaded
    this.selectedOverflowCell = null;
    this.selectedColumn = null;
    this.selectedRow = null;
    this.formattedDataverseResult.next(this.resultData.rows);
    // Get all columns from header but exclude __entity_url
    // The header is in the order of the query and includes the columns that are null in every row
    const headerColumns = Object.keys(this.resultData.header || {}).filter(col => col !== '__entity_url');
    
    // Add the __entity_url column to the end if it exists in the data
    const hasEntityUrl = this.resultData.rows?.length > 0 && 
                        this.resultData.rows[0].attributes.has('__entity_url');
    
    this.columnDescriptions = new Map(headerColumns.map(
      column => [column, describeColumn(this.resultData.header[column]?.type, column)] as [string, ColumnDescription]));

    if (hasEntityUrl) {
      this.displayedColumns = ['No.', ...headerColumns, '__entity_url'];
    } else {
      this.displayedColumns = ['No.', ...headerColumns];
    }

    if (!keepPage && this.pageSizePreference.userPageSize) {
      this.setPageSize(this.pageSizePreference.userPageSize);
    }

    // Set the data source based on the toggle state
    this.refreshDataSource(keepPage);

    // Force change detection immediately
    this.cdr.markForCheck();
    this.cdr.detectChanges();
    
    // Force an update on the next tick to ensure Angular has processed the changes
    setTimeout(() => {
      this.cdr.markForCheck();
      this.cdr.detectChanges();
      // the table is on screen now and can be measured
      if (!keepPage) {
        this.fitPageSizeToTable();
      }
    }, 0);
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
    this.updatePaginatedData();
    this.cdr.detectChanges();
  }

  private setPageSize(pageSize: number) {
    this.pageSize = pageSize;
    // the page size select shows an empty selection for a size that is not among the options
    this.pageSizeOptions = [...new Set([...DEFAULT_PAGE_SIZE_OPTIONS, pageSize])].sort((a, b) => a - b);
  }

  selectRow(row: any) {
    // If clicking on the same row as previously selected, deselect it
    if (this.selectedRow === row) {
      this.selectedRow = null;
      this.dataSourceSubject.next(this.rawDataverseResult.value);
    } else {
      this.selectedRow = row;
      this.dataSourceSubject.next(this.formattedDataverseResult.value[row['No.'] - 1]['rowJson']);
    }
  }

  selectCell(element: Object, event: MouseEvent) {
    const cell = event.target as HTMLElement;
    const td = cell.closest('td');
    
    if (!td) return;
    
    // Get the column index
    const columnIndex = Array.from(td.parentElement?.children || []).indexOf(td);
    if (columnIndex < 0) return;
    
    // Get the column name
    const columnName = this.displayedColumns[columnIndex];
    
    // If clicking on the same cell as previously selected, toggle it off
    if (this.selectedOverflowCell === element && this.selectedColumn === columnName) {
      this.selectedOverflowCell = null;
      this.selectedColumn = null;
    } else {
      // Otherwise, select this cell
      this.selectedOverflowCell = element;
      this.selectedColumn = columnName;
    }
    
    // Force Angular to detect changes
    this.cdr.detectChanges();
  }

  columnDescription(columnName: string): ColumnDescription | undefined {
    return this.columnDescriptions.get(columnName);
  }

  /** The text of a cell as it is shown, whichever of the two values the toggle asks for */
  cellText(cell: any): string {
    return cellTextOf(cell, this.showFormattedValues);
  }

  isGuidText(text: string): boolean {
    return isGuid(text);
  }

  /** The second name of a column: the logical name with formatted values on, the display name with them off */
  private secondName(columnName: string): string {
    const fieldInfo = this.resultData?.header?.[columnName];
    return (this.showFormattedValues ? fieldInfo?.logicalName : fieldInfo?.displayName) || '';
  }

  /** The tooltip of a header: "type · second name" with the icon, only the second name with the caption */
  headerTooltip(columnName: string): string {
    const typeLabel = this.headerType === 'icon' ? this.columnDescriptions.get(columnName)?.typeLabel : '';
    return [typeLabel, this.secondName(columnName)].filter(Boolean).join(' · ');
  }

  getColumnDisplayName(columnName: string): string {
    if (columnName === ROW_NUMBER_COLUMN) return '#';

    // Always show "View in Dynamics" for the entity URL column in both views
    if (columnName === '__entity_url') return 'View in Dynamics';

    if (!this.resultData || !this.resultData.header) {
      return columnName;
    }

    const fieldInfo = this.resultData.header[columnName];
    if (!fieldInfo) {
      return columnName;
    }

    // If we're showing formatted values, return the displayName, otherwise return the logical name
    if (this.showFormattedValues) {
      return fieldInfo.displayName || columnName;
    } else {
      // For technical values view, show the logical name
      return fieldInfo.logicalName || columnName;
    }
  }

  hasFormattedValue(row: any, columnName: string): boolean {
    if (!this.resultData || columnName === ROW_NUMBER_COLUMN || !row.attributes) {
      return false;
    }
    
    if (row.attributes.has(columnName)) {
      const cellData = row.attributes.get(columnName);
      return !!(cellData && cellData.attributeFormattedValue && 
                cellData.attributeFormattedValue !== cellData.attributeRawValue);
    }
    
    return false;
  }

  // The rows hold both values and the template picks one, so they are not rebuilt:
  // the page and the selected row stay as they are
  toggleValueFormat() {
    this.setShowFormattedValues(!this.showFormattedValues);
  }

  setShowFormattedValues(show: boolean) {
    if (this.showFormattedValues === show) return;
    this.showFormattedValues = show;

    // Reset cell selection when toggling format
    this.selectedOverflowCell = null;
    this.selectedColumn = null;

    this.cdr.markForCheck();
    this.emitViewOptions();
  }

  private refreshDataSource(keepPage = false) {
    if (!this.resultData || !this.resultData.rows) {
      this.dataSource = [];
      this.paginatedData = [];
      this.totalRows = 0;
      this.cdr.markForCheck();
      return;
    }

    try {
      // Check if rows have the expected structure
      if (this.resultData.rows.length > 0) {
        const firstRow = this.resultData.rows[0];
       
      }

      // Convert RowData to data source format
      this.dataSource = this.resultData.rows.map((rowData, index) => {
        // Create object with row number
        const newItem: any = { 'No.': index + 1 };
        
        // Add reference to original row data
        newItem['__rowData'] = rowData;
        
        // Add all header columns
        for (const columnName of Object.keys(this.resultData.header)) {
          // Check if attributes is a Map and has the column
          if (rowData.attributes && rowData.attributes instanceof Map && rowData.attributes.has(columnName)) {
            newItem[columnName] = rowData.attributes.get(columnName);
          } else if (rowData.attributes && !(rowData.attributes instanceof Map) && rowData.attributes[columnName]) {
            // If attributes is not a Map but an object, handle it differently
            newItem[columnName] = {
              attributeLogicalName: columnName,
              attributeRawValue: rowData.attributes[columnName]
            };
          } else {
            // Create empty cell for missing columns
            newItem[columnName] = {
              attributeLogicalName: columnName,
              attributeRawValue: '',
            };
          }
        }
        
        // Add dataverse link if available
        if (rowData.dataverseRowLink) {
          newItem['__entity_url'] = {
            url: rowData.dataverseRowLink,
            text: '🔗'
          };
        }
        
              
        return newItem;
      });
      
      // Update total rows
      this.totalRows = this.dataSource.length;
      
      // Reset to first page when data source changes, unless rows were only appended
      if (!keepPage) {
        this.pageIndex = 0;
      }
      
      // Update paginated view
      this.updatePaginatedData();
      
            
    } catch (error) {
      console.error('Error refreshing data source:', error);
      this.dataSource = [];
      this.paginatedData = [];
      this.totalRows = 0;
      this.cdr.markForCheck();
    }
  }

  // A new page size keeps the first row of the page on screen
  onPageSizeChange(pageSize: number) {
    this.onPageChange({
      pageIndex: Math.floor(this.pageIndex * this.pageSize / pageSize),
      pageSize,
      length: this.totalRows
    });
  }

  // Handle page events from the pagination
  onPageChange(event: PageChange) {
    // a size picked by the user wins over the fitted one
    if (event.pageSize !== this.pageSize) {
      this.pageSizePreference.userPageSize = event.pageSize;
    }
    this.pageSize = event.pageSize;
    this.pageIndex = event.pageIndex;
    
    // Reset cell selection on page change
    this.selectedOverflowCell = null;
    this.selectedColumn = null;
    
    this.updatePaginatedData();
    this.cdr.detectChanges();
  }
  
  // Update the paginated data based on the current page and page size
  private updatePaginatedData() {
    const startIndex = this.pageIndex * this.pageSize;
    const endIndex = startIndex + this.pageSize;
    
    this.paginatedData = this.dataSource.slice(startIndex, endIndex);
    this.cdr.markForCheck();
  }

  executeWithData(xml: string, entityNode: QueryNode) {
    this.xmlExecutor.execute(xml, entityNode);
  }

  togglePanel() {
    this.setRawPanelOpen(this.closedPanel);
  }

  setRawPanelOpen(open: boolean) {
    if (this.closedPanel === !open) return;
    this.closedPanel = !open;
    this.cdr.markForCheck();
    this.emitViewOptions();
  }

  private emitViewOptions() {
    this.viewOptionsChange.emit({ showFormattedValues: this.showFormattedValues, rawPanelOpen: !this.closedPanel });
  }

  get pageCount(): number {
    return Math.max(1, Math.ceil(this.totalRows / this.pageSize));
  }

  /** Moves to a page by its index (from 0); the first and the last page are one click away */
  goToPage(pageIndex: number) {
    const index = Math.min(Math.max(pageIndex, 0), this.pageCount - 1);
    if (index === this.pageIndex) return;
    this.onPageChange({ pageIndex: index, pageSize: this.pageSize, length: this.totalRows });
  }

  // Add a method to handle external link clicks
  openExternalLink(url: string): void {
    if (url) {
      this.externalLinkService.openExternalLink(url);
    }
  }
}
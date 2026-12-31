import { LiveAnnouncer } from '@angular/cdk/a11y';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, inject, viewChild, viewChildren
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideInfo, lucideListFilter, lucideMinus, lucideSearch } from '@ng-icons/lucide';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmToggle } from '@spartan-ng/helm/toggle';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { Observable, Subject, Subscription, combineLatest, distinctUntilChanged, map, merge } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { SessionStore } from 'src/app/services/session-store';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { STATUS_ICONS } from '../../../../shared/status-icons';
import { nodeOf } from '../../../core/command';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { ColumnChanges, changeColumns } from '../../../core/structure-commands';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { isFetchXmlTrue } from '../../../models/fetch-xml-boolean';
import { ListFilterState, NO_LIST_FILTER } from '../../../models/list-filter';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { ListFilterService } from '../../../services/list-filter.service';
import { QueryStore } from '../../../store/query-store';
import { columnsState$ } from '../helpers/column-choices';
import {
  HeaderState, LostSettings, PickerRow, QueryColumn, appliedAnnouncement, changesOf, changesSummary, columnsInQuery, headerState,
  isTicked, lostSettingsOf, marksOf, pickerRows, toggled, toggledVisible, visibleRows
} from './column-picker';

export interface ColumnPickerData {
  /** The entity or link-entity whose columns are picked. */
  entityId: string;
}

/** How the dialog is opened. A click beside it must not lose the ticks. */
export const COLUMN_PICKER_DIALOG = {
  contentClass: 'flex h-[600px] max-h-[calc(100vh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[720px] motion-reduce:animate-none [&>button]:end-2 [&>button]:top-2',
  closeOnOutsidePointerEvents: false,
  autoFocus: '[data-autofocus]'
} as const;

/** A filter whose columns are asked for only when it is turned on. */
interface SourceFilter {
  readonly label: string;
  /** What could not be loaded: `the forms`, `the views`. */
  readonly what: string;
  readonly load: (entityName: string) => Observable<string[]>;
  pressed: boolean;
  /** Undefined until they are loaded: the list is not narrowed before that. */
  columns?: ReadonlySet<string>;
  failed: boolean;
  request?: Subscription;
}

type Status = 'loading' | 'ready' | 'failed' | 'no-environment' | 'sign-in';

const ROW_HEIGHT = 32;

@Component({
  selector: 'app-column-picker-dialog',
  templateUrl: './column-picker-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollingModule, NgIcon, HlmButtonImports, HlmDialogImports, HlmInputGroupImports, HlmSpinner, HlmToggle, HlmTooltip],
  providers: [provideIcons({ lucideCheck, lucideInfo, lucideListFilter, lucideMinus, lucideSearch, ...STATUS_ICONS })],
  host: {
    class: 'flex min-h-0 flex-1 flex-col',
    '(document:keydown)': 'onKeydown($event)'
  }
})
export class ColumnPickerDialogComponent implements OnInit {
  private readonly data = injectBrnDialogContext<ColumnPickerData>();
  private readonly dialogRef = inject(BrnDialogRef);
  private readonly store = inject(QueryStore);
  private readonly attributeService = inject(AttributeEntityService);
  private readonly session = inject(SessionStore);
  private readonly signInState = inject(SignInState);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly listFilter = inject(ListFilterService);

  private readonly viewport = viewChild<CdkVirtualScrollViewport>('viewport');
  private readonly searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');
  private readonly sourceToggles = viewChildren<ElementRef<HTMLButtonElement>>('sourceToggle');
  private readonly filterToggle = viewChild<ElementRef<HTMLButtonElement>>('filterToggle');
  private readonly keepButtons = viewChildren<ElementRef<HTMLButtonElement>>('keepButton');

  private readonly retry$ = new Subject<void>();
  private columns: AttributeModel[] = [];
  private query = new Map<string, QueryColumn>();
  private ticked: ReadonlySet<string> = new Set();

  readonly rowHeight = ROW_HEIGHT;
  readonly sources: SourceFilter[] = [
    {
      label: 'On forms', what: 'the forms', pressed: false, failed: false,
      load: entityName => this.attributeService.getFormColumns(entityName)
    },
    {
      label: 'In views', what: 'the views', pressed: false, failed: false,
      load: entityName => this.attributeService.getViewColumns(entityName)
    }
  ];

  status: Status = 'loading';
  entityName = '';
  title = '';
  search = '';
  requiredOnly = false;
  /** The columns "Selected" shows, taken when it is turned on: a row does not leave from under the pointer. */
  selectedOnly: ReadonlySet<string> | undefined;
  /** The filter of the lists for this table. Unpressing its button shows every column in this window only. */
  filter: ListFilterState = NO_LIST_FILTER;
  filterPressed = true;
  aggregateQuery = false;
  hasAllAttributes = false;
  activeIndex = 0;

  // Worked out from the above by `refresh`
  rows: PickerRow[] = [];
  visible: PickerRow[] = [];
  header: HeaderState = 'none';
  lost: LostSettings[] = [];
  changes: ColumnChanges = { add: [], remove: [] };
  summary = '';
  selectedCount = 0;
  countText = '';

  readonly trackRow = (_: number, row: PickerRow): string => row.key;

  ngOnInit(): void {
    const entity = nodeOf(this.store.state, this.data.entityId)!;
    this.entityName = (attributeValue(entity, AttributeNames.entityName) ?? '').trim();
    const alias = (attributeValue(entity, AttributeNames.linkAlias) ?? '').trim();
    this.title = `Columns of ${this.entityName}${entity.tag === 'link-entity' && alias ? ` (${alias})` : ''}`;
    this.ticked = new Set(columnsInQuery(entity).keys());

    this.store.tree$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(tree => this.readQuery(tree));

    this.listFilter.columns$(this.entityName).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(filter => {
      this.filter = filter;
      this.refresh();
    });

    combineLatest([
      this.session.environment$.pipe(map(environment => !!environment), distinctUntilChanged()),
      columnsState$(name => this.attributeService.getAttributes(name), this.entityName,
        merge(this.retry$, this.attributeService.changes$)),
      this.signInState.needed$
    ]).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(([connected, state, signInNeeded]) => {
      this.status = !connected ? 'no-environment'
        : signInNeeded && state.status !== 'ready' ? 'sign-in'
          : state.status === 'none' ? 'loading' : state.status;
      this.columns = state.status === 'ready' ? state.columns : [];
      this.refresh();
    });
  }

  private readQuery(tree: ModelNode): void {
    const entity = nodeOf(this.store.state, this.data.entityId);
    this.query = columnsInQuery(entity);
    this.aggregateQuery = isFetchXmlTrue(attributeValue(tree, AttributeNames.rootAggregate) ?? '');
    this.hasAllAttributes = !!entity?.children.some(child => child.tag === 'all-attributes' && !child.disabled);
    this.refresh();
  }

  get ready(): boolean {
    return this.status === 'ready';
  }

  get narrowed(): boolean {
    return !!this.search || this.requiredOnly || !!this.selectedOnly || this.sources.some(source => source.pressed)
      || (this.filterPressed && this.filter.hidden.size > 0);
  }

  /** The filter is on and has a say about columns. */
  get filterShown(): boolean {
    return this.filter.status === 'on' || this.filter.status === 'loading' || this.filter.status === 'failed';
  }

  get canApply(): boolean {
    return this.ready && this.changes.add.length + this.changes.remove.length > 0;
  }

  get unlistedHint(): string {
    return `Power Explorer does not list this column for ${this.entityName}, so it cannot be unticked here. To remove it, delete its node in the tree.`;
  }

  get activeId(): string | null {
    const row = this.visible[this.activeIndex];
    return row ? this.rowId(row) : null;
  }

  rowId(row: PickerRow): string {
    return `column-option-${row.key}`;
  }

  isTicked(row: PickerRow): boolean {
    return isTicked(row, this.ticked);
  }

  marks(row: PickerRow) {
    return marksOf(row, this.ticked);
  }

  onSearch(text: string): void {
    this.search = text;
    this.showFromStart();
  }

  onSearchKey(event: KeyboardEvent): void {
    // The dialog leaves a prevented Escape alone: the first one only clears the text
    if (event.key === 'Escape' && this.search) {
      event.preventDefault();
      this.onSearch('');
    } else if (event.key === 'ArrowDown' && this.visible.length) {
      event.preventDefault();
      this.activate(0);
      this.viewport()?.elementRef.nativeElement.focus();
    }
  }

  setRequiredOnly(on: boolean): void {
    this.requiredOnly = on;
    this.showFromStart();
  }

  setSelectedOnly(on: boolean): void {
    this.selectedOnly = on ? new Set(this.rows.filter(row => row.inQuery || this.isTicked(row)).map(row => row.key)) : undefined;
    this.showFromStart();
  }

  setFilterPressed(on: boolean): void {
    this.filterPressed = on;
    this.showFromStart();
  }

  retryFilter(): void {
    this.filterToggle()?.nativeElement.focus();
    this.listFilter.retry();
  }

  setSource(source: SourceFilter, on: boolean): void {
    source.request?.unsubscribe();
    source.pressed = on;
    source.failed = false;
    source.columns = undefined;
    this.showFromStart();
    if (!on) return;

    source.request = source.load(this.entityName).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: columns => {
        source.columns = new Set(columns);
        this.showFromStart();
      },
      error: error => {
        console.error(`Error loading ${source.what} of entity ${this.entityName}:`, error);
        source.pressed = false;
        source.failed = true;
        this.showFromStart();
      }
    });
  }

  // The pressed button leaves the page with its block, so the focus is moved by hand
  retrySource(source: SourceFilter, index: number): void {
    this.sourceToggles()[index].nativeElement.focus();
    this.setSource(source, true);
  }

  clearSearchAndFilters(): void {
    this.search = '';
    this.requiredOnly = false;
    this.selectedOnly = undefined;
    this.filterPressed = false;
    this.sources.forEach(source => this.setSource(source, false));
    this.searchInput().nativeElement.focus();
  }

  retry(): void {
    this.searchInput().nativeElement.focus();
    this.retry$.next();
  }

  pick(row: PickerRow, index: number): void {
    this.activeIndex = index;
    this.setTicked(toggled(this.ticked, row));
  }

  toggleShown(): void {
    this.setTicked(toggledVisible(this.visible, this.ticked));
  }

  keep(key: string): void {
    const at = this.lost.findIndex(column => column.key === key);
    this.setTicked(new Set([...this.ticked, key]));
    const next = Math.min(at, this.lost.length - 1);
    // Runs after the block is redrawn: the list is taller once the warning is gone
    afterNextRender(() => {
      if (next >= 0) this.keepButtons()[next].nativeElement.focus();
      else this.focusColumn(key);
    }, { injector: this.injector });
  }

  onListKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const page = Math.max(1, Math.floor((this.viewport()?.getViewportSize() ?? 0) / ROW_HEIGHT) - 1);
    const last = this.visible.length - 1;
    const at = this.activeIndex;

    switch (event.key) {
      case 'ArrowDown': this.activate(at + 1); break;
      case 'ArrowUp':
        if (at === 0) this.searchInput().nativeElement.focus();
        else this.activate(at - 1);
        break;
      case 'Home': this.activate(0); break;
      case 'End': this.activate(last); break;
      case 'PageUp': this.activate(at - page); break;
      case 'PageDown': this.activate(at + page); break;
      case ' ':
        if (this.visible[at]) this.pick(this.visible[at], at);
        break;
      default: return;
    }
    event.preventDefault();
  }

  /** The active row has to stay drawn, or a screen reader loses it: it follows a scroll that would leave it behind. */
  onListScroll(): void {
    const viewport = this.viewport()!;
    const offset = viewport.measureScrollOffset();
    const first = Math.ceil(offset / ROW_HEIGHT);
    const end = Math.floor((offset + viewport.getViewportSize()) / ROW_HEIGHT);
    this.activeIndex = Math.min(Math.max(this.activeIndex, first), Math.max(first, end - 1), this.visible.length - 1);
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.apply();
    }
  }

  apply(): void {
    if (!this.canApply) return;

    const changes = this.changes;
    this.store.dispatch(changeColumns(this.data.entityId, changes));
    void this.announcer.announce(appliedAnnouncement(changes));
    this.dialogRef.close();
  }

  cancel(): void {
    this.dialogRef.close();
  }

  /** Focuses the list with the column active. A hidden column leaves the active row as it is. */
  private focusColumn(key: string): void {
    const list = this.viewport()?.elementRef.nativeElement;
    if (!list) {
      this.searchInput().nativeElement.focus();
      return;
    }
    const index = this.visible.findIndex(row => row.key === key);
    if (index >= 0) this.activate(index);
    list.focus();
  }

  private activate(index: number): void {
    this.activeIndex = Math.max(0, Math.min(index, this.visible.length - 1));
    const viewport = this.viewport();
    if (!viewport) return;

    const top = this.activeIndex * ROW_HEIGHT;
    const offset = viewport.measureScrollOffset();
    const size = viewport.getViewportSize();
    if (top < offset) viewport.scrollToOffset(top);
    else if (top + ROW_HEIGHT > offset + size) viewport.scrollToOffset(top + ROW_HEIGHT - size);
    this.cdr.markForCheck();
  }

  private setTicked(ticked: ReadonlySet<string>): void {
    this.ticked = ticked;
    this.refresh();
  }

  private showFromStart(): void {
    this.activeIndex = 0;
    this.refresh();
    this.viewport()?.scrollToOffset(0);
  }

  private refresh(): void {
    this.rows = this.ready ? pickerRows(this.columns, this.query) : [];
    const [forms, views] = this.sources;
    this.visible = visibleRows(this.rows, {
      search: this.search, requiredOnly: this.requiredOnly, onForms: forms.columns, inViews: views.columns, only: this.selectedOnly,
      filteredOut: this.filterPressed ? new Set([...this.filter.hidden].filter(key => !this.ticked.has(key))) : undefined
    });
    this.activeIndex = Math.max(0, Math.min(this.activeIndex, this.visible.length - 1));
    this.header = headerState(this.visible, this.ticked);
    this.lost = lostSettingsOf(this.rows, this.ticked);
    this.changes = changesOf(this.rows, this.ticked);
    this.summary = changesSummary(this.changes);
    this.selectedCount = this.ready ? this.rows.filter(row => this.isTicked(row)).length : this.ticked.size;

    const listed = this.rows.filter(row => row.known).length;
    const shown = this.visible.filter(row => row.known).length;
    this.countText = !this.ready ? '' : this.narrowed ? `${shown} of ${listed}` : listed === 1 ? '1 column' : `${listed} columns`;

    this.cdr.markForCheck();
    // A block above or below the list can come or go, and the list only watches the size of the window
    afterNextRender(() => this.viewport()?.checkViewportSize(), { injector: this.injector });
  }
}

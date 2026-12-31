import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import {
  ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, viewChild
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideMinus, lucideSearch } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';

export interface ListedColumn {
  id: string;
  /** As the header of the table names it */
  name: string;
  otherName: string;
  icon: string | null;
  hidden: boolean;
}

export interface ColumnVisibilityChange {
  ids: string[];
  shown: boolean;
}

const ROW_HEIGHT = 32;
/** The list is this tall at most, then it scrolls */
const MAX_LISTED_ROWS = 10;

let instances = 0;

/** The columns of the result: search them, hide them and bring them back. The icons of the types come from the table. */
@Component({
  selector: 'app-column-list',
  templateUrl: './column-list.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollingModule, NgIcon, HlmButtonImports, HlmInputGroupImports],
  providers: [provideIcons({ lucideCheck, lucideMinus, lucideSearch })],
  host: {
    class: 'flex min-h-0 flex-col max-h-[calc(100vh-140px)]',
    '(keydown.escape)': 'onEscape($event)'
  }
})
export class ColumnListComponent {
  private readonly injector = inject(Injector);
  private readonly viewport = viewChild<CdkVirtualScrollViewport>('viewport');
  private readonly searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');

  /** In the order of the table, hidden ones in their places */
  readonly columns = input.required<ListedColumn[]>();
  readonly canReset = input(false);
  readonly visibilityChange = output<ColumnVisibilityChange>();
  readonly layoutReset = output<void>();

  readonly rowHeight = ROW_HEIGHT;
  readonly idPrefix = `result-column-${++instances}-`;
  readonly search = signal('');
  private readonly activeAt = signal(0);

  readonly listed = computed(() => {
    const wanted = this.search().trim().toLowerCase();
    return wanted
      ? this.columns().filter(column => column.name.toLowerCase().includes(wanted) || column.otherName.toLowerCase().includes(wanted))
      : this.columns();
  });
  readonly activeIndex = computed(() => Math.max(0, Math.min(this.activeAt(), this.listed().length - 1)));
  private readonly shownCount = computed(() => this.columns().filter(column => !column.hidden).length);
  readonly countText = computed(() => `${this.shownCount()} of ${this.columns().length} shown`);
  readonly allState = computed((): 'true' | 'false' | 'mixed' => {
    const listed = this.listed();
    const hidden = listed.filter(column => column.hidden).length;
    return !hidden && listed.length ? 'true' : hidden === listed.length ? 'false' : 'mixed';
  });
  readonly listHeight = computed(() => Math.min(this.listed().length, MAX_LISTED_ROWS) * ROW_HEIGHT);

  readonly trackColumn = (_: number, column: ListedColumn): string => column.id;

  /** A column name can hold characters an id cannot be looked up with: the place in the list stands for it */
  rowId(index: number): string {
    return this.idPrefix + index;
  }

  isLastShown(column: ListedColumn): boolean {
    return !column.hidden && this.shownCount() === 1;
  }

  onSearch(text: string): void {
    this.search.set(text);
    this.activeAt.set(0);
    this.viewport()?.scrollToOffset(0);
    // the viewport only watches the size of the window
    afterNextRender(() => this.viewport()?.checkViewportSize(), { injector: this.injector });
  }

  onSearchKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' && this.listed().length) {
      event.preventDefault();
      this.activate(0);
      this.viewport()?.elementRef.nativeElement.focus();
    }
  }

  /** The first Escape only clears the search: the popover leaves a prevented one alone */
  onEscape(event: Event): void {
    if (this.search()) {
      event.preventDefault();
      this.searchInput().nativeElement.focus();
      this.onSearch('');
    }
  }

  toggle(column: ListedColumn, index: number): void {
    this.activeAt.set(index);
    if (!this.isLastShown(column)) {
      this.visibilityChange.emit({ ids: [column.id], shown: column.hidden });
    }
  }

  toggleListed(): void {
    const listed = this.listed();
    if (listed.length) {
      this.visibilityChange.emit({ ids: listed.map(column => column.id), shown: this.allState() !== 'true' });
    }
  }

  reset(): void {
    if (this.canReset()) {
      this.layoutReset.emit();
    }
  }

  onListKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const page = Math.max(1, Math.floor((this.viewport()?.getViewportSize() ?? 0) / ROW_HEIGHT) - 1);
    const at = this.activeIndex();

    switch (event.key) {
      case 'ArrowDown': this.activate(at + 1); break;
      case 'ArrowUp':
        if (at === 0) this.searchInput().nativeElement.focus();
        else this.activate(at - 1);
        break;
      case 'Home': this.activate(0); break;
      case 'End': this.activate(this.listed().length - 1); break;
      case 'PageUp': this.activate(at - page); break;
      case 'PageDown': this.activate(at + page); break;
      case ' ':
        if (this.listed()[at]) this.toggle(this.listed()[at], at);
        break;
      default: return;
    }
    event.preventDefault();
  }

  /** The active row has to stay drawn, or a screen reader loses it: it follows a scroll that would leave it behind */
  onListScroll(): void {
    const viewport = this.viewport()!;
    const offset = viewport.measureScrollOffset();
    const first = Math.ceil(offset / ROW_HEIGHT);
    const end = Math.floor((offset + viewport.getViewportSize()) / ROW_HEIGHT);
    this.activeAt.set(Math.min(Math.max(this.activeIndex(), first), Math.max(first, end - 1)));
  }

  private activate(index: number): void {
    this.activeAt.set(Math.max(0, Math.min(index, this.listed().length - 1)));
    const viewport = this.viewport();
    if (!viewport) return;

    const top = this.activeIndex() * ROW_HEIGHT;
    const offset = viewport.measureScrollOffset();
    const size = viewport.getViewportSize();
    if (top < offset) viewport.scrollToOffset(top);
    else if (top + ROW_HEIGHT > offset + size) viewport.scrollToOffset(top + ROW_HEIGHT - size);
  }
}

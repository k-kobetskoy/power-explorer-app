import { CdkMenuTrigger } from '@angular/cdk/menu';
import {
  AfterViewChecked, AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, OnChanges,
  OnDestroy, Output, QueryList, SimpleChanges, ViewChild, ViewChildren, inject
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowRightLeft, lucideChevronDown, lucideDatabase, lucideListFilter, lucideLogOut, lucidePlus, lucideRefreshCw, lucideUserRound, lucideX
} from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { avatarColor, accountName, initials } from '../../components/shared/avatar';
import { AppMenuComponent } from '../../components/toolbar/app-menu/app-menu.component';
import { ThemeMenuComponent } from '../../components/toolbar/theme-menu/theme-menu.component';
import { AccountInfo } from '../../models/account-info';
import { EnvironmentModel } from '../../models/environment-model';
import { TabMark } from '../tab-attention';

export interface StripTab {
  id: string;
  name: string;
  user: string;
  number: string;
  environment: EnvironmentModel | null;
  account: AccountInfo | null;
  isNew: boolean;
  canClose: boolean;
  busy: boolean;
  /** Metadata is loading, so it cannot be asked for again */
  reloading: boolean;
  mark: TabMark | null;
  /** The list filter that is turned on, empty when none is */
  filterName: string;
}

/** The name keeps 48 px, or all of itself when it is shorter. 1 px is for the rounding of widths */
function userFits(tab: HTMLElement): boolean {
  const user = tab.querySelector('.tab-user');
  if (!user) {
    return true;
  }
  const width = (element: Element | null) => element?.getBoundingClientRect().width ?? 0;
  const room = width(tab.querySelector('.tab-label')) - width(user) - width(tab.querySelector('.tab-number'));
  return room >= Math.min(tab.querySelector('.tab-name')!.scrollWidth, 48) - 1;
}

/** The tabs above the page. It only shows what it is given and says what the user asked for */
@Component({
  selector: 'app-tab-strip',
  imports: [NgIcon, AppMenuComponent, ThemeMenuComponent, HlmButtonImports, HlmDropdownMenuImports, HlmSpinnerImports, HlmTooltip],
  providers: [provideIcons({
    lucideArrowRightLeft, lucideChevronDown, lucideDatabase, lucideListFilter, lucideLogOut, lucidePlus, lucideRefreshCw, lucideUserRound, lucideX
  })],
  templateUrl: './tab-strip.component.html',
  styleUrls: ['./tab-strip.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class TabStripComponent implements OnChanges, AfterViewInit, AfterViewChecked, OnDestroy {
  @Input({ required: true }) tabs: StripTab[] = [];
  @Input({ required: true }) activeId: string;
  @Input() newTabKeys = '';
  @Input() filterKeys = '';
  @Input() canReopen = false;

  @Output() readonly activate = new EventEmitter<string>();
  @Output() readonly closeTab = new EventEmitter<string>();
  @Output() readonly newTab = new EventEmitter<void>();
  @Output() readonly changeEnvironment = new EventEmitter<void>();
  @Output() readonly reloadMetadata = new EventEmitter<void>();
  @Output() readonly filterLists = new EventEmitter<void>();
  @Output() readonly signOut = new EventEmitter<void>();
  @Output() readonly reopenTab = new EventEmitter<void>();

  @ViewChild('list', { static: true }) private list: ElementRef<HTMLElement>;
  @ViewChildren('item') private items: QueryList<ElementRef<HTMLElement>>;
  @ViewChildren('tabButton', { read: CdkMenuTrigger }) private triggers: QueryList<CdkMenuTrigger>;

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  focusedId: string | null = null;
  private revealActive = false;

  private unfitted = false;

  private readonly refit = () => this.fit();
  private readonly sizes = new ResizeObserver(this.refit);

  ngOnChanges(changes: SimpleChanges): void {
    this.unfitted = true;
    this.revealActive ||= !!changes['activeId'] || changes['tabs']?.previousValue?.length !== this.tabs.length;
  }

  ngAfterViewInit(): void {
    // The host follows the window, which the list and the tabs do not always do
    this.sizes.observe(this.element.nativeElement);
    this.sizes.observe(this.list.nativeElement);
    this.items.forEach(item => this.sizes.observe(item.nativeElement));
    this.items.changes.subscribe(() => this.items.forEach(item => this.sizes.observe(item.nativeElement)));
    // What fits depends on the width of the text, which a web font changes when it arrives
    document.fonts.addEventListener('loadingdone', this.refit);
  }

  ngAfterViewChecked(): void {
    if (this.unfitted) {
      this.unfitted = false;
      this.fit();
    }
    if (this.revealActive) {
      this.revealActive = false;
      this.reveal(this.activeId);
    }
  }

  ngOnDestroy(): void {
    this.sizes.disconnect();
    document.fonts.removeEventListener('loadingdone', this.refit);
  }

  get active(): StripTab | undefined {
    return this.tabs.find(tab => tab.id === this.activeId);
  }

  /** The one tab the Tab key stops at */
  get tabStop(): string {
    return this.tabs.some(tab => tab.id === this.focusedId) ? this.focusedId! : this.activeId;
  }

  get containsFocus(): boolean {
    return this.element.nativeElement.contains(document.activeElement);
  }

  focusTab(id: string): void {
    this.button(id)?.focus();
    // Focus alone leaves a tab that is partly visible where it is, under the fade
    this.reveal(id);
  }

  hasMenu(tab: StripTab): boolean {
    return tab.id === this.activeId && !tab.isNew;
  }

  initialsOf(account: AccountInfo): string {
    return initials(accountName(account));
  }

  colorOf(account: AccountInfo): string {
    return avatarColor(accountName(account));
  }

  ariaLabel(tab: StripTab): string {
    const state = tab.mark?.reason.toLowerCase() ?? (tab.busy ? 'running' : '');
    return [this.environmentTitle(tab), tab.account?.name, tab.account?.username, state]
      .filter(Boolean).join(', ');
  }

  tooltip(tab: StripTab): string {
    return [
      this.environmentTitle(tab), tab.environment?.url,
      tab.account?.name, tab.account?.username, tab.mark?.reason
    ].filter(Boolean).join('\n');
  }

  onTabClick(tab: StripTab): void {
    if (tab.id !== this.activeId) {
      this.activate.emit(tab.id);
    }
  }

  onMiddleClick(event: MouseEvent, tab: StripTab): void {
    if (event.button === 1 && tab.canClose) {
      this.closeTab.emit(tab.id);
    }
  }

  onKeydown(event: KeyboardEvent, tab: StripTab): void {
    const index = this.tabs.indexOf(tab);
    const count = this.tabs.length;
    const menuKey = event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey) || (event.key === 'ArrowDown' && event.altKey);
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    const target = !plain ? undefined : {
      ArrowLeft: (index + count - 1) % count,
      ArrowRight: (index + 1) % count,
      Home: 0,
      End: count - 1
    }[event.key];

    if (target !== undefined) {
      this.focusTab(this.tabs[target].id);
    } else if (plain && event.key === 'Delete' && tab.canClose) {
      this.closeTab.emit(tab.id);
    } else if (menuKey && this.hasMenu(tab)) {
      const trigger = this.triggers.get(index)!;
      trigger.open();
      trigger.getMenu()?.focusFirstItem('keyboard');
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  onWheel(event: WheelEvent): void {
    const list = this.list.nativeElement;
    if (list.scrollWidth > list.clientWidth) {
      list.scrollLeft += event.deltaX || event.deltaY;
      event.preventDefault();
    }
  }

  updateFades(): void {
    const list = this.list.nativeElement;
    list.toggleAttribute('data-fade-left', list.scrollLeft > 0);
    list.toggleAttribute('data-fade-right', list.scrollLeft + list.clientWidth < list.scrollWidth - 1);
  }

  private environmentTitle(tab: StripTab): string {
    return tab.environment ? tab.environment.friendlyName + tab.number : tab.name;
  }

  /** Drops the user from the tabs where it would leave the name too little. The number always stays */
  private fit(): void {
    const list = this.list.nativeElement;
    const tabs = this.items.map(item => item.nativeElement);
    // Measured with every user in place, and as if the pointer was on no tab, so a hover changes nothing
    list.setAttribute('data-measuring', '');
    tabs.forEach(tab => tab.removeAttribute('data-user-hidden'));
    const crowded = tabs.filter(tab => !userFits(tab));
    crowded.forEach(tab => tab.setAttribute('data-user-hidden', ''));
    list.removeAttribute('data-measuring');
    this.updateFades();
  }

  private reveal(id: string): void {
    this.button(id)?.parentElement!.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private button(id: string): HTMLElement | null {
    return this.element.nativeElement.querySelector<HTMLElement>(`[data-id="${id}"] .tab-button`);
  }
}

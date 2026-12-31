import { ComponentRef, EnvironmentInjector, EnvironmentProviders, Provider, ViewContainerRef, createEnvironmentInjector } from '@angular/core';
import { BehaviorSubject, Observable, forkJoin } from 'rxjs';
import { TabMemory } from './tab-memory';
import { SavedTab } from './tab-storage';
import { QueryTabPageComponent } from './query-tab-page.component';
import { ScreenName, TabScreen } from './tab-screen';
import { focusKeepingListClosed } from '../components/query-builder/control-panel/query-forms/helpers/clear-field';
import { SessionService } from '../services/session.service';
import { SessionStore } from '../services/session-store';
import { TabConnection } from './tab-commands';
import { provideQueryTab } from './query-tab-providers';
import { TabActivity } from './tab-activity';
import { TabAttention } from './tab-attention';
import { TabDialog } from './tab-dialog';
import { TabOverlayService } from './tab-overlays';

interface ScrollPosition {
  element: Element;
  top: number;
  left: number;
}

/** One tab page with its own injector. Only `QueryTabs` creates and changes it. */
export class QueryTab {
  /** What the document forgets when the view leaves it, kept while the tab is hidden. */
  focused: HTMLElement | null = null;
  scrolled: ScrollPosition[] = [];
  /** A click on the tab strip takes the focus away before the tab is hidden */
  lastFocused: HTMLElement | null = null;

  constructor(readonly id: string, readonly injector: EnvironmentInjector, readonly page: ComponentRef<QueryTabPageComponent>) {
    this.element.addEventListener('focusin', event => this.lastFocused = event.target as HTMLElement);
  }

  get element(): HTMLElement {
    return this.page.location.nativeElement;
  }
}

/** The open tabs in their order, and the one on screen */
export interface TabList {
  tabs: QueryTab[];
  shown: QueryTab | null;
}

/** Opens, shows, hides and closes tabs in one place of the page. At most one tab is on screen. */
export class QueryTabs {
  private readonly tabs: QueryTab[] = [];
  private shown: QueryTab | null = null;
  private readonly changes = new BehaviorSubject<TabList>({ tabs: [], shown: null });
  readonly changes$: Observable<TabList> = this.changes.asObservable();

  constructor(private readonly outlet: ViewContainerRef, private readonly parent: EnvironmentInjector) {}

  get list(): TabList {
    return this.changes.value;
  }

  private publish(): void {
    this.changes.next({ tabs: [...this.tabs], shown: this.shown });
  }

  /**
   * Creates a tab of a session and shows it, unless it is opened `hidden`. `overrides` replace providers of the tab.
   * With `stored` the screen is chosen once the session is read: the builder when it has an environment, the start
   * screen when it has none. A `saved` tab comes back with its query, on the screen it had. `at` is the place of
   * the tab among the others, the end without it. With a `connection` the tab has it from the start.
   */
  open(sessionId: string, overrides: (Provider | EnvironmentProviders)[] = [], screen: ScreenName | 'stored' = 'builder',
    { saved, connection, hidden = false, at = this.tabs.length }:
      { saved?: SavedTab, connection?: TabConnection, hidden?: boolean, at?: number } = {}): QueryTab {
    if (!hidden && this.shown) this.hide(this.shown);

    const injector = createEnvironmentInjector([provideQueryTab(sessionId), overrides], this.parent);
    // Before the services that act on the tab on screen are made
    if (hidden) injector.get(TabActivity).setActive(false);
    const tabScreen = injector.get(TabScreen);
    tabScreen.show(screen === 'stored' || saved ? 'loading' : screen);
    const memory = injector.get(TabMemory);
    if (saved) memory.restore(saved);
    const session = injector.get(SessionService);
    if (connection) {
      const store = injector.get(SessionStore);
      store.setAccount(connection.account);
      store.setEnvironment(connection.environment);
    }
    forkJoin([session.loadActiveAccount(), session.restoreConnection()]).subscribe(([, environment]) => {
      if (tabScreen.name === 'loading') {
        // Without an environment only the start screen or the builder the user chose to work in
        const wanted = saved ? saved.screen : 'start';
        tabScreen.show(environment ? 'builder' : wanted);
      }
      memory.loaded();
    });

    const page = this.outlet.createComponent(QueryTabPageComponent, { environmentInjector: injector });
    const tab = new QueryTab(sessionId, injector, page);
    this.tabs.splice(at, 0, tab);
    if (hidden) {
      // Before the first change detection: nothing of the page is made, and nothing asks for data, until it is shown
      this.outlet.detach(this.outlet.indexOf(page.hostView));
    } else {
      this.shown = tab;
    }
    this.publish();
    return tab;
  }

  /** Puts a hidden tab back on screen with its focus and scroll positions; the one on screen is hidden first. */
  show(tab: QueryTab): void {
    if (tab === this.shown || !this.tabs.includes(tab)) return;
    if (this.shown) this.hide(this.shown);

    this.outlet.insert(tab.page.hostView);
    this.shown = tab;
    tab.injector.get(TabActivity).setActive(true);
    // The view was not checked while it was away: bring it up to date before anything is measured or focused
    tab.page.changeDetectorRef.detectChanges();

    if (tab.focused?.isConnected) {
      focusKeepingListClosed(tab.focused);
    } else {
      focusStart(tab);
    }
    for (const { element, top, left } of tab.scrolled) {
      element.scrollTop = top;
      element.scrollLeft = left;
    }
    tab.focused = null;
    tab.scrolled = [];
    this.publish();
    // Last, so a dialog that waited gives the focus back to where it was
    tab.injector.get(TabAttention).open();
  }

  /** Takes the tab off the screen. It stays alive: requests go on and results arrive. */
  hide(tab: QueryTab): void {
    if (tab !== this.shown) return;

    // First: a closing popup gives the focus back to the field it was opened from
    tab.injector.get(TabOverlayService).closeOwnOverlays();
    closeMenusAndTooltips();
    const active = document.activeElement;
    const inTab = active instanceof HTMLElement && tab.element.contains(active) ? active : null;
    tab.focused = inTab ?? tab.lastFocused;
    tab.scrolled = scrollPositions(tab.element);
    // While the tab is still on screen: fields apply their text as the focus leaves
    inTab?.blur();

    tab.injector.get(TabActivity).setActive(false);
    this.outlet.detach(this.outlet.indexOf(tab.page.hostView));
    this.shown = null;
  }

  /** Destroys the tab: its view, its dialogs, its requests and its listeners. */
  close(tab: QueryTab): void {
    const index = this.tabs.indexOf(tab);
    if (index < 0) return;
    this.tabs.splice(index, 1);
    if (tab === this.shown) this.shown = null;

    tab.injector.get(TabActivity).setActive(false);
    // Before the page and the injector go: closing a dialog calls back into them
    tab.injector.get(TabDialog).closeOwnDialogs();
    tab.page.destroy();
    tab.injector.destroy();
    this.publish();
  }

  closeAll(): void {
    [...this.tabs].forEach(tab => this.close(tab));
  }
}

/** Puts the focus where a tab starts */
export function focusStart(tab: QueryTab): void {
  const start = tab.element.querySelector<HTMLElement>('[data-autofocus]') ?? tab.element.querySelector<HTMLElement>('[data-tree]');
  if (start) focusKeepingListClosed(start);
}

/** They live on the body, so they would stay over the next tab. Both close on Escape */
function closeMenusAndTooltips(): void {
  // The menu of the CDK reads `keyCode`, the tooltip reads `key`
  const escape = () => new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27 });
  document.querySelectorAll('.cdk-overlay-container [role="menu"]').forEach(menu => menu.dispatchEvent(escape()));
  window.dispatchEvent(escape());
}

function scrollPositions(root: Element): ScrollPosition[] {
  return [root, ...Array.from(root.querySelectorAll('*'))]
    .filter(element => element.scrollTop || element.scrollLeft)
    .map(element => ({ element, top: element.scrollTop, left: element.scrollLeft }));
}

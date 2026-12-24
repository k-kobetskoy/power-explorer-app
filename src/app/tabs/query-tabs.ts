import { ComponentRef, EnvironmentInjector, EnvironmentProviders, Provider, ViewContainerRef, createEnvironmentInjector } from '@angular/core';
import { QueryBuilderComponent } from '../components/query-builder/query-builder.component';
import { focusKeepingListClosed } from '../components/query-builder/control-panel/query-forms/helpers/clear-field';
import { SessionService } from '../services/session.service';
import { provideQueryTab } from './query-tab-providers';
import { TabActivity } from './tab-activity';
import { TabDialog } from './tab-dialog';
import { TabOverlayService } from './tab-overlays';

interface ScrollPosition {
  element: Element;
  top: number;
  left: number;
}

/** One query builder page with its own injector. Only `QueryTabs` creates and changes it. */
export class QueryTab {
  /** What the document forgets when the view leaves it, kept while the tab is hidden. */
  focused: HTMLElement | null = null;
  scrolled: ScrollPosition[] = [];

  constructor(readonly injector: EnvironmentInjector, readonly page: ComponentRef<QueryBuilderComponent>) {}

  get element(): HTMLElement {
    return this.page.location.nativeElement;
  }
}

/** Opens, shows, hides and closes tabs in one place of the page. At most one tab is on screen. */
export class QueryTabs {
  private readonly tabs = new Set<QueryTab>();
  private shown: QueryTab | null = null;

  constructor(private readonly outlet: ViewContainerRef, private readonly parent: EnvironmentInjector) {}

  /** Creates a tab of a session and shows it. `overrides` replace providers of the tab. */
  open(sessionId: string, overrides: (Provider | EnvironmentProviders)[] = []): QueryTab {
    if (this.shown) this.hide(this.shown);

    const injector = createEnvironmentInjector([provideQueryTab(sessionId), overrides], this.parent);
    const session = injector.get(SessionService);
    session.updateActiveAccount();
    session.updateActiveEnvironment();

    const page = this.outlet.createComponent(QueryBuilderComponent, { environmentInjector: injector });
    const tab = new QueryTab(injector, page);
    this.tabs.add(tab);
    this.shown = tab;
    return tab;
  }

  /** Puts a hidden tab back on screen with its focus and scroll positions; the one on screen is hidden first. */
  show(tab: QueryTab): void {
    if (tab === this.shown || !this.tabs.has(tab)) return;
    if (this.shown) this.hide(this.shown);

    this.outlet.insert(tab.page.hostView);
    this.shown = tab;
    tab.injector.get(TabActivity).setActive(true);
    // The view was not checked while it was away: bring it up to date before anything is measured or focused
    tab.page.changeDetectorRef.detectChanges();

    if (tab.focused?.isConnected) focusKeepingListClosed(tab.focused);
    for (const { element, top, left } of tab.scrolled) {
      element.scrollTop = top;
      element.scrollLeft = left;
    }
    tab.focused = null;
    tab.scrolled = [];
  }

  /** Takes the tab off the screen. It stays alive: requests go on and results arrive. */
  hide(tab: QueryTab): void {
    if (tab !== this.shown) return;

    // First: a closing popup gives the focus back to the field it was opened from
    tab.injector.get(TabOverlayService).closeOwnOverlays();
    const active = document.activeElement;
    tab.focused = active instanceof HTMLElement && tab.element.contains(active) ? active : null;
    tab.scrolled = scrollPositions(tab.element);
    // While the tab is still on screen: fields apply their text as the focus leaves
    tab.focused?.blur();

    tab.injector.get(TabActivity).setActive(false);
    this.outlet.detach(this.outlet.indexOf(tab.page.hostView));
    this.shown = null;
  }

  /** Destroys the tab: its view, its dialogs, its requests and its listeners. */
  close(tab: QueryTab): void {
    if (!this.tabs.delete(tab)) return;
    if (tab === this.shown) this.shown = null;

    tab.injector.get(TabActivity).setActive(false);
    // Before the page and the injector go: closing a dialog calls back into them
    tab.injector.get(TabDialog).closeOwnDialogs();
    tab.page.destroy();
    tab.injector.destroy();
  }

  closeAll(): void {
    [...this.tabs].forEach(tab => this.close(tab));
  }
}

function scrollPositions(root: Element): ScrollPosition[] {
  return [root, ...Array.from(root.querySelectorAll('*'))]
    .filter(element => element.scrollTop || element.scrollLeft)
    .map(element => ({ element, top: element.scrollTop, left: element.scrollLeft }));
}

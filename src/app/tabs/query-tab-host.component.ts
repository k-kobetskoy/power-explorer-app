import { LiveAnnouncer } from '@angular/cdk/a11y';
import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, EnvironmentInjector, OnInit, ViewChild, ViewContainerRef,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import {
  Observable, combineLatest, concatMap, debounceTime, filter, firstValueFrom, map, merge, of, shareReplay, switchMap, tap
} from 'rxjs';
import { FIRST_SESSION_ID, MAX_CLOSED_TABS } from '../../../shared/sessions';
import { SavedQueriesService } from '../components/query-builder/saved-queries/saved-queries.service';
import { SharedQueryResult, loadSharedQuery } from '../components/query-builder/share-link/load-shared-query';
import { ListFilterDialogService } from '../components/query-builder/list-filter/list-filter-dialog.service';
import { ShortcutKeysService } from '../components/query-builder/services/shortcuts/shortcut-keys.service';
import { isMacPlatform, keysLabel } from '../components/query-builder/services/shortcuts/shortcut-table';
import { ConnectionsDesktopComponent } from '../components/toolbar/connections/connections-desktop/connections-desktop.component';
import { AuthProvider } from '../platform/auth-provider';
import { CacheStorageService } from '../services/data-sorage/cache-storage.service';
import { NotificationService } from '../services/notification.service';
import { SharedLinks } from '../platform/shared-links';
import { SessionStore } from '../services/session-store';
import { SessionService } from '../services/session.service';
import { QueryTab, QueryTabs, TabList, focusStart } from './query-tabs';
import { TabAccounts } from './tab-accounts';
import { TabActions, TabCommands } from './tab-commands';
import { TabLabels, fullLabel } from './tab-labels';
import { TabMemory } from './tab-memory';
import { SavedTab, TabStorage } from './tab-storage';
import { TabScreen } from './tab-screen';
import { TabState, tabState$ } from './tab-state';
import { StripTab, TabStripComponent } from './tab-strip/tab-strip.component';

/** How long after a change the tabs are written; a closing page writes at once */
const SAVE_DELAY_MS = 300;

interface StripView {
  tabs: StripTab[];
  activeId: string;
}

/** What brings a closed tab back. `saved.position` is the place it had */
interface ClosedTab {
  id: string;
  saved: SavedTab;
}

/** The route of the query builder: the tab strip and the page of the tab on screen */
@Component({
  selector: 'app-query-tab-host',
  imports: [AsyncPipe, TabStripComponent],
  template: `
    @if (view$ | async; as view) {
      <app-tab-strip [tabs]="view.tabs" [activeId]="view.activeId" [newTabKeys]="(newTabKeys$ | async) ?? ''" [filterKeys]="(filterKeys$ | async) ?? ''" (activate)="activate($event)" (closeTab)="close($event)"
        (newTab)="openNew()" (changeEnvironment)="changeEnvironment()" (reloadMetadata)="reloadMetadata()" (filterLists)="filterLists()" (signOut)="signOut()"
        [canReopen]="canReopen" (reopenTab)="reopen('tab')" />
    }
    <div class="tab-page" id="tab-page" role="tabpanel" [attr.aria-labelledby]="activeTabId">
      <ng-container #outlet />
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class QueryTabHostComponent implements OnInit {
  @ViewChild('outlet', { read: ViewContainerRef, static: true }) private readonly outlet: ViewContainerRef;
  @ViewChild(TabStripComponent) private readonly strip?: TabStripComponent;

  private readonly injector = inject(EnvironmentInjector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly authProvider = inject(AuthProvider);
  private readonly tabAccounts = inject(TabAccounts);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly commands = inject(TabCommands);
  private readonly storage = inject(TabStorage);
  private readonly sharedLinks = inject(SharedLinks);
  private readonly labels = new TabLabels();
  private readonly announced = new Map<string, string | undefined>();
  private tabs: QueryTabs;
  /** The last closed one at the end. Kept in memory only */
  private readonly closed: ClosedTab[] = [];
  private destroyed = false;

  view$: Observable<StripView>;
  activeTabId: string | null = null;
  private readonly shortcutKeys = inject(ShortcutKeysService);
  readonly newTabKeys$ = this.shortcutKeys.keys$('new-tab').pipe(
    map(keys => keys[0] ? `(${keysLabel(keys[0], isMacPlatform())})` : ''));
  readonly filterKeys$ = this.shortcutKeys.keys$('list-filter').pipe(
    map(keys => keys[0] ? keysLabel(keys[0], isMacPlatform()) : ''));

  async ngOnInit(): Promise<void> {
    this.tabs = new QueryTabs(this.outlet, this.injector);
    this.view$ = this.tabs.changes$.pipe(
      // Hidden tabs may be opened before the one on screen
      filter(list => !!list.shown),
      switchMap(list => combineLatest(list.tabs.map(tabState$)).pipe(map(states => this.view(list, states)))),
      tap(view => this.showTitle(view)),
      shareReplay({ bufferSize: 1, refCount: true }));

    this.commands.actions = this.keyActions();

    const saving = this.tabs.changes$.pipe(
      switchMap(list => merge(of(list), ...list.tabs.map(tab => tab.injector.get(TabMemory).changes$))),
      debounceTime(SAVE_DELAY_MS)
    ).subscribe(() => this.save());
    const saveNow = () => {
      this.tabs.list.shown?.injector.get(TabMemory).applyTypedText();
      this.save();
    };
    window.addEventListener('pagehide', saveNow);

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.commands.actions = null;
      // No save here: the editors are gone by now, and their text with them. `pagehide` wrote it
      window.removeEventListener('pagehide', saveNow);
      saving.unsubscribe();
      this.tabs.closeAll();
    });

    const saved = this.storage.read();
    const sessionIds = await this.authProvider.startSession([...saved.keys()]).catch(error => {
      console.error('Could not read the stored sessions:', error?.message);
      return [FIRST_SESSION_ID];
    });
    if (!this.destroyed) {
      this.restore(sessionIds, saved);
      this.openSharedLinks();
    }
  }

  // Only once the tabs are there. One link after another, in the order they came
  private openSharedLinks(): void {
    this.sharedLinks.links$.pipe(
      concatMap(link => loadSharedQuery(link)),
      concatMap(result => this.openShared(result)
        // One failure must not end the listening. Nothing of the link is logged
        .catch(() => console.error('Could not open a shared query'))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  /** Into the tab on screen when it has no query of its own, as a file opens */
  private async openShared(result: SharedQueryResult): Promise<void> {
    // A stored tab first reads its account and environment, and its query
    await firstValueFrom(this.tabs.list.shown!.injector.get(TabMemory).loaded$);
    const tab = this.tabs.list.shown!;
    if ('problem' in result) {
      tab.injector.get(NotificationService).showError(result.problem);
      return;
    }

    const savedQueries = tab.injector.get(SavedQueriesService);
    // Such a tab may be on the start screen: the query needs the builder
    if (savedQueries.isFree) {
      tab.injector.get(TabScreen).show('builder');
      tab.page.changeDetectorRef.detectChanges();
    }
    await savedQueries.openShared(result.query.xml, result.query.environment);
  }

  get canReopen(): boolean {
    return this.closed.length > 0;
  }

  openNew(): void {
    const sessionId = crypto.randomUUID();
    this.claim(sessionId);
    this.tabs.open(sessionId, [], 'start');
  }

  activate(id: string): void {
    const tab = this.tab(id);
    if (tab) {
      this.tabs.show(tab);
    }
  }

  close(id: string): void {
    const tab = this.tab(id);
    if (!tab) {
      return;
    }
    const focusInStrip = this.strip?.containsFocus;
    const { tabs, shown } = this.tabs.list;
    const position = tabs.indexOf(tab);
    if (tab === shown) {
      const neighbor = tabs[position + 1] ?? tabs[position - 1];
      if (neighbor) {
        this.tabs.show(neighbor);
      } else {
        this.openNew();
      }
    }
    // After the tab left the screen: a field applies its text as the focus leaves
    this.remember(tab, position);
    this.discard(tab);

    if (focusInStrip) {
      this.changeDetector.detectChanges();
      this.strip!.focusTab(this.tabs.list.shown!.id);
    }
  }

  /** The last closed tab comes back to its place. The focus goes to its tab in the strip, or into its page */
  async reopen(focus: 'tab' | 'page'): Promise<void> {
    const closed = this.closed.pop();
    if (!closed) {
      return;
    }
    // Before the tab is opened: it reads its account and environment at once
    await this.authProvider.reopenSession(closed.id)
      .catch(error => console.error('Could not reopen the session:', error?.message));
    if (this.destroyed) {
      return;
    }
    const { tabs } = this.tabs.list;
    // Such as the one that took the place of the last closed tab
    const blank = tabs.length === 1 && tabs[0].injector.get(TabMemory).isBlank ? tabs[0] : null;
    const tab = this.tabs.open(closed.id, [], 'stored', { saved: closed.saved, at: closed.saved.position });
    // At once, so the tab can be closed and reopened again while its session is still being read
    this.storage.write(tab.id, { ...closed.saved, shownAt: Date.now() });
    if (blank) {
      this.discard(blank);
    }
    // Not before: until the session is read the tab is called "New tab"
    tab.injector.get(TabMemory).loaded$.subscribe(() => this.focusReopened(tab, focus));
  }

  changeEnvironment(): void {
    // The dialog service of the tab, so the dialog works with its session and closes with it
    this.tabs.list.shown!.injector.get(HlmDialogService).open(ConnectionsDesktopComponent, {
      contentClass: 'max-h-[min(800px,calc(100vh-2rem))] overflow-hidden p-0 sm:max-w-[560px]',
      // the dialog itself takes the focus on open: no field or list entry looks preselected
      autoFocus: 'dialog'
    });
  }

  reloadMetadata(): void {
    const { injector } = this.tabs.list.shown!;
    const cache = injector.get(CacheStorageService);
    // Not while the previous reload is still loading: a second click must not send the requests twice
    if (injector.get(SessionStore).environment && cache.pending === 0) {
      cache.reload();
    }
  }

  filterLists(): void {
    const tab = this.tabs.list.shown!;
    // The menu item goes with the menu: the dialog gives the focus back to what has it now
    this.strip!.focusTab(tab.id);
    tab.injector.get(ListFilterDialogService).open();
  }

  /** The tab goes back to the start screen and keeps its query */
  signOut(): void {
    const { injector } = this.tabs.list.shown!;
    injector.get(SessionService).logout().subscribe(() => injector.get(TabScreen).show('start'));
  }

  /** The tabs in their order, the one that was on screen last shown */
  private restore(sessionIds: string[], saved: Map<string, SavedTab>): void {
    const shownAt = (id: string) => saved.get(id)?.shownAt ?? 0;
    const shown = sessionIds.reduce((latest, id) => shownAt(id) > shownAt(latest) ? id : latest);
    for (const id of sessionIds) {
      this.tabs.open(id, [], 'stored', { saved: saved.get(id), hidden: id !== shown });
    }
  }

  private save(): void {
    this.tabs.list.tabs.forEach((tab, position) => {
      const entry = tab.injector.get(TabMemory).entry(position);
      if (entry) {
        this.storage.write(tab.id, entry);
      } else if (entry === null) {
        this.storage.remove(tab.id);
      }
    });
  }

  /** Keeps what `reopen` needs. Call it while the tab is still there */
  private remember(tab: QueryTab, position: number): void {
    let saved = tab.injector.get(TabMemory).entry(position);
    // Still being read: what was stored of it is all it has
    if (saved === undefined) {
      const stored = this.storage.read().get(tab.id);
      saved = stored && { ...stored, position };
    }
    if (saved) {
      this.closed.push({ id: tab.id, saved });
      this.closed.splice(0, this.closed.length - MAX_CLOSED_TABS);
    }
  }

  private discard(tab: QueryTab): void {
    // The call goes out before the tab and its services are destroyed
    tab.injector.get(SessionService).closeSession().subscribe({
      error: error => console.error('Could not close the session:', error?.message)
    });
    this.tabs.close(tab);
    // After the tab left the list: nothing writes its entry any more
    this.storage.remove(tab.id);
  }

  private focusReopened(tab: QueryTab, focus: 'tab' | 'page'): void {
    // The user may have left the tab while its session was read
    if (this.tabs.list.shown !== tab) {
      return;
    }
    this.changeDetector.detectChanges();
    if (focus === 'tab') {
      this.strip!.focusTab(tab.id);
      return;
    }
    tab.page.changeDetectorRef.detectChanges();
    focusStart(tab);
    const label = this.strip!.tabs.find(other => other.id === tab.id)!;
    void this.announcer.announce(`Reopened ${fullLabel(label)}`, 'polite');
  }

  // Makes the page first: the query is put into a builder that is there
  private openFilled(tab: QueryTab, fill: (injector: EnvironmentInjector) => void): void {
    tab.page.changeDetectorRef.detectChanges();
    fill(tab.injector);
  }

  private claim(sessionId: string): void {
    this.authProvider.claimSession(sessionId)
      .catch(error => console.error('Could not claim the session:', error?.message));
  }

  private tab(id: string): QueryTab | undefined {
    return this.tabs.list.tabs.find(tab => tab.id === id);
  }

  private keyActions(): TabActions {
    const show = (index: number) => {
      const tab = this.tabs.list.tabs.at(index);
      if (tab) {
        this.tabs.show(tab);
      }
    };
    return {
      newTab: () => this.openNew(),
      canClose: () => {
        const { tabs, shown } = this.tabs.list;
        return tabs.length > 1 || !!shown?.injector.get(TabScreen).builderShown;
      },
      closeActive: () => this.close(this.tabs.list.shown!.id),
      canReopen: () => this.canReopen,
      reopen: () => void this.reopen('page'),
      step: by => {
        const { tabs, shown } = this.tabs.list;
        show((tabs.indexOf(shown!) + by) % tabs.length);
      },
      activate: place => show(place === 'last' ? -1 : place - 1),
      openConnected: (sessionId, connection, fill) =>
        this.openFilled(this.tabs.open(sessionId, [], 'builder', { connection }), fill),
      openUnconnected: fill => {
        const sessionId = crypto.randomUUID();
        this.claim(sessionId);
        this.openFilled(this.tabs.open(sessionId, [], 'builder'), fill);
      },
      changeEnvironment: () => this.changeEnvironment(),
      currentQuery: () => this.tabs.list.shown!.injector.get(TabMemory).currentQuery()
    };
  }

  private view({ tabs, shown }: TabList, states: TabState[]) {
    const list = states.map((state, index) => ({
      ...state,
      id: tabs[index].id,
      isNew: state.screen === 'start' && !state.environment && !state.account
    }));
    const labels = this.labels.of(list);
    return {
      activeId: shown!.id,
      tabs: list.map((tab, index) => ({
        ...tab,
        ...labels.get(tab.id)!,
        // The only tab, still empty, has nothing to close
        canClose: list.length > 1 || tabs[index].injector.get(TabScreen).builderShown
      }))
    };
  }

  /** A screen reader hears a new dot; nothing takes the focus */
  private announceMarks(tabs: (StripTab & { signInNeeded: boolean })[]): void {
    for (const tab of tabs) {
      const { id, mark, signInNeeded } = tab;
      if (mark && this.announced.get(id) !== mark.reason) {
        void this.announcer.announce(`${fullLabel(tab)}: ${mark.reason.toLowerCase()}`, 'polite');
      }
      // The dot of a sign-in comes back each time the tab is hidden: it is told once
      if (mark || !signInNeeded) {
        this.announced.set(id, mark?.reason);
      }
    }
  }

  private showTitle({ tabs, activeId }: ReturnType<QueryTabHostComponent['view']>): void {
    this.activeTabId = `tab-${activeId}`;
    const active = tabs.find(tab => tab.id === activeId)!;
    document.title = active.environment ? `${fullLabel(active)} - Power Explorer` : 'Power Explorer';
    this.tabAccounts.list$.next(tabs.map(tab => ({ sessionId: tab.id, accountId: tab.account?.homeAccountId ?? tab.account?.username })));
    this.announceMarks(tabs);
    this.changeDetector.markForCheck();
  }
}

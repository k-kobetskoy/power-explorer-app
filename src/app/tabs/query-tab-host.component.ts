import { LiveAnnouncer } from '@angular/cdk/a11y';
import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, EnvironmentInjector, OnInit, ViewChild, ViewContainerRef,
  inject
} from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { Observable, combineLatest, debounceTime, filter, map, merge, of, shareReplay, switchMap, tap } from 'rxjs';
import { FIRST_SESSION_ID } from '../../../shared/sessions';
import { ShortcutKeysService } from '../components/query-builder/services/shortcuts/shortcut-keys.service';
import { isMacPlatform, keysLabel } from '../components/query-builder/services/shortcuts/shortcut-table';
import { ConnectionsDesktopComponent } from '../components/toolbar/connections/connections-desktop/connections-desktop.component';
import { AuthProvider } from '../platform/auth-provider';
import { CacheStorageService } from '../services/data-sorage/cache-storage.service';
import { SessionStore } from '../services/session-store';
import { SessionService } from '../services/session.service';
import { QueryTab, QueryTabs, TabList } from './query-tabs';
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

/** The route of the query builder: the tab strip and the page of the tab on screen */
@Component({
  selector: 'app-query-tab-host',
  imports: [AsyncPipe, TabStripComponent],
  template: `
    @if (view$ | async; as view) {
      <app-tab-strip [tabs]="view.tabs" [activeId]="view.activeId" [newTabKeys]="(newTabKeys$ | async) ?? ''" (activate)="activate($event)" (closeTab)="close($event)"
        (newTab)="openNew()" (changeEnvironment)="changeEnvironment()" (reloadMetadata)="reloadMetadata()" (signOut)="signOut()" />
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
  private readonly labels = new TabLabels();
  private readonly announced = new Map<string, string | undefined>();
  private tabs: QueryTabs;

  view$: Observable<StripView>;
  activeTabId: string | null = null;
  readonly newTabKeys$ = inject(ShortcutKeysService).keys$('new-tab').pipe(
    map(keys => keys[0] ? `(${keysLabel(keys[0], isMacPlatform())})` : ''));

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

    let destroyed = false;
    this.destroyRef.onDestroy(() => {
      destroyed = true;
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
    if (!destroyed) {
      this.restore(sessionIds, saved);
    }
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
    if (tab === shown) {
      const neighbor = tabs[tabs.indexOf(tab) + 1] ?? tabs[tabs.indexOf(tab) - 1];
      if (neighbor) {
        this.tabs.show(neighbor);
      } else {
        this.openNew();
      }
    }
    // The call goes out before the tab and its services are destroyed
    tab.injector.get(SessionService).closeSession().subscribe({
      error: error => console.error('Could not close the session:', error?.message)
    });
    this.tabs.close(tab);
    // After the tab left the list: nothing writes its entry any more
    this.storage.remove(id);

    if (focusInStrip) {
      this.changeDetector.detectChanges();
      this.strip!.focusTab(this.tabs.list.shown!.id);
    }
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
      step: by => {
        const { tabs, shown } = this.tabs.list;
        show((tabs.indexOf(shown!) + by) % tabs.length);
      },
      activate: place => show(place === 'last' ? -1 : place - 1)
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

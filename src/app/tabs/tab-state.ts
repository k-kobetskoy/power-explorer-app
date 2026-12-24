import { Observable, combineLatest, distinctUntilChanged, map } from 'rxjs';
import { XmlExecutorService } from '../components/query-builder/services/xml-executor.service';
import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';
import { CacheStorageService } from '../services/data-sorage/cache-storage.service';
import { SessionStore } from '../services/session-store';
import { SessionService } from '../services/session.service';
import { QueryTab } from './query-tabs';
import { TabActivity } from './tab-activity';
import { TabAttention, TabMark } from './tab-attention';
import { ScreenName, TabScreen } from './tab-screen';

/** What the strip shows of one tab */
export interface TabState {
  screen: ScreenName;
  environment: EnvironmentModel | null;
  account: AccountInfo | null;
  busy: boolean;
  reloading: boolean;
  mark: TabMark | null;
}

export function tabState$(tab: QueryTab): Observable<TabState> {
  const store = tab.injector.get(SessionStore);
  const running$ = tab.injector.get(XmlExecutorService).state$.pipe(
    map(state => state.status === 'loading' || (state.status === 'rows' && !!state.isLoadingMore)),
    distinctUntilChanged());

  return combineLatest({
    screen: tab.injector.get(TabScreen).name$,
    environment: store.environment$,
    account: store.account$,
    connecting: tab.injector.get(SessionService).connecting$,
    running: running$,
    active: tab.injector.get(TabActivity).active$,
    pending: tab.injector.get(CacheStorageService).pending$,
    mark: tab.injector.get(TabAttention).mark$
  }).pipe(map(({ screen, environment, account, connecting, running, active, pending, mark }) => ({
    screen,
    environment,
    account,
    // The tab on screen shows its query on the page
    busy: connecting || (running && !active),
    reloading: pending > 0,
    mark
  })));
}

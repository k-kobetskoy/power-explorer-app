import { Observable, combineLatest, distinctUntilChanged, map } from 'rxjs';
import { ListFilterService } from '../components/query-builder/services/list-filter.service';
import { XmlExecutorService, isRunning } from '../components/query-builder/services/xml-executor.service';
import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';
import { CacheStorageService } from '../services/data-sorage/cache-storage.service';
import { SessionStore } from '../services/session-store';
import { SessionService } from '../services/session.service';
import { QueryTab } from './query-tabs';
import { SignInState } from './sign-in-state';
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
  signInNeeded: boolean;
  /** The list filter that is turned on, empty when none is */
  filterName: string;
}

const SIGN_IN_REQUIRED: TabMark = { kind: 'waits', reason: 'Sign in required' };

export function tabState$(tab: QueryTab): Observable<TabState> {
  const store = tab.injector.get(SessionStore);
  const running$ = tab.injector.get(XmlExecutorService).state$.pipe(map(isRunning), distinctUntilChanged());

  return combineLatest({
    screen: tab.injector.get(TabScreen).name$,
    environment: store.environment$,
    account: store.account$,
    connecting: tab.injector.get(SessionService).connecting$,
    running: running$,
    active: tab.injector.get(TabActivity).active$,
    pending: tab.injector.get(CacheStorageService).pending$,
    mark: tab.injector.get(TabAttention).mark$,
    signInNeeded: tab.injector.get(SignInState).needed$,
    filterName: tab.injector.get(ListFilterService).activeName$
  }).pipe(map(({ screen, environment, account, connecting, running, active, pending, mark, signInNeeded, filterName }) => ({
    screen,
    environment,
    account,
    // The tab on screen shows its query on the page
    busy: connecting || (running && !active),
    reloading: pending > 0,
    // The tab on screen says it in its bar; a failure wins
    mark: mark ?? (signInNeeded && !active ? SIGN_IN_REQUIRED : null),
    signInNeeded,
    filterName
  })));
}

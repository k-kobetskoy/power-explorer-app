import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';
import { SessionStore } from './session-store';

/** A session store for a unit test, holding the given environment and account. */
export function sessionOf(environment: EnvironmentModel | null = null, account: AccountInfo | null = null): SessionStore {
  const store = new SessionStore();
  store.setEnvironment(environment);
  store.setAccount(account);
  return store;
}

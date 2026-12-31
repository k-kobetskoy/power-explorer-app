import { Observable } from 'rxjs';
import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';

export interface TokenResult {
  success: boolean;
  accessToken?: string;
  /** No token until the user signs in again */
  loginRequired?: boolean;
  /** The identity provider declined this account; signing in with another may help */
  refused?: boolean;
  error?: string;
}

export interface LoginResult {
  success: boolean;
  account?: AccountInfo;
  error?: string;
}

/** The account of a session, null after its logout */
export interface SessionAccount {
  sessionId: string;
  account: AccountInfo | null;
}

/**
 * Where access tokens and the signed-in accounts come from. One provider serves every session: the calls name
 * theirs. Tokens are Bearer tokens that the HTTP interceptor puts into the Authorization header.
 */
export abstract class AuthProvider {
  /** Token for requests to the environment of the session */
  abstract getToken(sessionId: string, environment: EnvironmentModel): Promise<TokenResult>;
  /** Signs in again for an environment. A session that has an account expects that one */
  abstract login(sessionId: string, environment: EnvironmentModel): Promise<LoginResult>;
  /** As `login`, without an environment: enough to discover the environments the account can open */
  abstract signIn(sessionId: string): Promise<LoginResult>;
  /** Signs in the account the user picks and gives it to the session */
  abstract signInWithAnotherAccount(sessionId: string): Promise<LoginResult>;
  /** The signed-in accounts, those no session uses included */
  abstract getAccounts(): Promise<AccountInfo[]>;
  /** Gives the session one of the signed-in accounts */
  abstract useAccount(sessionId: string, accountId: string): Promise<LoginResult>;
  /** Ends this session only. The account is forgotten when no other session uses it */
  abstract logout(sessionId: string): Promise<void>;
  /** Gives a new session the account and the environment of another one. Starts no sign-in */
  abstract copySession(sessionId: string, newSessionId: string): Promise<void>;
  /** Drops the session of a closed tab. Its account stays signed in */
  abstract closeSession(sessionId: string): Promise<void>;
  /** Puts back a session that `closeSession` dropped, while it is still among the last closed ones */
  abstract reopenSession(sessionId: string): Promise<void>;
  /**
   * The sessions this window can open as tabs, in order: those of the saved tabs, then the stored ones without
   * a saved tab. A new id when there is none.
   */
  abstract startSession(tabIds: string[]): Promise<string[]>;
  /** Marks a session as one of this window, so another window of the app leaves it and its saved tab alone */
  abstract claimSession(sessionId: string): Promise<void>;
  abstract getActiveAccount(sessionId: string): Promise<AccountInfo | null>;
  /** Emits when the host reports that the account of a session changed */
  abstract readonly activeAccountChanged$: Observable<SessionAccount>;
  /** Emits the id of a session whose account another session has just signed in */
  abstract readonly signInCompleted$: Observable<string>;
}

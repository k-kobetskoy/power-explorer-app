import { Inject, Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { dataverseOrigin, toEnvironmentModel } from '../../../../shared/dataverse-hosts';
import { DISCOVERY_ORIGIN } from '../../../../shared/discovery';
import {
  SessionManager, SessionPlatform, SessionRecord, SignInOptions, SignedInAccount, migratedSessions
} from '../../../../shared/sessions';
import { AccountInfo } from '../../models/account-info';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider, LoginResult, SessionAccount, TokenResult } from '../auth-provider';
import { SessionEnvironment } from '../connection-store';
import { CHROME_API, ChromeApi } from './chrome-api';
import { PAGE_LOCKS, PageLocks } from './page-locks';
import { CLIENT_ID, INVALID_ENVIRONMENT_ERROR, REFUSAL_ERROR_CODES } from '../../../../shared/auth-policy';
import { signInThroughWindow } from './sign-in-window';

// The public client of the desktop app (electron/auth-handler.ts), with the same kind of localhost redirect
const AUTHORITY = 'https://login.microsoftonline.com/organizations/oauth2/v2.0';
// Entra ignores the port of a localhost redirect, but the host permission in extension/manifest.json names it
const REDIRECT_URI = 'http://localhost:47615/';
// One key each: a shared map would lose an update when two are written at the same time
const ACCOUNT_PREFIX = 'account:';
const SESSION_PREFIX = 'session:';
const ENVIRONMENT_PREFIX = 'environment:';
const ENVIRONMENTS_KEY = 'environments';
// The one active environment of earlier versions
const LEGACY_ENVIRONMENT_KEY = 'activeEnvironment';
// A page holds one lock per session it uses, so another page leaves that session alone
const SESSION_LOCK_PREFIX = 'pe-session:';
const START_LOCK = 'pe-session-start';
// A token this close to its end is not handed out
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;
// The same split as the desktop app makes (electron/auth-handler.ts)
const LOGIN_REQUIRED_ERROR_CODES = ['invalid_grant', 'interaction_required', 'consent_required', 'login_required'];

/** The account of a session, in `chrome.storage.local`: it names the account after the browser was closed */
type SessionAccountEntry = Required<Pick<SessionRecord, 'accountId'>> & Pick<SessionRecord, 'accountName' | 'username'>;

/** A signed-in account. `chrome.storage.session` never reaches the disk */
interface AccountEntry {
  refreshToken: string;
  account: SignedInAccount;
}

interface TokenResponseBody {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

/**
 * Sign-in with authorization code + PKCE in a browser window, tokens straight from the token endpoint.
 * Refresh tokens are in `chrome.storage.session`, one entry per account; what a session is connected to is its
 * account and its environment in `chrome.storage.local`. Access tokens stay in the memory of this page.
 * Tokens are never logged. The session rules are in shared/sessions.ts.
 */
@Injectable()
export class ExtensionAuthProvider extends AuthProvider implements SessionPlatform {
  private readonly accountChanged = new Subject<SessionAccount>();
  readonly activeAccountChanged$: Observable<SessionAccount> = this.accountChanged.asObservable();
  private readonly signInCompleted = new Subject<string>();
  readonly signInCompleted$: Observable<string> = this.signInCompleted.asObservable();
  private readonly environmentChanged = new Subject<SessionEnvironment>();
  readonly environmentChanged$: Observable<SessionEnvironment> = this.environmentChanged.asObservable();
  private readonly signInStarted = new Subject<string>();
  readonly signInStarted$: Observable<string> = this.signInStarted.asObservable();

  readonly sessions = new SessionManager(this);
  readonly fetch = (url: string, init?: RequestInit) => fetch(url, init);

  // Both by account and resource
  private readonly accessTokens = new Map<string, { token: string; expiresAt: number }>();
  private readonly refreshes = new Map<string, Promise<TokenResult>>();
  // Counts sign-ins and removals of an account, so an answer to an earlier request for it is dropped
  private readonly generations = new Map<string, number>();
  private migration: Promise<void> | null = null;
  private readonly lockedSessions = new Set<string>();

  constructor(
    @Inject(CHROME_API) private chrome: ChromeApi,
    @Inject(PAGE_LOCKS) private locks: PageLocks,
    private ngZone: NgZone) {
    super();
  }

  async getToken(sessionId: string, environment: EnvironmentModel): Promise<TokenResult> {
    const origin = dataverseOrigin(environment?.apiUrl);
    if (!origin) {
      return { success: false, error: INVALID_ENVIRONMENT_ERROR };
    }
    return origin === DISCOVERY_ORIGIN
      ? this.sessions.discoveryToken(sessionId)
      : this.sessions.getToken(sessionId, environment);
  }

  login(sessionId: string, environment: EnvironmentModel): Promise<LoginResult> {
    return this.sessions.login(sessionId, environment);
  }

  signIn(sessionId: string): Promise<LoginResult> {
    return this.sessions.signIn(sessionId);
  }

  signInWithAnotherAccount(sessionId: string): Promise<LoginResult> {
    return this.sessions.signInWithAnotherAccount(sessionId);
  }

  getAccounts(): Promise<AccountInfo[]> {
    return this.signedInAccounts();
  }

  useAccount(sessionId: string, accountId: string): Promise<LoginResult> {
    return this.sessions.useAccount(sessionId, accountId);
  }

  /** Forgets the tokens and the account. The Microsoft session of the browser stays as it is */
  logout(sessionId: string): Promise<void> {
    return this.sessions.logout(sessionId);
  }

  copySession(sessionId: string, newSessionId: string): Promise<void> {
    return this.sessions.copy(sessionId, newSessionId);
  }

  closeSession(sessionId: string): Promise<void> {
    return this.sessions.close(sessionId);
  }

  reopenSession(sessionId: string): Promise<void> {
    return this.sessions.reopen(sessionId);
  }

  /** A second page (a duplicated browser tab) must not take the sessions of the first one */
  startSession(tabIds: string[]): Promise<string[]> {
    // Only one page at a time looks for sessions to take
    return this.locks.request(START_LOCK, async () => {
      const { held = [] } = await this.locks.query();
      const inUse = held.map(lock => lock.name!)
        .filter(name => name.startsWith(SESSION_LOCK_PREFIX))
        .map(name => name.slice(SESSION_LOCK_PREFIX.length));
      const sessionIds = await this.sessions.start(tabIds, new Set(inUse));
      await Promise.all(sessionIds.map(sessionId => this.claimSession(sessionId)));
      return sessionIds;
    });
  }

  getActiveAccount(sessionId: string): Promise<AccountInfo | null> {
    return this.sessions.activeAccount(sessionId);
  }

  async signedInAccounts(): Promise<SignedInAccount[]> {
    const stored = await this.chrome.storage.session.get(null);
    return Object.keys(stored)
      .filter(key => key.startsWith(ACCOUNT_PREFIX))
      .map(key => (stored[key] as AccountEntry).account);
  }

  async silentToken(accountId: string, origin: string): Promise<TokenResult> {
    const key = `${accountId} ${origin}`;
    const cached = this.accessTokens.get(key);
    if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
      return { success: true, accessToken: cached.token };
    }

    // Requests that arrive while a refresh is running share it
    let refresh = this.refreshes.get(key);
    if (!refresh) {
      refresh = this.refresh(accountId, origin).finally(() => {
        if (this.refreshes.get(key) === refresh) {
          this.refreshes.delete(key);
        }
      });
      this.refreshes.set(key, refresh);
    }
    return refresh;
  }

  async interactiveSignIn(origin: string, options: SignInOptions, signal: AbortSignal): Promise<SignedInAccount> {
    const verifier = randomString(48);
    const state = randomString(16);
    const scope = `${origin}/user_impersonation offline_access openid profile`;
    // Without a name to fill in, the user picks the account
    const account: Record<string, string> = options.loginHint && !options.selectAccount
      ? { login_hint: options.loginHint }
      : { prompt: 'select_account' };
    const authorizeUrl = `${AUTHORITY}/authorize?` + new URLSearchParams({
      client_id: CLIENT_ID,
      response_type: 'code',
      redirect_uri: REDIRECT_URI,
      response_mode: 'query',
      scope,
      state,
      code_challenge: await codeChallenge(verifier),
      code_challenge_method: 'S256',
      ...account
    });

    const redirect = new URL(await signInThroughWindow(this.chrome, authorizeUrl, REDIRECT_URI, signal)).searchParams;
    if (redirect.get('state') !== state) {
      throw new Error('The sign-in response does not belong to this request');
    }
    const redirectError = redirect.get('error');
    if (redirectError) {
      throw new Error(firstLine(redirect.get('error_description')) || redirectError);
    }
    const code = redirect.get('code');
    if (!code) {
      throw new Error('The sign-in response has no authorization code');
    }

    const body = await this.requestToken({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
      scope
    });
    if (!body.access_token || !body.refresh_token) {
      throw new Error(firstLine(body.error_description) || body.error || 'Microsoft did not return the tokens');
    }
    const signedIn = readAccount(body.id_token);
    // A response that arrives after the cancel must not change the stored state
    if (signal.aborted) {
      throw new Error('Sign-in was cancelled');
    }

    this.dropTokens(signedIn.homeAccountId);
    await this.writeAccount({ refreshToken: body.refresh_token, account: signedIn });
    this.remember(signedIn.homeAccountId, origin, body.access_token, body.expires_in);
    return signedIn;
  }

  async forgetAccount(accountId: string): Promise<void> {
    this.dropTokens(accountId);
    await this.chrome.storage.session.remove(ACCOUNT_PREFIX + accountId);
  }

  async sessionRecords(): Promise<SessionRecord[]> {
    await this.migrate();
    const stored = await this.chrome.storage.local.get(null);
    const records = new Map<string, SessionRecord>();
    const record = (id: string): SessionRecord => records.get(id) ?? records.set(id, { id }).get(id)!;

    for (const key of Object.keys(stored).filter(key => key.startsWith(SESSION_PREFIX))) {
      Object.assign(record(key.slice(SESSION_PREFIX.length)), stored[key] as SessionAccountEntry);
    }
    for (const key of Object.keys(stored).filter(key => key.startsWith(ENVIRONMENT_PREFIX))) {
      record(key.slice(ENVIRONMENT_PREFIX.length)).environment = stored[key];
    }
    return [...records.values()];
  }

  async saveSession({ id, accountId, accountName, username, environment }: SessionRecord): Promise<void> {
    await this.migrate();
    if (accountId || environment) {
      await this.claimSession(id);
    }
    const account: SessionAccountEntry = { accountId: accountId!, accountName, username };
    await (accountId
      ? this.chrome.storage.local.set({ [SESSION_PREFIX + id]: account })
      : this.chrome.storage.local.remove(SESSION_PREFIX + id));
    await (environment
      ? this.chrome.storage.local.set({ [ENVIRONMENT_PREFIX + id]: environment })
      : this.chrome.storage.local.remove(ENVIRONMENT_PREFIX + id));
  }

  async removeSession(sessionId: string): Promise<void> {
    await this.saveSession({ id: sessionId });
  }

  async recentEnvironments(): Promise<EnvironmentModel[]> {
    const stored = (await this.chrome.storage.local.get(ENVIRONMENTS_KEY))[ENVIRONMENTS_KEY] ?? [];
    return stored.map(toEnvironmentModel).filter(Boolean);
  }

  async saveRecentEnvironments(environments: EnvironmentModel[]): Promise<void> {
    await this.chrome.storage.local.set({ [ENVIRONMENTS_KEY]: environments });
  }

  onAccountChanged(sessionId: string, account: SignedInAccount | null): void {
    this.ngZone.run(() => this.accountChanged.next({ sessionId, account }));
  }

  onEnvironmentChanged(sessionId: string, environment: EnvironmentModel | null): void {
    this.ngZone.run(() => this.environmentChanged.next({ sessionId, environment }));
  }

  onSignInStarted(sessionId: string): void {
    this.ngZone.run(() => this.signInStarted.next(sessionId));
  }

  onSignInCompleted(sessionId: string): void {
    this.ngZone.run(() => this.signInCompleted.next(sessionId));
  }

  /** Resolves once the lock is held. It stays held until the page is closed */
  claimSession(sessionId: string): Promise<void> {
    if (this.lockedSessions.has(sessionId)) {
      return Promise.resolve();
    }
    this.lockedSessions.add(sessionId);
    return new Promise(granted => {
      this.locks.request(SESSION_LOCK_PREFIX + sessionId, { mode: 'shared' }, () => {
        granted();
        return new Promise<never>(() => {});
      });
    });
  }

  // An update of the extension empties the session storage, so only the environment is there to move
  private migrate(): Promise<void> {
    this.migration ??= (async () => {
      const legacy = (await this.chrome.storage.local.get(LEGACY_ENVIRONMENT_KEY))[LEGACY_ENVIRONMENT_KEY];
      for (const record of migratedSessions(undefined, legacy)) {
        await this.chrome.storage.local.set({ [ENVIRONMENT_PREFIX + record.id]: record.environment });
      }
      await this.chrome.storage.local.remove(LEGACY_ENVIRONMENT_KEY);
    })();
    return this.migration;
  }

  private async refresh(accountId: string, origin: string): Promise<TokenResult> {
    const entry = await this.readAccount(accountId);
    if (!entry) {
      return { success: false, loginRequired: true };
    }

    const generation = this.generations.get(accountId);
    let body: TokenResponseBody;
    try {
      body = await this.requestToken({
        grant_type: 'refresh_token',
        refresh_token: entry.refreshToken,
        scope: `${origin}/user_impersonation offline_access`
      });
    } catch {
      return { success: false, error: 'Could not get an access token. Check your network connection.' };
    }
    if (generation !== this.generations.get(accountId)) {
      return { success: false, error: 'The signed-in account changed' };
    }

    if (!body.access_token) {
      const errorCode = body.error ?? '';
      if (LOGIN_REQUIRED_ERROR_CODES.includes(errorCode)) {
        return { success: false, loginRequired: true };
      }
      if (REFUSAL_ERROR_CODES.includes(errorCode)) {
        return { success: false, refused: true, error: `Microsoft refused to issue a token for this environment (${body.error}).` };
      }
      return { success: false, error: `Could not get an access token (${body.error || 'unknown error'}).` };
    }

    this.remember(accountId, origin, body.access_token, body.expires_in);
    // Entra rotates refresh tokens: the new one replaces the one just used.
    // Another page of the extension may have removed the account meanwhile
    if (body.refresh_token && await this.readAccount(accountId)) {
      await this.writeAccount({ refreshToken: body.refresh_token, account: entry.account });
    }
    return { success: true, accessToken: body.access_token };
  }

  /** Resolves with the answer, errors of the identity provider included; rejects when there is none */
  private async requestToken(params: Record<string, string>): Promise<TokenResponseBody> {
    const response = await fetch(`${AUTHORITY}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLIENT_ID, ...params })
    });
    // An outage may answer with a page instead of JSON
    return (await response.json().catch(() => null)) ?? {};
  }

  private remember(accountId: string, origin: string, accessToken: string, expiresIn: number | undefined): void {
    this.accessTokens.set(`${accountId} ${origin}`, { token: accessToken, expiresAt: Date.now() + (expiresIn ?? 0) * 1000 });
  }

  private dropTokens(accountId: string): void {
    this.generations.set(accountId, (this.generations.get(accountId) ?? 0) + 1);
    for (const map of [this.accessTokens, this.refreshes]) {
      [...map.keys()].filter(key => key.startsWith(`${accountId} `)).forEach(key => map.delete(key));
    }
  }

  private async readAccount(accountId: string): Promise<AccountEntry | null> {
    const key = ACCOUNT_PREFIX + accountId;
    return (await this.chrome.storage.session.get(key))[key] ?? null;
  }

  private writeAccount(entry: AccountEntry): Promise<void> {
    return this.chrome.storage.session.set({ [ACCOUNT_PREFIX + entry.account.homeAccountId]: entry });
  }
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(byteCount: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteCount)));
}

async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/**
 * The account from the ID token claims. For identification only, so the signature is not checked:
 * the token came straight from the token endpoint. `homeAccountId` has the MSAL form (`oid.tid`),
 * as in the desktop app; without `oid` there is nothing to keep the account by.
 */
function readAccount(idToken: string | undefined): SignedInAccount {
  let claims: { name?: string; preferred_username?: string; oid?: string; tid?: string } = {};
  try {
    const payload = idToken!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(payload), char => char.charCodeAt(0));
    claims = JSON.parse(new TextDecoder().decode(bytes)) ?? {};
  } catch {
    // an unreadable token has no claims
  }
  if (!claims.oid) {
    throw new Error('Microsoft did not say which account signed in. Sign in with a work or school account.');
  }
  return {
    name: claims.name,
    username: claims.preferred_username,
    homeAccountId: claims.tid ? `${claims.oid}.${claims.tid}` : claims.oid
  };
}

// Entra appends trace and correlation ids on further lines
function firstLine(text: string | null | undefined): string {
  return (text ?? '').split(/\r?\n/)[0];
}

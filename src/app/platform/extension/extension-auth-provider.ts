import { Inject, Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { dataverseOrigin } from '../../../../electron/dataverse-hosts';
import { DISCOVERY_ORIGIN } from '../../../../electron/discovery';
import { AccountInfo } from '../../models/account-info';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider, LoginResult, TokenResult } from '../auth-provider';
import { CHROME_API, ChromeApi } from './chrome-api';
import { signInThroughWindow } from './sign-in-window';

// The public client of the desktop app (electron/auth-handler.ts), with the same kind of localhost redirect
const CLIENT_ID = '51f81489-12ee-4a9e-aaae-a2591f45987d';
const AUTHORITY = 'https://login.microsoftonline.com/organizations/oauth2/v2.0';
// Entra ignores the port of a localhost redirect
const REDIRECT_URI = 'http://localhost:47615/';
const SESSION_KEY = 'auth';
// A token this close to its end is not handed out
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;
const INVALID_ENVIRONMENT_ERROR = 'This is not a supported Dataverse environment address';
// The same split as the desktop app makes (electron/auth-handler.ts)
const LOGIN_REQUIRED_ERROR_CODES = ['invalid_grant', 'interaction_required', 'consent_required', 'login_required'];
const REFUSAL_ERROR_CODES = ['invalid_resource', 'invalid_client', 'unauthorized_client', 'invalid_scope', 'invalid_request', 'access_denied'];

/** What survives a reload of the page. `chrome.storage.session` never reaches the disk */
interface Session {
  refreshToken: string;
  account: AccountInfo;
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
 * Access tokens stay in the memory of this page. Tokens are never logged.
 */
@Injectable()
export class ExtensionAuthProvider extends AuthProvider {
  private readonly accountChanged = new Subject<AccountInfo | null>();
  readonly activeAccountChanged$: Observable<AccountInfo | null> = this.accountChanged.asObservable();

  private readonly accessTokens = new Map<string, { token: string; expiresAt: number }>();
  private readonly refreshes = new Map<string, Promise<TokenResult>>();
  // Counts sign-ins and logouts, so an answer to an earlier session's request is dropped
  private sessionNumber = 0;
  // The only interactive sign-in that may be running at a time
  private activeLogin: { origin: string; abort: AbortController; result: Promise<LoginResult> } | null = null;

  constructor(@Inject(CHROME_API) private chrome: ChromeApi, private ngZone: NgZone) {
    super();
  }

  async getToken(environment: EnvironmentModel): Promise<TokenResult> {
    const origin = dataverseOrigin(environment?.apiUrl);
    if (!origin) {
      return { success: false, error: INVALID_ENVIRONMENT_ERROR };
    }

    const session = await this.readSession();
    if (!session) {
      this.accessTokens.clear();
      return { success: false, loginRequired: true };
    }

    const cached = this.accessTokens.get(origin);
    if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
      return { success: true, accessToken: cached.token };
    }

    // Requests that arrive while a refresh is running share it
    let refresh = this.refreshes.get(origin);
    if (!refresh) {
      refresh = this.refresh(origin, session).finally(() => {
        if (this.refreshes.get(origin) === refresh) {
          this.refreshes.delete(origin);
        }
      });
      this.refreshes.set(origin, refresh);
    }
    return refresh;
  }

  // A repeated request for the same environment joins the running sign-in;
  // a request for another environment cancels it first
  login(environment: EnvironmentModel): Promise<LoginResult> {
    const origin = dataverseOrigin(environment?.apiUrl);
    if (!origin) {
      return Promise.resolve({ success: false, error: INVALID_ENVIRONMENT_ERROR });
    }
    if (this.activeLogin) {
      if (this.activeLogin.origin === origin) {
        return this.activeLogin.result;
      }
      this.activeLogin.abort.abort();
    }

    const attempt = { origin, abort: new AbortController(), result: null as Promise<LoginResult> };
    this.activeLogin = attempt;
    attempt.result = this.signInTo(origin, attempt.abort.signal)
      .catch((error): LoginResult => ({ success: false, error: error?.message || 'Unknown error during login' }))
      .finally(() => {
        if (this.activeLogin === attempt) {
          this.activeLogin = null;
        }
      });
    return attempt.result;
  }

  signIn(): Promise<LoginResult> {
    return this.login({ apiUrl: DISCOVERY_ORIGIN } as EnvironmentModel);
  }

  /**
   * Returns a way back to the account that is signed in now, for when a sign-in made on the way
   * to an environment turns out not to give access to it
   */
  async rememberSession(): Promise<() => Promise<void>> {
    const previous = await this.readSession();
    const sessionNumber = this.sessionNumber;
    return async () => {
      // Nothing to do without a new sign-in; after a logout there is nothing to bring back
      if (!previous || sessionNumber === this.sessionNumber || !(await this.readSession())) {
        return;
      }
      this.startNewSession();
      await this.writeSession(previous);
      this.ngZone.run(() => this.accountChanged.next(previous.account));
    };
  }

  /** Forgets the tokens and the account. The Microsoft session of the browser stays as it is */
  async logout(): Promise<void> {
    this.activeLogin?.abort.abort();
    this.startNewSession();
    await this.chrome.storage.session.remove(SESSION_KEY);
    this.ngZone.run(() => this.accountChanged.next(null));
  }

  async getActiveAccount(): Promise<AccountInfo | null> {
    return (await this.readSession())?.account ?? null;
  }

  /** The redirect is read inside `login`, no page of the app ever receives it */
  async handleRedirect(): Promise<boolean> {
    return false;
  }

  private async signInTo(origin: string, signal: AbortSignal): Promise<LoginResult> {
    const verifier = randomString(48);
    const state = randomString(16);
    const scope = `${origin}/user_impersonation offline_access openid profile`;
    const authorizeUrl = `${AUTHORITY}/authorize?` + new URLSearchParams({
      client_id: CLIENT_ID,
      response_type: 'code',
      redirect_uri: REDIRECT_URI,
      response_mode: 'query',
      scope,
      state,
      code_challenge: await codeChallenge(verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account'
    });

    const redirect = new URL(await signInThroughWindow(this.chrome, authorizeUrl, REDIRECT_URI, signal)).searchParams;
    if (redirect.get('state') !== state) {
      throw new Error('The sign-in response does not belong to this request');
    }
    if (redirect.get('error')) {
      throw new Error(firstLine(redirect.get('error_description')) || redirect.get('error'));
    }
    if (!redirect.get('code')) {
      throw new Error('The sign-in response has no authorization code');
    }

    const body = await this.requestToken({
      grant_type: 'authorization_code',
      code: redirect.get('code'),
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
      scope
    });
    if (!body.access_token || !body.refresh_token) {
      throw new Error(firstLine(body.error_description) || body.error || 'Microsoft did not return the tokens');
    }
    // A response that arrives after the cancel must not change the stored state
    if (signal.aborted) {
      throw new Error('Sign-in was cancelled');
    }

    const account = readAccount(body.id_token);
    this.startNewSession();
    await this.writeSession({ refreshToken: body.refresh_token, account });
    this.remember(origin, body);
    this.ngZone.run(() => this.accountChanged.next(account));
    return { success: true, account };
  }

  private async refresh(origin: string, session: Session): Promise<TokenResult> {
    const sessionNumber = this.sessionNumber;
    let body: TokenResponseBody;
    try {
      body = await this.requestToken({
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
        scope: `${origin}/user_impersonation offline_access`
      });
    } catch {
      return { success: false, error: 'Could not get an access token. Check your network connection.' };
    }
    if (sessionNumber !== this.sessionNumber) {
      return { success: false, error: 'The signed-in account changed' };
    }

    if (!body.access_token) {
      if (LOGIN_REQUIRED_ERROR_CODES.includes(body.error)) {
        return { success: false, loginRequired: true };
      }
      if (REFUSAL_ERROR_CODES.includes(body.error)) {
        return { success: false, refused: true, error: `Microsoft refused to issue a token for this environment (${body.error}).` };
      }
      return { success: false, error: `Could not get an access token (${body.error || 'unknown error'}).` };
    }

    this.remember(origin, body);
    // Entra rotates refresh tokens: the new one replaces the one just used
    if (body.refresh_token) {
      await this.writeSession({ refreshToken: body.refresh_token, account: session.account });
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

  private remember(origin: string, body: TokenResponseBody): void {
    this.accessTokens.set(origin, { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 0) * 1000 });
  }

  private startNewSession(): void {
    this.sessionNumber++;
    this.accessTokens.clear();
    this.refreshes.clear();
  }

  private async readSession(): Promise<Session | null> {
    return (await this.chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] ?? null;
  }

  private writeSession(session: Session): Promise<void> {
    return this.chrome.storage.session.set({ [SESSION_KEY]: session });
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
 * as in the desktop app; without `oid` it is left out and the display name identifies the account.
 */
function readAccount(idToken: string | undefined): AccountInfo {
  let claims: { name?: string; oid?: string; tid?: string } = {};
  try {
    const payload = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(payload), char => char.charCodeAt(0));
    claims = JSON.parse(new TextDecoder().decode(bytes)) ?? {};
  } catch {
    // an unreadable token leaves the account without a name
  }
  const account: AccountInfo = { name: claims.name };
  if (claims.oid) {
    account.homeAccountId = claims.tid ? `${claims.oid}.${claims.tid}` : claims.oid;
  }
  return account;
}

// Entra appends trace and correlation ids on further lines
function firstLine(text: string | null | undefined): string {
  return (text ?? '').split(/\r?\n/)[0];
}

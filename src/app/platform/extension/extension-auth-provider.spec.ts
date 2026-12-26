import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import manifest from '../../../../extension/manifest.json';
import { DISCOVERY_ORIGIN } from '../../../../shared/discovery';
import { EnvironmentModel } from '../../models/environment-model';
import { SessionAccount } from '../auth-provider';
import { CHROME_API } from './chrome-api';
import { ExtensionAuthProvider } from './extension-auth-provider';
import { FakeChrome, fakeLocks } from './fake-chrome';
import { PAGE_LOCKS } from './page-locks';

describe('ExtensionAuthProvider', () => {
  const environment: EnvironmentModel = {
    url: 'https://org.crm.dynamics.com',
    apiUrl: 'https://org.crm.dynamics.com',
    friendlyName: 'Test',
    urlName: 'org'
  };
  const otherEnvironment: EnvironmentModel = {
    url: 'https://other.crm.dynamics.com',
    apiUrl: 'https://other.crm.dynamics.com',
    friendlyName: 'Other',
    urlName: 'other'
  };
  const discovery: EnvironmentModel = { ...environment, url: DISCOVERY_ORIGIN, apiUrl: DISCOVERY_ORIGIN };
  const ACCOUNT = { name: 'Zoë Tester', username: 'zoe@example.com', homeAccountId: 'oid-1.tid' };

  let chrome: FakeChrome;
  let heldLocks: Set<string>;
  let provider: ExtensionAuthProvider;
  let fetchSpy: Mock;
  let tokenRequests: URLSearchParams[];
  let tokenAnswers: object[];

  beforeEach(() => {
    chrome = new FakeChrome();
    heldLocks = new Set();
    tokenRequests = [];
    tokenAnswers = [];
    fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(async (_url, init) => {
      tokenRequests.push(init!.body as URLSearchParams);
      return new Response(JSON.stringify(tokenAnswers.shift() ?? {}));
    });
    TestBed.configureTestingModule({
      providers: [
        ExtensionAuthProvider,
        { provide: CHROME_API, useValue: chrome },
        { provide: PAGE_LOCKS, useValue: fakeLocks(heldLocks) }
      ]
    });
    provider = TestBed.inject(ExtensionAuthProvider);
  });

  function base64Url(text: string): string {
    const bytes = new TextEncoder().encode(text);
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  const idToken = (claims: object) => `header.${base64Url(JSON.stringify(claims))}.signature`;

  const tokens = (suffix: string, expiresIn = 3600, oid = 'oid-1', username = 'zoe@example.com') => ({
    access_token: `access-${suffix}`,
    refresh_token: `refresh-${suffix}`,
    expires_in: expiresIn,
    id_token: idToken({ name: 'Zoë Tester', preferred_username: username, oid, tid: 'tid' })
  });

  const accountOf = (oid: string) => ({ name: oid, username: `${oid}@example.com`, homeAccountId: `${oid}.tid` });

  function signedIn(sessionId = 'first', oid = 'oid-0', connected = environment): void {
    const account = accountOf(oid);
    chrome.sessionData[`account:${account.homeAccountId}`] = { refreshToken: `refresh-${oid}`, account };
    chrome.localData[`session:${sessionId}`] = sessionAccount(oid);
    chrome.localData[`environment:${sessionId}`] = connected;
  }

  /** What a session keeps of its account */
  const sessionAccount = (oid: string) => ({ accountId: `${oid}.tid`, accountName: oid, username: `${oid}@example.com` });
  const accountIdOf = (sessionId: string) => chrome.localData[`session:${sessionId}`]?.accountId;

  function redirectWith(params: (authorize: URLSearchParams) => Record<string, string | null>): void {
    chrome.onWindowOpened = (url, tabId) => chrome.navigate(tabId,
      'http://localhost:47615/?' + new URLSearchParams(
        Object.entries(params(new URL(url).searchParams)).map(([key, value]) => [key, String(value)])));
  }

  const approveSignIn = () => redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));

  const windowParams = (index = 0) => new URL(chrome.createdWindows[index]).searchParams;

  function accountChanges(): SessionAccount[] {
    const changes: SessionAccount[] = [];
    provider.activeAccountChanged$.subscribe(change => changes.push(change));
    return changes;
  }

  describe('sign-in without an environment', () => {
    it('signs in for the discovery service and lets the user pick the account', async () => {
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      expect((await provider.signIn('first')).success).toBe(true);

      expect(windowParams().get('scope')).toBe(`${DISCOVERY_ORIGIN}/user_impersonation offline_access openid profile`);
      expect(windowParams().get('prompt')).toBe('select_account');
      expect(windowParams().get('login_hint')).toBeNull();
    });

    it('gives the discovery token of the account of the session', async () => {
      signedIn();
      tokenAnswers.push(tokens('1'));

      expect(await provider.getToken('first', discovery)).toEqual({ success: true, accessToken: 'access-1' });
      expect(tokenRequests[0].get('refresh_token')).toBe('refresh-oid-0');
      expect(await provider.getToken('second', discovery)).toEqual({ success: false, loginRequired: true });
    });
  });

  describe('login', () => {
    it('asks for a code with PKCE and redeems it with the matching verifier', async () => {
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      const result = await provider.login('first', environment);

      expect(result).toEqual({ success: true, account: ACCOUNT });
      const authorizeUrl = new URL(chrome.createdWindows[0]);
      const authorize = authorizeUrl.searchParams;
      expect(authorizeUrl.origin + authorizeUrl.pathname)
        .toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize');
      expect(authorize.get('client_id')).toBe('51f81489-12ee-4a9e-aaae-a2591f45987d');
      expect(authorize.get('response_type')).toBe('code');
      expect(authorize.get('redirect_uri')).toBe('http://localhost:47615/');
      expect(authorize.get('scope')).toBe(`${environment.apiUrl}/user_impersonation offline_access openid profile`);
      expect(authorize.get('code_challenge_method')).toBe('S256');
      expect(authorize.get('state')!.length).toBeGreaterThanOrEqual(20);

      const request = tokenRequests[0];
      expect(request.get('grant_type')).toBe('authorization_code');
      expect(request.get('code')).toBe('the-code');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request.get('code_verifier')!));
      expect(authorize.get('code_challenge'))
        .toBe(btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    });

    it('redirects to an address the manifest gives access to', async () => {
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      await provider.login('first', environment);

      expect(manifest.host_permissions).toContain(`${windowParams().get('redirect_uri')}*`);
    });

    it('uses the oid alone when the ID token has no tid', async () => {
      approveSignIn();
      tokenAnswers.push({ ...tokens('1'), id_token: idToken({ name: 'Tester', oid: 'object-1' }) });

      const result = await provider.login('first', environment);

      expect(result.account!.homeAccountId).toBe('object-1');
    });

    it('fails with a message and keeps nothing when the ID token has no oid', async () => {
      approveSignIn();
      tokenAnswers.push({ ...tokens('1'), id_token: idToken({ name: 'Tester' }) });

      const result = await provider.login('first', environment);

      expect(result).toEqual({
        success: false, error: 'Microsoft did not say which account signed in. Sign in with a work or school account.'
      });
      expect(chrome.sessionData).toEqual({});
    });

    it('keeps the refresh token under the account in session storage, the access token in memory only', async () => {
      chrome.localData['environment:first'] = environment;
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      await provider.login('first', environment);

      expect(chrome.sessionData).toEqual({ 'account:oid-1.tid': { refreshToken: 'refresh-1', account: ACCOUNT } });
      // What outlives the browser names the account and holds no token
      expect(chrome.localData).toEqual({
        'session:first': { accountId: 'oid-1.tid', accountName: ACCOUNT.name, username: ACCOUNT.username },
        'environment:first': environment, environments: [environment]
      });
      expect(await provider.getToken('first', environment)).toEqual({ success: true, accessToken: 'access-1' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(chrome.removedTabs).toEqual([FakeChrome.SIGN_IN_TAB]);
      expect(chrome.listenerCount).toBe(0);
    });

    it('announces the account of the session', async () => {
      approveSignIn();
      tokenAnswers.push(tokens('1'));
      const changes = accountChanges();

      await provider.login('first', environment);

      expect(changes).toEqual([{ sessionId: 'first', account: ACCOUNT }]);
    });

    it('rejects a redirect with a foreign state without redeeming the code', async () => {
      redirectWith(() => ({ code: 'the-code', state: 'someone-else' }));

      const result = await provider.login('first', environment);

      expect(result.success).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(chrome.sessionData).toEqual({});
    });

    it('reports the error of the redirect without its trace lines', async () => {
      redirectWith(authorize => ({
        error: 'access_denied', error_description: 'AADSTS65004: declined\r\nTrace ID: 123', state: authorize.get('state')
      }));

      expect(await provider.login('first', environment)).toEqual({ success: false, error: 'AADSTS65004: declined' });
    });

    it('ignores other tabs, including other localhost pages', async () => {
      chrome.onWindowOpened = (url, tabId) => {
        const state = new URL(url).searchParams.get('state');
        chrome.navigate(99, `http://localhost:47615/?code=foreign&state=${state}`);
        chrome.navigate(tabId, 'http://localhost:476150/?code=other-port');
        chrome.navigate(tabId, `http://localhost:47615/?code=own&state=${state}`);
      };
      tokenAnswers.push(tokens('1'));

      await provider.login('first', environment);

      expect(tokenRequests[0].get('code')).toBe('own');
    });

    it('fails when the user closes the sign-in window', async () => {
      chrome.onWindowOpened = (_url, tabId) => chrome.closeTab(tabId);

      const result = await provider.login('first', environment);

      expect(result).toEqual({ success: false, error: 'The sign-in window was closed' });
      expect(chrome.listenerCount).toBe(0);
    });

    it('opens one window for repeated requests of a session', async () => {
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      const results = await Promise.all(
        [provider.login('first', environment), provider.login('first', environment)]);

      expect(results.map(result => result.success)).toEqual([true, true]);
      expect(chrome.createdWindows.length).toBe(1);
    });

    it('cancels the sign-in of the session when it asks for another environment', async () => {
      chrome.onWindowOpened = (url, tabId) => {
        const authorize = new URL(url).searchParams;
        if (authorize.get('scope')!.startsWith(otherEnvironment.apiUrl)) {
          chrome.navigate(tabId, `http://localhost:47615/?code=second&state=${authorize.get('state')}`);
        }
      };
      tokenAnswers.push(tokens('1'));

      const first = provider.login('first', environment);
      const second = provider.login('first', otherEnvironment);

      expect(await first).toEqual({ success: false, error: 'Sign-in was cancelled' });
      expect((await second).success).toBe(true);
      expect(tokenRequests.length).toBe(1);
    });
  });

  describe('signing in again', () => {
    it('fills in the account of the session', async () => {
      signedIn();
      approveSignIn();
      tokenAnswers.push(tokens('1', 3600, 'oid-0', 'oid-0@example.com'));

      expect((await provider.login('first', environment)).success).toBe(true);

      expect(windowParams().get('login_hint')).toBe('oid-0@example.com');
      expect(windowParams().get('prompt')).toBeNull();
    });

    it('refuses another account and does not keep it', async () => {
      signedIn();
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      const result = await provider.login('first', environment);

      expect(result).toEqual({
        success: false, error: 'You signed in as zoe@example.com. This tab needs oid-0@example.com.'
      });
      expect(Object.keys(chrome.sessionData)).toEqual(['account:oid-0.tid']);
      expect((await provider.getActiveAccount('first'))!.homeAccountId).toBe('oid-0.tid');
    });

    it('keeps another account that was signed in before', async () => {
      signedIn('first', 'oid-0');
      signedIn('second', 'oid-1', otherEnvironment);
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      expect((await provider.login('first', environment)).success).toBe(false);

      expect(chrome.sessionData['account:oid-1.tid']).toBeDefined();
      expect(accountIdOf('first')).toBe('oid-0.tid');
    });

    it('takes any account when another one is asked for', async () => {
      signedIn();
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      expect(await provider.signInWithAnotherAccount('first')).toEqual({ success: true, account: ACCOUNT });

      expect(windowParams().get('prompt')).toBe('select_account');
      expect(windowParams().get('login_hint')).toBeNull();
      expect(accountIdOf('first')).toBe('oid-1.tid');
      expect((await provider.getAccounts()).map(account => account.homeAccountId)).toEqual(['oid-0.tid', 'oid-1.tid']);
    });
  });

  describe('several sessions', () => {
    // Answers a refresh with tokens that name the refresh token they came from
    function answerByRefreshToken(): void {
      fetchSpy.mockImplementation(async (_url, init) => {
        const used = (init!.body as URLSearchParams).get('refresh_token');
        return new Response(JSON.stringify(
          { access_token: `access-of-${used}`, refresh_token: `${used}-next`, expires_in: 3600 }));
      });
    }

    it('gives a signed-in account to another session', async () => {
      signedIn();
      const changes = accountChanges();

      expect((await provider.useAccount('second', 'oid-0.tid')).success).toBe(true);

      expect(await provider.getActiveAccount('second')).toEqual(accountOf('oid-0'));
      expect(changes).toEqual([{ sessionId: 'second', account: accountOf('oid-0') }]);
      expect(await provider.getAccounts()).toEqual([accountOf('oid-0')]);
    });

    it('gives no session an account that is not signed in', async () => {
      expect(await provider.useAccount('second', 'oid-9.tid'))
        .toEqual({ success: false, error: 'This account is not signed in' });
      expect(chrome.sessionData).toEqual({});
    });

    it('gives every session the token of its own account, and keeps both rotated refresh tokens', async () => {
      signedIn('first', 'oid-0');
      signedIn('second', 'oid-1', otherEnvironment);
      answerByRefreshToken();

      const [first, second] = await Promise.all(
        [provider.getToken('first', environment), provider.getToken('second', otherEnvironment)]);

      expect(first.accessToken).toBe('access-of-refresh-oid-0');
      expect(second.accessToken).toBe('access-of-refresh-oid-1');
      expect(chrome.sessionData['account:oid-0.tid'].refreshToken).toBe('refresh-oid-0-next');
      expect(chrome.sessionData['account:oid-1.tid'].refreshToken).toBe('refresh-oid-1-next');
    });

    it('gives a session no token for the environment of another one', async () => {
      signedIn('first', 'oid-0');
      signedIn('second', 'oid-1', otherEnvironment);

      expect(await provider.getToken('first', otherEnvironment))
        .toEqual({ success: false, error: 'This environment is not connected. Connect to it again.' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('shares one refresh between two sessions of one account', async () => {
      signedIn('first', 'oid-0');
      signedIn('second', 'oid-0');
      answerByRefreshToken();

      const results = await Promise.all(['first', 'second'].map(id => provider.getToken(id, environment)));

      expect(results.map(result => result.accessToken)).toEqual(['access-of-refresh-oid-0', 'access-of-refresh-oid-0']);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('logs out one session and forgets the account with its last one', async () => {
      signedIn('first', 'oid-0');
      signedIn('second', 'oid-0', otherEnvironment);
      const changes = accountChanges();

      await provider.logout('first');

      expect(changes).toEqual([{ sessionId: 'first', account: null }]);
      expect(await provider.getActiveAccount('first')).toBeNull();
      expect(await provider.getActiveAccount('second')).toEqual(accountOf('oid-0'));
      expect(chrome.localData).toEqual({ 'session:second': sessionAccount('oid-0'), 'environment:second': otherEnvironment });

      await provider.logout('second');

      expect(chrome.sessionData).toEqual({});
      expect(chrome.localData).toEqual({});
    });

    it('keeps the account signed in when a session is closed', async () => {
      signedIn();

      await provider.closeSession('first');

      expect(Object.keys(chrome.sessionData)).toEqual(['account:oid-0.tid']);
      expect(chrome.localData).toEqual({});
    });

    it('puts the account and the environment of a reopened session back (PER-293)', async () => {
      signedIn();
      const stored = { ...chrome.localData };

      await Promise.all([provider.closeSession('first'), provider.reopenSession('first')]);

      expect(Object.keys(stored)).toEqual(expect.arrayContaining(['session:first', 'environment:first']));
      expect(chrome.localData).toEqual(stored);
    });

    it('runs the sign-ins of two sessions side by side', async () => {
      redirectWith(authorize => ({ code: authorize.get('state'), state: authorize.get('state') }));
      fetchSpy.mockImplementation(async (_url, init) => {
        const code = (init!.body as URLSearchParams).get('code');
        const window = chrome.createdWindows.findIndex(url => new URL(url).searchParams.get('state') === code);
        return new Response(JSON.stringify(tokens(`${window}`, 3600, `oid-${window}`, `user-${window}@example.com`)));
      });

      const results = await Promise.all(
        [provider.signInWithAnotherAccount('first'), provider.signInWithAnotherAccount('second')]);

      expect(results.map(result => result.success)).toEqual([true, true]);
      expect(chrome.createdWindows.length).toBe(2);
      expect(accountIdOf('first')).not.toBe(accountIdOf('second'));
      expect((await provider.getAccounts()).length).toBe(2);
    });

    it('tells the other sessions of the account that it signed in', async () => {
      signedIn('first', 'oid-0');
      signedIn('second', 'oid-0', otherEnvironment);
      signedIn('third', 'oid-5');
      approveSignIn();
      tokenAnswers.push(tokens('1', 3600, 'oid-0', 'oid-0@example.com'));
      const told: string[] = [];
      provider.signInCompleted$.subscribe(sessionId => told.push(sessionId));

      await provider.login('first', environment);

      expect(told).toEqual(['second']);
    });
  });

  it('moves the environment of earlier versions to the first session', async () => {
    chrome.localData['activeEnvironment'] = environment;

    expect(await provider.sessions.activeEnvironment('first')).toEqual(environment);

    expect(chrome.localData).toEqual({ 'environment:first': environment });
  });

  describe('after the browser was closed', () => {
    beforeEach(() => {
      signedIn('first');
      // The session storage does not outlive the browser
      delete chrome.sessionData['account:oid-0.tid'];
    });

    it('still names the account of a session, and asks for a sign-in', async () => {
      expect(await provider.getActiveAccount('first')).toEqual(accountOf('oid-0'));
      expect(await provider.getToken('first', environment)).toEqual({ success: false, loginRequired: true });
    });

    it('refuses a sign-in with another account', async () => {
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      const result = await provider.login('first', environment);

      expect(result.error).toBe('You signed in as zoe@example.com. This tab needs oid-0@example.com.');
      expect(windowParams().get('login_hint')).toBe('oid-0@example.com');
      expect(accountIdOf('first')).toBe('oid-0.tid');
      expect(chrome.sessionData).toEqual({});
    });
  });

  describe('the start of a page', () => {
    it('takes the sessions of the saved tabs in their order, then the others, and drops none', async () => {
      signedIn('first');
      signedIn('second', 'oid-1');

      expect(await provider.startSession(['blank', 'second'])).toEqual(['blank', 'second', 'first']);

      expect(accountIdOf('first')).toBe('oid-0.tid');
      expect(accountIdOf('second')).toBe('oid-1.tid');
      // A tab without a connection is taken as well
      expect([...heldLocks]).toEqual(expect.arrayContaining(['pe-session:blank', 'pe-session:second', 'pe-session:first']));
    });

    it('leaves alone the sessions that another page uses', async () => {
      signedIn('first');
      signedIn('second', 'oid-1');
      heldLocks.add('pe-session:first').add('pe-session:second').add('pe-session:blank');

      const sessionIds = await provider.startSession(['first', 'blank']);

      expect(sessionIds.length).toBe(1);
      expect(['first', 'second', 'blank']).not.toContain(sessionIds[0]);
      expect(chrome.localData['environment:first']).toBeDefined();
      expect(chrome.localData['environment:second']).toBeDefined();
      expect([...heldLocks]).toContain(`pe-session:${sessionIds[0]}`);
    });

    it('holds a lock for a session that gets an account later', async () => {
      approveSignIn();
      tokenAnswers.push(tokens('1'));

      await provider.signIn('third');

      expect([...heldLocks]).toContain('pe-session:third');
    });
  });

  describe('getToken', () => {
    it('asks for sign-in when the session has no account', async () => {
      chrome.localData['environment:first'] = environment;

      expect(await provider.getToken('first', environment)).toEqual({ success: false, loginRequired: true });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('gives no token to an address that is not a Dataverse environment', async () => {
      signedIn();

      const result = await provider.getToken('first', { ...environment, apiUrl: 'https://example.com' });

      expect(result.success).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('refreshes for the scope of the environment and stores the rotated refresh token', async () => {
      signedIn();
      tokenAnswers.push(tokens('1', 60), tokens('2'));

      expect((await provider.getToken('first', environment)).accessToken).toBe('access-1');
      expect(tokenRequests[0].get('grant_type')).toBe('refresh_token');
      expect(tokenRequests[0].get('refresh_token')).toBe('refresh-oid-0');
      expect(tokenRequests[0].get('scope')).toBe(`${environment.apiUrl}/user_impersonation offline_access`);
      expect(chrome.sessionData['account:oid-0.tid'])
        .toEqual({ refreshToken: 'refresh-1', account: accountOf('oid-0') });

      // 60 seconds is inside the expiry margin: the next request refreshes with the new token
      expect((await provider.getToken('first', environment)).accessToken).toBe('access-2');
      expect(tokenRequests[1].get('refresh_token')).toBe('refresh-1');
    });

    it('shares one refresh between parallel requests', async () => {
      signedIn();
      tokenAnswers.push(tokens('1'));

      const results = await Promise.all([1, 2, 3].map(() => provider.getToken('first', environment)));

      expect(results.map(result => result.accessToken)).toEqual(['access-1', 'access-1', 'access-1']);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('keeps access tokens of different environments apart', async () => {
      signedIn('first', 'oid-0');
      signedIn('second', 'oid-0', otherEnvironment);
      tokenAnswers.push(tokens('1'), tokens('2'));

      expect((await provider.getToken('first', environment)).accessToken).toBe('access-1');
      expect((await provider.getToken('second', otherEnvironment)).accessToken).toBe('access-2');
      expect((await provider.getToken('first', environment)).accessToken).toBe('access-1');
    });

    it('asks for sign-in on invalid_grant', async () => {
      signedIn();
      tokenAnswers.push({ error: 'invalid_grant' });

      expect(await provider.getToken('first', environment)).toEqual({ success: false, loginRequired: true });
    });

    it('reports a refusal of the account', async () => {
      signedIn();
      tokenAnswers.push({ error: 'invalid_resource' });

      const result = await provider.getToken('first', environment);

      expect(result.refused).toBe(true);
      expect(result.loginRequired).toBeUndefined();
    });

    it('reports a network failure as a plain error and tries again later', async () => {
      signedIn();
      fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));

      const result = await provider.getToken('first', environment);
      await provider.getToken('first', environment);

      expect(result.success).toBe(false);
      expect(result.loginRequired).toBeUndefined();
      expect(result.refused).toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('does not bring an account back when the refresh answers after logout', async () => {
      signedIn();
      let answer!: (response: Response) => void;
      const requested = new Promise<void>(started => fetchSpy.mockImplementation(() => {
        started();
        return new Promise<Response>(resolve => answer = resolve);
      }));

      const pending = provider.getToken('first', environment);
      await requested;
      await provider.logout('first');
      answer(new Response(JSON.stringify(tokens('1'))));

      expect((await pending).success).toBe(false);
      expect(chrome.sessionData).toEqual({});
    });
  });
});

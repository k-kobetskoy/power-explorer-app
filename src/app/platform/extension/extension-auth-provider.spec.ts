import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AccountInfo } from '../../models/account-info';
import { EnvironmentModel } from '../../models/environment-model';
import { CHROME_API } from './chrome-api';
import { ExtensionAuthProvider } from './extension-auth-provider';
import { FakeChrome } from './fake-chrome';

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
  // {"name":"Zoë Tester"}, UTF-8, base64url
  const ID_TOKEN = `header.${base64Url(JSON.stringify({ name: 'Zoë Tester' }))}.signature`;

  let chrome: FakeChrome;
  let provider: ExtensionAuthProvider;
  let fetchSpy: Mock;
  let tokenRequests: URLSearchParams[];
  let tokenAnswers: object[];

  beforeEach(() => {
    chrome = new FakeChrome();
    tokenRequests = [];
    tokenAnswers = [];
    fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(async (_url, init) => {
      tokenRequests.push(init!.body as URLSearchParams);
      return new Response(JSON.stringify(tokenAnswers.shift() ?? {}));
    });
    TestBed.configureTestingModule({
      providers: [ExtensionAuthProvider, { provide: CHROME_API, useValue: chrome }]
    });
    provider = TestBed.inject(ExtensionAuthProvider);
  });

  function base64Url(text: string): string {
    const bytes = new TextEncoder().encode(text);
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function redirectWith(params: (authorize: URLSearchParams) => Record<string, string | null>): void {
    chrome.onWindowOpened = url => chrome.navigate(FakeChrome.SIGN_IN_TAB,
      'http://localhost:47615/?' + new URLSearchParams(
        Object.entries(params(new URL(url).searchParams)).map(([key, value]) => [key, String(value)])));
  }

  const tokens = (suffix: string, expiresIn = 3600) =>
    ({ access_token: `access-${suffix}`, refresh_token: `refresh-${suffix}`, expires_in: expiresIn, id_token: ID_TOKEN });

  function signedIn(): void {
    chrome.sessionData['auth'] = { refreshToken: 'refresh-0', account: { name: 'Tester' } };
  }

  describe('sign-in without an environment', () => {
    it('signs in for the discovery service', async () => {
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      tokenAnswers.push(tokens('1'));

      expect((await provider.signIn()).success).toBe(true);

      expect(new URL(chrome.createdWindows[0]).searchParams.get('scope'))
        .toBe('https://globaldisco.crm.dynamics.com/user_impersonation offline_access openid profile');
    });

    it('can bring back the account that was signed in before another sign-in', async () => {
      signedIn();
      const restore = await provider.rememberSession();
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      tokenAnswers.push(tokens('1'));
      await provider.login(environment);

      await restore();

      expect(await provider.getActiveAccount()).toEqual({ name: 'Tester' });
    });

    it('does not bring an account back after a logout', async () => {
      signedIn();
      const restore = await provider.rememberSession();
      await provider.logout();

      await restore();

      expect(await provider.getActiveAccount()).toBeNull();
    });
  });

  describe('login', () => {
    it('asks for a code with PKCE and redeems it with the matching verifier', async () => {
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      tokenAnswers.push(tokens('1'));

      const result = await provider.login(environment);

      expect(result).toEqual({ success: true, account: { name: 'Zoë Tester' } });
      const authorizeUrl = new URL(chrome.createdWindows[0]);
      const authorize = authorizeUrl.searchParams;
      expect(authorizeUrl.origin + authorizeUrl.pathname)
        .toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize');
      expect(authorize.get('client_id')).toBe('51f81489-12ee-4a9e-aaae-a2591f45987d');
      expect(authorize.get('response_type')).toBe('code');
      expect(authorize.get('redirect_uri')).toBe('http://localhost:47615/');
      expect(authorize.get('scope')).toBe('https://org.crm.dynamics.com/user_impersonation offline_access openid profile');
      expect(authorize.get('code_challenge_method')).toBe('S256');
      expect(authorize.get('state')!.length).toBeGreaterThanOrEqual(20);

      const request = tokenRequests[0];
      expect(request.get('grant_type')).toBe('authorization_code');
      expect(request.get('code')).toBe('the-code');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request.get('code_verifier')!));
      expect(authorize.get('code_challenge'))
        .toBe(btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    });

    it('identifies the account by oid and tid from the ID token', async () => {
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      const idToken = `header.${base64Url(JSON.stringify({ name: 'Tester', oid: 'object-1', tid: 'tenant-1' }))}.signature`;
      tokenAnswers.push({ ...tokens('1'), id_token: idToken });

      const result = await provider.login(environment);

      expect(result.account).toEqual({ name: 'Tester', homeAccountId: 'object-1.tenant-1' });
    });

    it('uses the oid alone when the ID token has no tid', async () => {
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      const idToken = `header.${base64Url(JSON.stringify({ name: 'Tester', oid: 'object-1' }))}.signature`;
      tokenAnswers.push({ ...tokens('1'), id_token: idToken });

      const result = await provider.login(environment);

      expect(result.account).toEqual({ name: 'Tester', homeAccountId: 'object-1' });
    });

    it('leaves homeAccountId out when the ID token has no oid', async () => {
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      tokenAnswers.push(tokens('1'));

      const result = await provider.login(environment);

      expect(result.account!.homeAccountId).toBeUndefined();
    });

    it('keeps the refresh token and account in session storage, the access token in memory only', async () => {
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      tokenAnswers.push(tokens('1'));

      await provider.login(environment);

      expect(chrome.sessionData).toEqual({ auth: { refreshToken: 'refresh-1', account: { name: 'Zoë Tester' } } });
      expect(chrome.localData).toEqual({});
      expect(await provider.getToken(environment)).toEqual({ success: true, accessToken: 'access-1' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(chrome.removedTabs).toEqual([FakeChrome.SIGN_IN_TAB]);
      expect(chrome.listenerCount).toBe(0);
    });

    it('announces the account', async () => {
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      tokenAnswers.push(tokens('1'));
      const announced: (AccountInfo | null)[] = [];
      provider.activeAccountChanged$.subscribe(account => announced.push(account));

      await provider.login(environment);

      expect(announced).toEqual([{ name: 'Zoë Tester' }]);
    });

    it('rejects a redirect with a foreign state without redeeming the code', async () => {
      redirectWith(() => ({ code: 'the-code', state: 'someone-else' }));

      const result = await provider.login(environment);

      expect(result.success).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(chrome.sessionData).toEqual({});
    });

    it('reports the error of the redirect without its trace lines', async () => {
      redirectWith(authorize => ({
        error: 'access_denied', error_description: 'AADSTS65004: declined\r\nTrace ID: 123', state: authorize.get('state')
      }));

      expect(await provider.login(environment)).toEqual({ success: false, error: 'AADSTS65004: declined' });
    });

    it('ignores other tabs, including other localhost pages', async () => {
      chrome.onWindowOpened = url => {
        const state = new URL(url).searchParams.get('state');
        chrome.navigate(99, `http://localhost:47615/?code=foreign&state=${state}`);
        chrome.navigate(FakeChrome.SIGN_IN_TAB, 'http://localhost:476150/?code=other-port');
        chrome.navigate(FakeChrome.SIGN_IN_TAB, `http://localhost:47615/?code=own&state=${state}`);
      };
      tokenAnswers.push(tokens('1'));

      await provider.login(environment);

      expect(tokenRequests[0].get('code')).toBe('own');
    });

    it('fails when the user closes the sign-in window', async () => {
      chrome.onWindowOpened = () => chrome.closeTab(FakeChrome.SIGN_IN_TAB);

      const result = await provider.login(environment);

      expect(result).toEqual({ success: false, error: 'The sign-in window was closed' });
      expect(chrome.listenerCount).toBe(0);
    });

    it('opens one window for repeated requests', async () => {
      redirectWith(authorize => ({ code: 'the-code', state: authorize.get('state') }));
      tokenAnswers.push(tokens('1'));

      const results = await Promise.all([provider.login(environment), provider.login(environment)]);

      expect(results.map(result => result.success)).toEqual([true, true]);
      expect(chrome.createdWindows.length).toBe(1);
    });

    it('cancels the running sign-in when another environment is asked for', async () => {
      chrome.onWindowOpened = url => {
        const authorize = new URL(url).searchParams;
        if (authorize.get('scope')!.startsWith(otherEnvironment.apiUrl)) {
          chrome.navigate(FakeChrome.SIGN_IN_TAB, `http://localhost:47615/?code=second&state=${authorize.get('state')}`);
        }
      };
      tokenAnswers.push(tokens('1'));

      const first = provider.login(environment);
      const second = provider.login(otherEnvironment);

      expect(await first).toEqual({ success: false, error: 'Sign-in was cancelled' });
      expect((await second).success).toBe(true);
      expect(tokenRequests.length).toBe(1);
    });
  });

  describe('getToken', () => {
    it('asks for sign-in when there is no refresh token', async () => {
      expect(await provider.getToken(environment)).toEqual({ success: false, loginRequired: true });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('gives no token to an address that is not a Dataverse environment', async () => {
      signedIn();

      const result = await provider.getToken({ ...environment, apiUrl: 'https://example.com' });

      expect(result.success).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('refreshes for the scope of the environment and stores the rotated refresh token', async () => {
      signedIn();
      tokenAnswers.push(tokens('1', 60), tokens('2'));

      expect((await provider.getToken(environment)).accessToken).toBe('access-1');
      expect(tokenRequests[0].get('grant_type')).toBe('refresh_token');
      expect(tokenRequests[0].get('refresh_token')).toBe('refresh-0');
      expect(tokenRequests[0].get('scope')).toBe('https://org.crm.dynamics.com/user_impersonation offline_access');
      expect(chrome.sessionData['auth']).toEqual({ refreshToken: 'refresh-1', account: { name: 'Tester' } });

      // 60 seconds is inside the expiry margin: the next request refreshes with the new token
      expect((await provider.getToken(environment)).accessToken).toBe('access-2');
      expect(tokenRequests[1].get('refresh_token')).toBe('refresh-1');
    });

    it('shares one refresh between parallel requests', async () => {
      signedIn();
      tokenAnswers.push(tokens('1'));

      const results = await Promise.all([1, 2, 3].map(() => provider.getToken(environment)));

      expect(results.map(result => result.accessToken)).toEqual(['access-1', 'access-1', 'access-1']);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('keeps access tokens of different environments apart', async () => {
      signedIn();
      tokenAnswers.push(tokens('1'), tokens('2'));

      expect((await provider.getToken(environment)).accessToken).toBe('access-1');
      expect((await provider.getToken(otherEnvironment)).accessToken).toBe('access-2');
      expect((await provider.getToken(environment)).accessToken).toBe('access-1');
    });

    it('asks for sign-in on invalid_grant', async () => {
      signedIn();
      tokenAnswers.push({ error: 'invalid_grant' });

      expect(await provider.getToken(environment)).toEqual({ success: false, loginRequired: true });
    });

    it('reports a refusal of the account', async () => {
      signedIn();
      tokenAnswers.push({ error: 'invalid_resource' });

      const result = await provider.getToken(environment);

      expect(result.refused).toBe(true);
      expect(result.loginRequired).toBeUndefined();
    });

    it('reports a network failure as a plain error and tries again later', async () => {
      signedIn();
      fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));

      const result = await provider.getToken(environment);
      await provider.getToken(environment);

      expect(result.success).toBe(false);
      expect(result.loginRequired).toBeUndefined();
      expect(result.refused).toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('does not bring a session back when the refresh answers after logout', async () => {
      signedIn();
      let answer!: (response: Response) => void;
      const requested = new Promise<void>(started => fetchSpy.mockImplementation(() => {
        started();
        return new Promise<Response>(resolve => answer = resolve);
      }));

      const pending = provider.getToken(environment);
      await requested;
      await provider.logout();
      answer(new Response(JSON.stringify(tokens('1'))));

      expect((await pending).success).toBe(false);
      expect(chrome.sessionData).toEqual({});
    });
  });

  it('forgets tokens and account on logout', async () => {
    signedIn();
    tokenAnswers.push(tokens('1'));
    await provider.getToken(environment);
    const announced: (AccountInfo | null)[] = [];
    provider.activeAccountChanged$.subscribe(account => announced.push(account));

    await provider.logout();

    expect(chrome.sessionData).toEqual({});
    expect(await provider.getActiveAccount()).toBeNull();
    expect(await provider.getToken(environment)).toEqual({ success: false, loginRequired: true });
    expect(announced).toEqual([null]);
  });
});

import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider } from '../auth-provider';
import { SessionEnvironment } from '../connection-store';
import { CHROME_API } from './chrome-api';
import { ExtensionAuthProvider } from './extension-auth-provider';
import { ExtensionConnectionStore } from './extension-connection-store';
import { FakeChrome } from './fake-chrome';

describe('ExtensionConnectionStore', () => {
  const environment = (name: string): EnvironmentModel => ({
    url: `https://${name}.crm.dynamics.com`,
    apiUrl: `https://${name}.crm.dynamics.com`,
    friendlyName: name,
    urlName: name
  });

  let chrome: FakeChrome;
  let provider: ExtensionAuthProvider;
  let store: ExtensionConnectionStore;
  let announced: SessionEnvironment[];
  let fetchSpy: Mock;
  /** The account the sign-in window answers with */
  let signInAs: string;
  /** Errors of the next refreshes, in order */
  let refreshErrors: string[];
  let whoAmIStatus: number;
  /** Holds back the answer to the WhoAmI that carries a token */
  let holdWhoAmI: () => Promise<void>;

  function createStore(): ExtensionConnectionStore {
    TestBed.resetTestingModule().configureTestingModule({
      providers: [
        ExtensionAuthProvider,
        { provide: AuthProvider, useExisting: ExtensionAuthProvider },
        ExtensionConnectionStore,
        { provide: CHROME_API, useValue: chrome }
      ]
    });
    provider = TestBed.inject(ExtensionAuthProvider);
    const created = TestBed.inject(ExtensionConnectionStore);
    created.activeChanged$.subscribe(change => announced.push(change));
    return created;
  }

  function idToken(oid: string): string {
    const claims = { name: oid, preferred_username: `${oid}@example.com`, oid, tid: 'tid' };
    return `header.${btoa(JSON.stringify(claims))}.signature`;
  }

  async function answerToken(params: URLSearchParams): Promise<Response> {
    const isRefresh = params.get('grant_type') === 'refresh_token';
    const error = isRefresh ? refreshErrors.shift() : undefined;
    return new Response(JSON.stringify(error ? { error } : {
      access_token: 'access',
      refresh_token: 'refresh',
      expires_in: 3600,
      id_token: isRefresh ? undefined : idToken(signInAs)
    }));
  }

  beforeEach(() => {
    chrome = new FakeChrome();
    chrome.onWindowOpened = (url, tabId) => chrome.navigate(tabId,
      `http://localhost:47615/?code=code&state=${new URL(url).searchParams.get('state')}`);
    announced = [];
    signInAs = 'oid-1';
    refreshErrors = [];
    whoAmIStatus = 200;
    holdWhoAmI = async () => { };
    fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).endsWith('/token')) {
        return answerToken(init!.body as URLSearchParams);
      }
      if ((init!.headers as Record<string, string>)['Authorization']) {
        await holdWhoAmI();
      }
      return new Response('{}', { status: whoAmIStatus });
    });
    store = createStore();
  });

  function signedIn(sessionId = 'first', oid = 'oid-0'): void {
    const account = { name: oid, username: `${oid}@example.com`, homeAccountId: `${oid}.tid` };
    chrome.sessionData[`account:${oid}.tid`] = { refreshToken: `refresh-${oid}`, account };
    chrome.localData[`session:${sessionId}`] =
      { accountId: account.homeAccountId, accountName: account.name, username: account.username };
  }

  const accountOf = async (sessionId: string) => (await provider.getActiveAccount(sessionId))?.homeAccountId;

  const recentNames = async () => (await store.getEnvironments()).map(saved => saved.friendlyName);

  const windowParams = () => new URL(chrome.createdWindows[0]).searchParams;

  it('starts empty', async () => {
    expect(await store.getEnvironments()).toEqual([]);
    expect(await store.getActive('first')).toBeNull();
  });

  it('saves the environment, gives it to the session and announces it on connect', async () => {
    signedIn();

    expect(await store.connect('first', environment('one'))).toEqual({ success: true });

    expect(fetchSpy.mock.lastCall![0]).toBe(`${environment('one').apiUrl}/api/data/v9.2/WhoAmI`);
    expect(await store.getActive('first')).toEqual(environment('one'));
    expect(await store.getEnvironments()).toEqual([environment('one')]);
    expect(announced).toEqual([{ sessionId: 'first', environment: environment('one') }]);
    expect(chrome.createdWindows).toEqual([]);
  });

  it('restores the environment of the session after a restart', async () => {
    signedIn();
    await store.connect('first', environment('one'));

    expect(await createStore().getActive('first')).toEqual(environment('one'));
  });

  it('keeps an environment for every session and one list of recent ones', async () => {
    signedIn('first', 'oid-0');
    signedIn('second', 'oid-2');

    await store.connect('first', environment('one'));
    await store.connect('second', environment('two'));

    expect(await store.getActive('first')).toEqual(environment('one'));
    expect(await store.getActive('second')).toEqual(environment('two'));
    expect(await recentNames()).toEqual(['two', 'one']);
  });

  it('lists the most recent first, without duplicates, six at most', async () => {
    signedIn();

    for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'c']) {
      await store.connect('first', environment(name));
    }

    expect(await recentNames()).toEqual(['c', 'g', 'f', 'e', 'd', 'b']);
  });

  it('signs in when the session has no account and gives it the account', async () => {
    expect((await store.connect('first', environment('one'))).success).toBe(true);

    expect(windowParams().get('prompt')).toBe('select_account');
    expect(await accountOf('first')).toBe('oid-1.tid');
  });

  it('fills in the account of the session when its sign-in has expired', async () => {
    signedIn();
    refreshErrors = ['invalid_grant'];
    signInAs = 'oid-0';

    expect((await store.connect('first', environment('one'))).success).toBe(true);

    expect(windowParams().get('login_hint')).toBe('oid-0@example.com');
  });

  it('refuses another account when the sign-in of the session has expired', async () => {
    signedIn();
    refreshErrors = ['invalid_grant'];

    const result = await store.connect('first', environment('one'));

    expect(result.reason).toBe('sign-in');
    expect(result.error).toContain('You signed in as oid-1@example.com. This tab needs oid-0@example.com.');
    expect(await accountOf('first')).toBe('oid-0.tid');
    expect((await provider.getAccounts()).length).toBe(1);
    expect(await store.getActive('first')).toBeNull();
  });

  it('lets the user pick another account after a refusal of the token', async () => {
    signedIn();
    refreshErrors = ['invalid_resource'];

    expect((await store.connect('first', environment('one'))).success).toBe(true);

    expect(windowParams().get('prompt')).toBe('select_account');
    expect(await accountOf('first')).toBe('oid-1.tid');
  });

  it('stays where it was when the sign-in fails', async () => {
    signedIn();
    await store.connect('first', environment('one'));
    refreshErrors = ['invalid_grant'];
    chrome.onWindowOpened = (_url, tabId) => chrome.closeTab(tabId);

    expect((await store.connect('first', environment('two'))).reason).toBe('sign-in');

    expect(await store.getActive('first')).toEqual(environment('one'));
    expect(await recentNames()).toEqual(['one']);
    expect(announced.length).toBe(1);
  });

  it('does not connect on another token error', async () => {
    signedIn();
    refreshErrors = ['temporarily_unavailable'];

    expect(await store.connect('first', environment('one'))).toEqual(
      { success: false, reason: 'token', error: 'Could not get an access token (temporarily_unavailable).' });
    expect(chrome.createdWindows).toEqual([]);
    expect(await store.getActive('first')).toBeNull();
  });

  it('accepts Dataverse addresses only', async () => {
    const foreign = { ...environment('one'), url: 'https://example.com', apiUrl: 'https://example.com' };

    expect((await store.connect('first', foreign)).reason).toBe('invalid-url');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(chrome.localData).toEqual({});
  });

  it('keeps the environment and the account of the session when another environment refuses it', async () => {
    signedIn();
    await store.connect('first', environment('one'));
    refreshErrors = ['invalid_resource'];
    whoAmIStatus = 403;

    expect((await store.connect('first', environment('two'))).reason).toBe('access-denied');

    expect(await store.getActive('first')).toEqual(environment('one'));
    expect(await accountOf('first')).toBe('oid-0.tid');
    expect(await recentNames()).toEqual(['one']);
  });

  it('leaves a session that had no account signed in when the environment refuses it', async () => {
    whoAmIStatus = 403;

    expect((await store.connect('first', environment('one'))).reason).toBe('access-denied');

    expect(await accountOf('first')).toBe('oid-1.tid');
    expect(await store.getActive('first')).toBeNull();
  });

  it('lets only the latest of two connects of a session change it', async () => {
    signedIn();

    const first = store.connect('first', environment('one'));
    const second = store.connect('first', environment('two'));

    expect((await first).reason).toBe('superseded');
    expect((await second).success).toBe(true);
    expect(await recentNames()).toEqual(['two']);
  });

  it('keeps an account that a connecting session is about to take when its other session logs out', async () => {
    signedIn('first', 'oid-0');
    signInAs = 'oid-0';
    let release!: () => void;
    const reached = new Promise<void>(arrived => holdWhoAmI = () => {
      arrived();
      return new Promise<void>(resolve => release = resolve);
    });

    const connecting = store.connect('second', environment('two'));
    await reached;
    await provider.logout('first');
    release();

    expect((await connecting).success).toBe(true);
    expect(await accountOf('second')).toBe('oid-0.tid');
  });

  it('keeps the sessions connected when a recent environment is removed', async () => {
    signedIn('first', 'oid-0');
    signedIn('second', 'oid-0');
    await store.connect('first', environment('one'));
    await store.connect('second', environment('two'));

    await store.remove(environment('one'));

    expect(await recentNames()).toEqual(['two']);
    expect(await store.getActive('first')).toEqual(environment('one'));
  });

  it('disconnects the session on logout and keeps the recent environments', async () => {
    signedIn();
    await store.connect('first', environment('one'));

    await provider.logout('first');

    expect(await store.getActive('first')).toBeNull();
    expect(await recentNames()).toEqual(['one']);
    expect(announced).toEqual([
      { sessionId: 'first', environment: environment('one') },
      { sessionId: 'first', environment: null }
    ]);
  });
});

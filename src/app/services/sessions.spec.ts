import { DISCOVERY_ORIGIN } from '../../../shared/discovery';
import {
  FIRST_SESSION_ID, MAX_CLOSED_TABS, SessionManager, SessionPlatform, SessionRecord, SignInOptions, SignedInAccount,
  isSessionId, migratedSessions, toSessionRecords
} from '../../../shared/sessions';
import type { EnvironmentModel } from '../../../shared/types';

interface PendingSignIn {
  resource: string;
  options: SignInOptions;
  signal: AbortSignal;
  finish: (account: SignedInAccount) => void;
}

/** The desktop side of the platform: every account is kept, sign-ins wait until the test finishes them */
class FakePlatform implements SessionPlatform {
  accounts: SignedInAccount[] = [];
  records: SessionRecord[] = [];
  recent: EnvironmentModel[] = [];
  readonly signIns: PendingSignIn[] = [];
  readonly tokenRequests: string[] = [];
  readonly events: string[] = [];
  whoAmIStatus = 200;

  signedInAccounts = async () => [...this.accounts];
  silentToken = async (accountId: string, resource: string) => {
    this.tokenRequests.push(`${accountId} ${resource}`);
    return { success: true, accessToken: `${accountId} ${resource}` };
  };
  interactiveSignIn = (resource: string, options: SignInOptions, signal: AbortSignal) =>
    new Promise<SignedInAccount>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      this.signIns.push({
        resource, options, signal,
        finish: account => {
          this.accounts = [...this.accounts.filter(other => other.homeAccountId !== account.homeAccountId), account];
          resolve(account);
        }
      });
    });
  forgetAccount = async (accountId: string) => {
    this.accounts = this.accounts.filter(account => account.homeAccountId !== accountId);
  };
  sessionRecords = async () => this.records.map(record => ({ ...record }));
  saveSession = async (record: SessionRecord) => {
    this.records = [...this.records.filter(other => other.id !== record.id), record];
  };
  removeSession = async (sessionId: string) => {
    this.records = this.records.filter(record => record.id !== sessionId);
  };
  recentEnvironments = async () => this.recent;
  saveRecentEnvironments = async (environments: EnvironmentModel[]) => { this.recent = environments; };
  onAccountChanged = (sessionId: string, account: SignedInAccount | null) =>
    this.events.push(`account ${sessionId} ${account?.homeAccountId ?? null}`);
  onEnvironmentChanged = (sessionId: string, environment: EnvironmentModel | null) =>
    this.events.push(`environment ${sessionId} ${environment?.friendlyName ?? null}`);
  onSignInStarted = (sessionId: string) => this.events.push(`sign-in started ${sessionId}`);
  onSignInCompleted = (sessionId: string) => this.events.push(`sign-in completed ${sessionId}`);
  fetch = async () => new Response('{}', { status: this.whoAmIStatus });
}

const account = (name: string): SignedInAccount => ({ name, username: `${name}@example.com`, homeAccountId: name });

const environment = (name: string): EnvironmentModel => ({
  url: `https://${name}.crm.dynamics.com`,
  apiUrl: `https://${name}.crm.dynamics.com`,
  friendlyName: name,
  urlName: name
});

describe('session rules', () => {
  let platform: FakePlatform;
  let sessions: SessionManager;

  beforeEach(() => {
    platform = new FakePlatform();
    sessions = new SessionManager(platform);
  });

  function session(id: string, accountName: string, environmentName: string): void {
    if (!platform.accounts.some(other => other.homeAccountId === accountName)) {
      platform.accounts.push(account(accountName));
    }
    platform.records.push({ id, accountId: accountName, environment: environment(environmentName) });
  }

  const recordOf = (id: string) => platform.records.find(record => record.id === id);

  const accountNames = () => platform.accounts.map(other => other.name);

  /** The sign-in number `index`, once it has been asked for */
  const signInNumber = (index: number) => vi.waitFor(() => {
    expect(platform.signIns[index]).toBeDefined();
    return platform.signIns[index];
  });

  describe('session ids', () => {
    it('accepts short names of letters, digits and dashes only', () => {
      expect(['first', 'a1-B2', 'x'.repeat(64)].every(isSessionId)).toBe(true);
      expect(['', 'x'.repeat(65), 'a b', 'a/b', '__proto__', 5, null, undefined].some(isSessionId)).toBe(false);
    });

    it('drops stored records that have no valid id', () => {
      expect(toSessionRecords([{ id: 'first' }, { id: 'a b' }, null, {}])).toEqual([{ id: 'first' }]);
      expect(toSessionRecords({ first: {} })).toEqual([]);
      expect(toSessionRecords(undefined)).toEqual([]);
    });

    it('changes nothing for an id that is not valid', async () => {
      session('first', 'ann', 'one');

      expect(await sessions.useAccount('a b', 'ann')).toEqual({ success: false, error: 'Unknown session' });
      expect((await sessions.signIn('a b')).success).toBe(false);
      expect((await sessions.connect('a b', environment('one'))).success).toBe(false);
      await sessions.logout('a b');
      await sessions.close('a b');

      expect(platform.records.length).toBe(1);
      expect(platform.signIns).toEqual([]);
      expect(platform.events).toEqual([]);
    });
  });

  describe('settings of an earlier version', () => {
    it('become the first session', () => {
      expect(migratedSessions('ann', environment('one')))
        .toEqual([{ id: 'first', accountId: 'ann', environment: environment('one') }]);
      expect(migratedSessions('ann', undefined)).toEqual([{ id: 'first', accountId: 'ann' }]);
      expect(migratedSessions(undefined, environment('one')))
        .toEqual([{ id: 'first', environment: environment('one') }]);
    });

    it('give no session when there was neither an account nor an environment', () => {
      expect(migratedSessions(undefined, undefined)).toEqual([]);
      expect(migratedSessions('', 'broken')).toEqual([]);
    });
  });

  describe('tokens', () => {
    it('are of the account and the environment of the session', async () => {
      session('first', 'ann', 'one');
      session('second', 'bob', 'two');

      expect((await sessions.getToken('first', environment('one'))).accessToken)
        .toBe(`ann ${environment('one').apiUrl}`);
      expect((await sessions.getToken('second', environment('two'))).accessToken)
        .toBe(`bob ${environment('two').apiUrl}`);
    });

    it('are not given for the environment of another session, a recent one or an unknown session', async () => {
      session('first', 'ann', 'one');
      session('second', 'bob', 'two');
      platform.recent = [environment('three')];

      for (const [id, name] of [['first', 'two'], ['first', 'three'], ['third', 'one']]) {
        expect((await sessions.getToken(id, environment(name))).success).toBe(false);
      }
      expect(platform.tokenRequests).toEqual([]);
    });

    it('need the account to be signed in still', async () => {
      session('first', 'ann', 'one');
      platform.accounts = [];

      expect(await sessions.getToken('first', environment('one'))).toEqual({ success: false, loginRequired: true });
    });

    it('for discovery are of the account of the session', async () => {
      session('first', 'ann', 'one');

      expect((await sessions.discoveryToken('first')).accessToken).toBe(`ann ${DISCOVERY_ORIGIN}`);
      expect((await sessions.discoveryToken('second')).loginRequired).toBe(true);
    });
  });

  describe('logout', () => {
    it('of one of two accounts leaves the other session as it was', async () => {
      session('first', 'ann', 'one');
      session('second', 'bob', 'two');

      await sessions.logout('first');

      expect(recordOf('first')).toBeUndefined();
      expect(recordOf('second')).toBeDefined();
      expect(accountNames()).toEqual(['bob']);
      expect(platform.events).toEqual(['account first null', 'environment first null']);
    });

    it('keeps an account that another session uses, and forgets it with the last one', async () => {
      session('first', 'ann', 'one');
      session('second', 'ann', 'two');

      await sessions.logout('first');
      expect(accountNames()).toEqual(['ann']);

      await sessions.logout('second');
      expect(accountNames()).toEqual([]);
    });

    it('is not what closing a session does', async () => {
      session('first', 'ann', 'one');

      await sessions.close('first');

      expect(platform.records).toEqual([]);
      expect(accountNames()).toEqual(['ann']);
    });

    it('keeps the account that another session is connecting with', async () => {
      session('first', 'ann', 'one');

      const connecting = sessions.connect('second', environment('two'));
      // the session has no account yet, so it signs in
      (await signInNumber(0)).finish(account('ann'));
      await sessions.logout('first');

      expect((await connecting).success).toBe(true);
      expect(accountNames()).toEqual(['ann']);
      expect(recordOf('second')!.accountId).toBe('ann');
    });

    it('cancels the sign-in of its session, and the session stays signed out', async () => {
      const signingIn = sessions.signIn('first');
      const signIn = await signInNumber(0);

      await sessions.logout('first');

      expect(signIn.signal.aborted).toBe(true);
      expect(await signingIn).toEqual({ success: false, error: 'Sign-in was cancelled' });
      expect(platform.records).toEqual([]);
    });
  });

  describe('sign-in', () => {
    it('of one session does not stop the sign-in of another one', async () => {
      const first = sessions.signInWithAnotherAccount('first');
      const second = sessions.signInWithAnotherAccount('second');
      const earlier = await signInNumber(0);
      const later = await signInNumber(1);

      later.finish(account('bob'));
      earlier.finish(account('ann'));

      expect((await first).success).toBe(true);
      expect((await second).success).toBe(true);
      expect(earlier.signal.aborted).toBe(false);
      expect(accountNames().sort()).toEqual(['ann', 'bob']);
      expect([recordOf('first')!.accountId, recordOf('second')!.accountId].sort()).toEqual(['ann', 'bob']);
    });

    it('is replaced by another sign-in of the same session', async () => {
      const first = sessions.signIn('first');
      const earlier = await signInNumber(0);
      const second = sessions.signInWithAnotherAccount('first');
      (await signInNumber(1)).finish(account('ann'));

      expect((await first).success).toBe(false);
      expect((await second).success).toBe(true);
      expect(earlier.signal.aborted).toBe(true);
    });

    it('is joined by a repeated request of the session', async () => {
      const results = [sessions.signIn('first'), sessions.signIn('first')];
      (await signInNumber(0)).finish(account('ann'));

      expect((await Promise.all(results)).map(result => result.success)).toEqual([true, true]);
      expect(platform.signIns.length).toBe(1);
    });

    it('of a session with an account fills that account in and refuses another one', async () => {
      session('first', 'ann', 'one');

      const signingIn = sessions.signIn('first');
      const signIn = await signInNumber(0);
      signIn.finish(account('bob'));

      expect(signIn.options).toEqual({ loginHint: 'ann@example.com', selectAccount: false });
      expect(await signingIn).toEqual({
        success: false, error: 'You signed in as bob@example.com. This tab needs ann@example.com.'
      });
      expect(accountNames()).toEqual(['ann']);
      expect(recordOf('first')!.accountId).toBe('ann');
    });

    it('of a connect with an expired sign-in refuses another account and changes nothing', async () => {
      session('first', 'ann', 'one');
      platform.silentToken = async () => ({ success: false, loginRequired: true, accessToken: '' });

      const connecting = sessions.connect('first', environment('two'));
      (await signInNumber(0)).finish(account('bob'));

      expect((await connecting).error)
        .toBe('Sign-in was not completed. You signed in as bob@example.com. This tab needs ann@example.com.');
      expect(recordOf('first')).toEqual({ id: 'first', accountId: 'ann', environment: environment('one') });
      expect(accountNames()).toEqual(['ann']);
    });

    it('keeps a refused account that was signed in before', async () => {
      session('first', 'ann', 'one');
      platform.accounts.push(account('bob'));

      const signingIn = sessions.signIn('first');
      (await signInNumber(0)).finish(account('bob'));

      expect((await signingIn).success).toBe(false);
      expect(accountNames().sort()).toEqual(['ann', 'bob']);
    });

    it('with another account lets the user pick and keeps the previous one signed in', async () => {
      session('first', 'ann', 'one');

      const signingIn = sessions.signInWithAnotherAccount('first');
      const signIn = await signInNumber(0);
      signIn.finish(account('bob'));

      expect((await signingIn).success).toBe(true);
      expect(signIn.options.selectAccount).toBe(true);
      expect(signIn.options.loginHint).toBeUndefined();
      expect(recordOf('first')).toEqual({
        id: 'first', accountId: 'bob', accountName: 'bob', username: 'bob@example.com', environment: environment('one')
      });
      expect(accountNames().sort()).toEqual(['ann', 'bob']);
    });

    it('is told to the other sessions of the account', async () => {
      session('first', 'ann', 'one');
      session('second', 'ann', 'two');
      session('third', 'bob', 'two');

      const signingIn = sessions.signIn('first');
      (await signInNumber(0)).finish(account('ann'));
      await signingIn;

      expect(platform.events.filter(event => event.startsWith('sign-in completed')))
        .toEqual(['sign-in completed second']);
    });

    it('for an environment adds it to the recent ones, and only a Dataverse one is accepted', async () => {
      const signingIn = sessions.login('first', environment('one'));
      (await signInNumber(0)).finish(account('ann'));

      expect((await signingIn).success).toBe(true);
      expect(platform.recent).toEqual([environment('one')]);
      expect((await sessions.login('first', { ...environment('two'), url: 'https://example.com', apiUrl: 'https://example.com' })).success)
        .toBe(false);
      expect(platform.signIns.length).toBe(1);
    });
  });

  describe('a connect where the environment refuses the second account too', () => {
    async function connectAs(second: string): Promise<boolean> {
      platform.silentToken = async () => ({ success: false, refused: true, accessToken: '' });
      const connecting = sessions.connect('first', environment('two'));
      (await signInNumber(0)).finish(account(second));
      return (await connecting).success;
    }

    it('forgets that account when this attempt signed it in', async () => {
      session('first', 'ann', 'one');

      expect(await connectAs('bob')).toBe(false);

      expect(accountNames()).toEqual(['ann']);
      expect(recordOf('first')).toEqual({ id: 'first', accountId: 'ann', environment: environment('one') });
    });

    it('keeps an account that was signed in before the attempt', async () => {
      session('first', 'ann', 'one');
      platform.accounts.push(account('bob'));

      expect(await connectAs('bob')).toBe(false);

      expect(accountNames().sort()).toEqual(['ann', 'bob']);
    });

    it('keeps the account of a session that had none', async () => {
      expect(await connectAs('bob')).toBe(false);

      expect(accountNames()).toEqual(['bob']);
      expect(recordOf('first')!.accountId).toBe('bob');
    });
  });

  describe('the start of the app', () => {
    const recordIds = () => platform.records.map(record => record.id).sort();

    it('opens the first session when there is none', async () => {
      expect(await sessions.start([])).toEqual([FIRST_SESSION_ID]);
    });

    it('opens the sessions of the saved tabs in their order, then the others, and drops none', async () => {
      session('b', 'bob', 'two');
      session(FIRST_SESSION_ID, 'ann', 'one');

      // 'blank' is a tab without a connection: it has no record
      expect(await sessions.start(['blank', FIRST_SESSION_ID])).toEqual(['blank', FIRST_SESSION_ID, 'b']);

      expect(recordIds()).toEqual(['b', FIRST_SESSION_ID]);
    });

    it('takes no id that is not valid and none twice', async () => {
      expect(await sessions.start(['a b', 5, 'c', 'c'])).toEqual(['c']);
      expect(await sessions.start('c')).toEqual([FIRST_SESSION_ID]);
    });

    it('leaves the sessions of another page alone and takes none of them', async () => {
      session(FIRST_SESSION_ID, 'ann', 'one');
      session('b', 'ann', 'two');

      const opened = await sessions.start([FIRST_SESSION_ID, 'blank'], new Set([FIRST_SESSION_ID, 'blank']));

      expect(opened).toEqual(['b']);
      expect(recordIds()).toEqual(['b', FIRST_SESSION_ID]);
    });

    it('gives a new session id when another page holds every session', async () => {
      session(FIRST_SESSION_ID, 'ann', 'one');

      const [opened] = await sessions.start([], new Set([FIRST_SESSION_ID]));

      expect(opened).not.toBe(FIRST_SESSION_ID);
      expect(isSessionId(opened)).toBe(true);
      expect(recordIds()).toEqual([FIRST_SESSION_ID]);
    });

    it('names the accounts of the records of an earlier version', async () => {
      session('first', 'ann', 'one');

      await sessions.start([]);

      expect(recordOf('first'))
        .toEqual({ id: 'first', accountId: 'ann', accountName: 'ann', username: 'ann@example.com', environment: environment('one') });
    });
  });

  describe('an account that is not signed in any more', () => {
    beforeEach(() => {
      platform.records.push({
        id: 'first', accountId: 'ann', accountName: 'Ann', username: 'ann@example.com', environment: environment('one')
      });
    });

    it('is still named, and a token needs a sign-in', async () => {
      expect(await sessions.activeAccount('first')).toEqual({ homeAccountId: 'ann', name: 'Ann', username: 'ann@example.com' });
      expect(await sessions.getToken('first', environment('one'))).toEqual({ success: false, loginRequired: true });
    });

    it('is the one a sign-in of the session expects', async () => {
      const signingIn = sessions.login('first', environment('one'));
      const signIn = await signInNumber(0);
      signIn.finish(account('bob'));

      expect((await signingIn).error).toBe('You signed in as bob@example.com. This tab needs ann@example.com.');
      expect(signIn.options.loginHint).toBe('ann@example.com');
      expect(accountNames()).toEqual([]);
    });

    it('is expected by a connect to another environment too', async () => {
      const connecting = sessions.connect('first', environment('two'));
      const signIn = await signInNumber(0);
      signIn.finish(account('bob'));

      expect((await connecting).success).toBe(false);
      expect(signIn.options.loginHint).toBe('ann@example.com');
      expect(recordOf('first')!.accountId).toBe('ann');
    });
  });

  it('gives no environment that is not a Dataverse one', async () => {
    platform.records.push({ id: 'first', environment: { ...environment('one'), url: 'https://example.com' } });

    expect(await sessions.activeEnvironment('first')).toBeNull();
  });

  describe('reopening a closed session (PER-293)', () => {
    it('puts its record back', async () => {
      session('first', 'ann', 'one');
      const record = recordOf('first');

      await sessions.close('first');
      await sessions.reopen('first');

      expect(platform.records).toEqual([record!]);
      expect(platform.signIns).toEqual([]);
    });

    it('does not have to wait for the close', async () => {
      session('first', 'ann', 'one');
      session('second', 'bob', 'two');

      await Promise.all([
        sessions.close('first'), sessions.close('second'), sessions.reopen('second'), sessions.reopen('first')
      ]);

      expect(platform.records.map(record => record.id)).toEqual(['second', 'first']);
    });

    it('names the account that signed out meanwhile, and a token needs a sign-in', async () => {
      platform.accounts = [account('ann')];
      for (const id of ['first', 'second']) {
        platform.records.push({
          id, accountId: 'ann', accountName: 'ann', username: 'ann@example.com', environment: environment('one')
        });
      }

      await sessions.close('first');
      await sessions.logout('second');
      await sessions.reopen('first');

      expect(accountNames()).toEqual([]);
      expect(await sessions.activeAccount('first')).toEqual(account('ann'));
      expect(await sessions.activeEnvironment('first')).toEqual(environment('one'));
      expect(await sessions.getToken('first', environment('one'))).toEqual({ success: false, loginRequired: true });
    });

    it('keeps the last 10 closed ones', async () => {
      const ids = Array.from({ length: MAX_CLOSED_TABS + 1 }, (_, index) => `tab-${index}`);
      ids.forEach(id => session(id, 'ann', 'one'));
      for (const id of ids) {
        await sessions.close(id);
      }

      for (const id of ids) {
        await sessions.reopen(id);
      }

      expect(MAX_CLOSED_TABS).toBe(10);
      expect(platform.records.map(record => record.id)).toEqual(ids.slice(1));
    });

    it('changes nothing for an id that is not kept', async () => {
      session('first', 'ann', 'one');
      session('second', 'bob', 'two');
      await sessions.close('first');
      await sessions.reopen('first');
      const records = [...platform.records];

      await sessions.reopen('first');
      await sessions.reopen('unknown');
      await sessions.reopen('a b');

      expect(platform.records).toEqual(records);
      expect(platform.events).toEqual([]);
    });
  });

  describe('copying a session for a new tab (PER-348)', () => {
    it('gives the new session the account and the environment, without a sign-in', async () => {
      session('first', 'ann', 'dev');
      platform.recent = [environment('test'), environment('dev')];

      await sessions.copy('first', 'second');

      expect(await sessions.activeAccount('second')).toEqual(account('ann'));
      expect(await sessions.activeEnvironment('second')).toEqual(environment('dev'));
      expect(platform.recent).toEqual([environment('test'), environment('dev')]);
      expect(platform.events).toEqual([]);
      expect(platform.signIns).toEqual([]);
    });

    it('keeps the account for the source when the copy logs out', async () => {
      session('first', 'ann', 'dev');
      await sessions.copy('first', 'second');

      await sessions.logout('second');

      expect(accountNames()).toEqual(['ann']);
      expect(recordOf('first')).toEqual({ id: 'first', accountId: 'ann', environment: environment('dev') });
    });

    it('copies neither a session without an environment nor over another one', async () => {
      platform.records.push({ id: 'empty' });
      session('first', 'ann', 'dev');
      session('second', 'bob', 'test');

      await expect(sessions.copy('empty', 'third')).rejects.toThrow('This tab is not connected to an environment');
      await expect(sessions.copy('first', 'second')).rejects.toThrow('The new session is already in use');
      await expect(sessions.copy('first', 'a b')).rejects.toThrow('Unknown session');
      expect(recordOf('second')!.accountId).toBe('bob');
      expect(recordOf('third')).toBeUndefined();
    });
  });

  describe('using a signed-in account', () => {
    it('gives it to the session without a sign-in', async () => {
      platform.accounts = [account('ann')];

      expect(await sessions.useAccount('second', 'ann')).toEqual({ success: true, account: account('ann') });

      expect(await sessions.activeAccount('second')).toEqual(account('ann'));
      expect(platform.events).toEqual(['account second ann']);
      expect(platform.signIns).toEqual([]);
    });

    it('fails for an account that is not signed in', async () => {
      expect(await sessions.useAccount('second', 'bob'))
        .toEqual({ success: false, error: 'This account is not signed in' });
      expect(platform.records).toEqual([]);
    });
  });
});

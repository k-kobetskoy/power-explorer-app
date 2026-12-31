/**
 * The rules of the sessions: a session is what one tab is connected to, an account and an environment. Several run
 * at once and may share an account. Run by the main process on the desktop and by the extension page in the browser,
 * which give the storage and the sign-in (`SessionPlatform`), so no Node or Electron imports here.
 */

import { MAX_RECENT_ENVIRONMENTS, withRecentEnvironment } from './auth-policy';
import {
    ConnectResult, FetchFunction, connectFailure, establishConnection, invalidUrlFailure, supersededFailure
} from './connect-environment';
import { dataverseOrigin, toEnvironmentModel } from './dataverse-hosts';
import { DISCOVERY_ORIGIN } from './discovery';
import type { AccountInfo, AuthResponse, EnvironmentModel, TokenResponse } from './types';

/** The session of the first tab when nothing is stored, and of the one that earlier versions kept */
export const FIRST_SESSION_ID = 'first';

export const UNKNOWN_SESSION_ERROR = 'Unknown session';

/** How many closed tabs, and so closed sessions, can be reopened */
export const MAX_CLOSED_TABS = 10;

export type SignedInAccount = AccountInfo & { homeAccountId: string };

/** What is kept of a session. No secrets */
export interface SessionRecord {
    id: string;
    accountId?: string;
    /** The two name the account also while it is not signed in */
    accountName?: string;
    username?: string;
    environment?: EnvironmentModel;
}

const accountFields = ({ homeAccountId, name, username }: SignedInAccount) =>
    ({ accountId: homeAccountId, accountName: name, username });

/** The account as its record remembers it, for one that is not signed in */
const rememberedAccount = ({ accountId, accountName, username }: SessionRecord): SignedInAccount | undefined =>
    accountId ? { homeAccountId: accountId, name: accountName, username } : undefined;

export interface SignInOptions {
    /** The user name the sign-in page fills in */
    loginHint?: string;
    /** The sign-in page lets the user pick the account */
    selectAccount?: boolean;
}

export interface SessionPlatform {
    signedInAccounts(): Promise<SignedInAccount[]>;
    /** Never opens a sign-in page */
    silentToken(accountId: string, resource: string): Promise<TokenResponse>;
    /** Signs an account in and keeps its tokens. Once `signal` is aborted it fails */
    interactiveSignIn(resource: string, options: SignInOptions, signal: AbortSignal): Promise<SignedInAccount>;
    forgetAccount(accountId: string): Promise<void>;

    sessionRecords(): Promise<SessionRecord[]>;
    saveSession(record: SessionRecord): Promise<void>;
    removeSession(sessionId: string): Promise<void>;
    recentEnvironments(): Promise<EnvironmentModel[]>;
    saveRecentEnvironments(environments: EnvironmentModel[]): Promise<void>;

    onAccountChanged(sessionId: string, account: SignedInAccount | null): void;
    onEnvironmentChanged(sessionId: string, environment: EnvironmentModel | null): void;
    onSignInStarted(sessionId: string): void;
    /** Another session signed in the account of this one: its requests that wait for a sign-in can go again */
    onSignInCompleted(sessionId: string): void;

    fetch: FetchFunction;
}

export function isSessionId(value: unknown): value is string {
    return typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(value);
}

/** The records among what was read from the disk */
export function toSessionRecords(value: unknown): SessionRecord[] {
    return Array.isArray(value) ? value.filter(record => isSessionId(record?.id)) : [];
}

/** Earlier versions kept one active account and one active environment: they become the first session */
export function migratedSessions(accountId: unknown, environment: unknown): SessionRecord[] {
    const record: SessionRecord = { id: FIRST_SESSION_ID };
    if (typeof accountId === 'string' && accountId) {
        record.accountId = accountId;
    }
    if (environment && typeof environment === 'object') {
        record.environment = environment as EnvironmentModel;
    }
    return record.accountId || record.environment ? [record] : [];
}

interface RunningSignIn {
    key: string;
    abort: AbortController;
    result: Promise<SignedInAccount>;
}

interface Claim {
    sessionId: string;
    accountId?: string;
}

const nameOf = (account: SignedInAccount) => account.username || account.name || 'another account';

const failure = (error: unknown) =>
    ({ success: false, error: (error as Error)?.message || 'Unknown error during login' });

export class SessionManager {
    // One per session: a new sign-in cancels only the sign-in of its own session
    private readonly signIns = new Map<string, RunningSignIn>();
    // Counts connects and logouts of a session: only its latest connect may change it
    private readonly attempts = new Map<string, number>();
    // Accounts that running operations are about to give their sessions: they are in use already
    private readonly claims = new Set<Claim>();
    // The records of the closed sessions, the last one closed at the end. Never written to the disk
    private readonly closed: SessionRecord[] = [];
    private closingOrReopening: Promise<void> = Promise.resolve();

    constructor(private readonly platform: SessionPlatform) { }

    /**
     * The sessions this page of the app can open as tabs, in order: those of the saved tabs (`tabIds`), then the
     * stored ones without a saved tab. Nothing is dropped. `inUse` names the sessions of other running pages of the
     * app: they are left alone. Never empty.
     */
    async start(tabIds: unknown, inUse: ReadonlySet<string> = new Set()): Promise<string[]> {
        const records = await this.platform.sessionRecords();
        const saved = Array.isArray(tabIds) ? tabIds.filter(isSessionId) : [];
        const ids = [...new Set([...saved, ...records.map(record => record.id)])].filter(id => !inUse.has(id));

        await this.nameAccounts(records.filter(record => ids.includes(record.id)));
        if (ids.length) {
            return ids;
        }
        return [inUse.has(FIRST_SESSION_ID) ? crypto.randomUUID() : FIRST_SESSION_ID];
    }

    /** The account of the session. While it is not signed in, as its record remembers it */
    async activeAccount(sessionId: string): Promise<SignedInAccount | null> {
        const record = await this.record(sessionId);
        return record ? await this.accountOf(record) ?? null : null;
    }

    async activeEnvironment(sessionId: string): Promise<EnvironmentModel | null> {
        return toEnvironmentModel((await this.record(sessionId))?.environment);
    }

    /** A token for the environment of the session, and for no other one. Silent only */
    async getToken(sessionId: string, requested: EnvironmentModel): Promise<TokenResponse> {
        const record = await this.record(sessionId);
        const origin = dataverseOrigin(requested?.apiUrl);
        if (!origin || dataverseOrigin(record?.environment?.apiUrl) !== origin) {
            return { success: false, error: 'This environment is not connected. Connect to it again.' };
        }

        const token = await this.tokenFor(record?.accountId, origin);
        if (token.success && (await this.record(sessionId))?.accountId !== record?.accountId) {
            return { success: false, error: 'The signed-in account changed' };
        }
        return token;
    }

    async discoveryToken(sessionId: string): Promise<TokenResponse> {
        return this.tokenFor((await this.record(sessionId))?.accountId, DISCOVERY_ORIGIN);
    }

    /** Signs the session in again for an environment: the account it has is the one expected */
    async login(sessionId: string, requested: unknown): Promise<AuthResponse> {
        const environment = toEnvironmentModel(requested);
        if (!environment) {
            return { success: false, error: 'This is not a supported Dataverse environment address' };
        }

        const result = await this.signSessionIn(sessionId, environment.apiUrl, false);
        if (result.success) {
            await this.addRecentEnvironment(environment);
        }
        return result;
    }

    /** Signs in without an environment, enough to list the environments. A session with an account expects it */
    signIn(sessionId: string): Promise<AuthResponse> {
        return this.signSessionIn(sessionId, DISCOVERY_ORIGIN, false);
    }

    /** The account the user picks on the sign-in page becomes the account of the session */
    signInWithAnotherAccount(sessionId: string): Promise<AuthResponse> {
        return this.signSessionIn(sessionId, DISCOVERY_ORIGIN, true);
    }

    async useAccount(sessionId: string, accountId: string): Promise<AuthResponse> {
        if (!isSessionId(sessionId)) {
            return { success: false, error: UNKNOWN_SESSION_ERROR };
        }

        const claim = this.claim(sessionId, accountId);
        try {
            const account = await this.signedIn(accountId);
            if (!account) {
                return { success: false, error: 'This account is not signed in' };
            }
            this.cancel(sessionId);
            await this.assignAccount(sessionId, account);
            return { success: true, account };
        } finally {
            this.claims.delete(claim);
        }
    }

    /** The environment becomes the one of the session, and recent, only after it has let the account in */
    async connect(sessionId: string, requested: unknown): Promise<ConnectResult> {
        const environment = toEnvironmentModel(requested);
        if (!environment) {
            return invalidUrlFailure();
        }
        if (!isSessionId(sessionId)) {
            return connectFailure('unknown', UNKNOWN_SESSION_ERROR);
        }

        const attempt = this.nextAttempt(sessionId);
        const claim = this.claim(sessionId);
        try {
            const previous = await this.record(sessionId);
            const previousId = previous?.accountId;
            claim.accountId = previousId;
            let account: SignedInAccount | null = null;
            /** The account that this attempt signed in for the first time */
            let addedId: string | undefined;
            let refused = false;

            const result = await establishConnection(environment.apiUrl, {
                getToken: async () => {
                    const token = await this.tokenFor(claim.accountId, environment.apiUrl);
                    refused = !!token.refused;
                    return token;
                },
                signIn: async () => {
                    // After a refusal another account may be the one that is needed
                    const expected = refused || !previous ? undefined : await this.accountOf(previous);
                    const known = await this.platform.signedInAccounts();
                    account = await this.signInExpecting(claim, environment.apiUrl, expected, refused);
                    if (!known.some(other => other.homeAccountId === claim.accountId)) {
                        addedId = claim.accountId;
                    }
                    return { success: true };
                },
                onSignIn: () => this.platform.onSignInStarted(sessionId),
                fetch: this.platform.fetch
            });

            if (attempt !== this.attempts.get(sessionId)) {
                return supersededFailure();
            }

            const record = await this.record(sessionId);
            if (!result.success) {
                // A session that had no account stays signed in; one that had keeps it
                if (!previousId && account) {
                    await this.assignAccount(sessionId, account);
                } else if (addedId) {
                    await this.forgetIfUnused(addedId, sessionId);
                }
                return result;
            }

            const connected = claim.accountId ? await this.signedIn(claim.accountId) : null;
            await this.platform.saveSession({
                ...record, id: sessionId, accountId: claim.accountId, ...(connected && accountFields(connected)), environment
            });
            await this.addRecentEnvironment(environment);
            if (account) {
                this.platform.onAccountChanged(sessionId, account);
            }
            this.platform.onEnvironmentChanged(sessionId, environment);
            return result;
        } finally {
            this.claims.delete(claim);
        }
    }

    /**
     * Gives a new session the account and the environment of another one. Unlike `useAccount` and `connect` it starts
     * no sign-in and leaves the recent environments as they are.
     */
    async copy(sessionId: string, newSessionId: string): Promise<void> {
        if (!isSessionId(sessionId) || !isSessionId(newSessionId)) {
            throw new Error(UNKNOWN_SESSION_ERROR);
        }
        const source = await this.record(sessionId);
        if (!source?.environment) {
            throw new Error('This tab is not connected to an environment');
        }
        if (await this.record(newSessionId)) {
            throw new Error('The new session is already in use');
        }
        await this.platform.saveSession({ ...source, id: newSessionId });
    }

    /** Ends this session only. The account is forgotten when no other session uses it */
    async logout(sessionId: string): Promise<void> {
        if (!isSessionId(sessionId)) return;

        this.cancel(sessionId);
        const accountId = (await this.record(sessionId))?.accountId;
        await this.platform.removeSession(sessionId);
        if (accountId) {
            await this.forgetIfUnused(accountId, sessionId);
        }
        this.platform.onAccountChanged(sessionId, null);
        this.platform.onEnvironmentChanged(sessionId, null);
    }

    /** Drops the session of a closed tab. This is not a logout: its account stays signed in */
    async close(sessionId: string): Promise<void> {
        if (!isSessionId(sessionId)) return;

        this.cancel(sessionId);
        await this.inOrder(async () => {
            const record = await this.record(sessionId);
            await this.platform.removeSession(sessionId);
            if (record) {
                this.closed.push(record);
                this.closed.splice(0, this.closed.length - MAX_CLOSED_TABS);
            }
        });
    }

    /** Puts back the record of a closed session. Does nothing for one that is not kept */
    async reopen(sessionId: string): Promise<void> {
        await this.inOrder(async () => {
            const index = this.closed.findIndex(record => record.id === sessionId);
            if (index < 0) return;

            await this.platform.saveSession(this.closed[index]);
            this.closed.splice(index, 1);
        });
    }

    // The window does not wait for a close, so a quick reopen must not overtake it
    private inOrder(run: () => Promise<void>): Promise<void> {
        const result = this.closingOrReopening.then(run);
        this.closingOrReopening = result.catch(() => { });
        return result;
    }

    private async record(sessionId: string): Promise<SessionRecord | undefined> {
        return (await this.platform.sessionRecords()).find(record => record.id === sessionId);
    }

    private async signedIn(accountId: string): Promise<SignedInAccount | null> {
        return (await this.platform.signedInAccounts()).find(account => account.homeAccountId === accountId) ?? null;
    }

    private async accountOf(record: SessionRecord): Promise<SignedInAccount | undefined> {
        return record.accountId ? await this.signedIn(record.accountId) ?? rememberedAccount(record) : undefined;
    }

    // Records of an earlier version hold the account id only
    private async nameAccounts(records: SessionRecord[]): Promise<void> {
        const unnamed = records.filter(record => record.accountId && !record.username);
        if (!unnamed.length) return;

        // Without the list the tabs still open: they are named at the next start
        const accounts = await this.platform.signedInAccounts().catch((): SignedInAccount[] => []);
        for (const record of unnamed) {
            const account = accounts.find(other => other.homeAccountId === record.accountId);
            if (account) {
                await this.platform.saveSession({ ...record, ...accountFields(account) });
            }
        }
    }

    private async tokenFor(accountId: string | undefined, resource: string): Promise<TokenResponse> {
        if (!accountId || !await this.signedIn(accountId)) {
            return { success: false, loginRequired: true };
        }
        return this.platform.silentToken(accountId, resource);
    }

    private async signSessionIn(sessionId: string, resource: string, another: boolean): Promise<AuthResponse> {
        if (!isSessionId(sessionId)) {
            return { success: false, error: UNKNOWN_SESSION_ERROR };
        }

        const claim = this.claim(sessionId);
        try {
            const record = another ? undefined : await this.record(sessionId);
            const expected = record ? await this.accountOf(record) : undefined;
            const account = await this.signInExpecting(claim, resource, expected, another);
            await this.assignAccount(sessionId, account);
            return { success: true, account };
        } catch (error) {
            return failure(error);
        } finally {
            this.claims.delete(claim);
        }
    }

    // With an expected account any other one is refused, and not kept when it is new
    private async signInExpecting(
        claim: Claim, resource: string, expected: SignedInAccount | null | undefined, selectAccount: boolean
    ): Promise<SignedInAccount> {
        const known = await this.platform.signedInAccounts();
        const account = await this.interactive(claim, resource, { loginHint: expected?.username, selectAccount });
        // A request that joined a running sign-in has its own claim
        claim.accountId = account.homeAccountId;

        if (expected && account.homeAccountId !== expected.homeAccountId) {
            if (!known.some(other => other.homeAccountId === account.homeAccountId)) {
                await this.forgetIfUnused(account.homeAccountId, claim.sessionId);
            }
            throw new Error(`You signed in as ${nameOf(account)}. This tab needs ${nameOf(expected)}.`);
        }
        return account;
    }

    // A repeated request of a session joins its running sign-in, a different one cancels it first
    private interactive(claim: Claim, resource: string, options: SignInOptions): Promise<SignedInAccount> {
        const { sessionId } = claim;
        const key = `${resource} ${!!options.selectAccount}`;
        const running = this.signIns.get(sessionId);
        if (running?.key === key) {
            return running.result;
        }
        running?.abort.abort(new Error('Sign-in was replaced by a sign-in to another environment'));

        const abort = new AbortController();
        const result: Promise<SignedInAccount> = this.platform.interactiveSignIn(resource, options, abort.signal)
            .then(async account => {
                // At once: a logout of another session must not forget this account now
                claim.accountId = account.homeAccountId;
                for (const other of await this.platform.sessionRecords()) {
                    if (other.id !== sessionId && other.accountId === account.homeAccountId) {
                        this.platform.onSignInCompleted(other.id);
                    }
                }
                return account;
            })
            .finally(() => {
                if (this.signIns.get(sessionId)?.abort === abort) {
                    this.signIns.delete(sessionId);
                }
            });
        this.signIns.set(sessionId, { key, abort, result });
        return result;
    }

    private async assignAccount(sessionId: string, account: SignedInAccount): Promise<void> {
        const record = await this.record(sessionId);
        await this.platform.saveSession({ ...record, id: sessionId, ...accountFields(account) });
        this.platform.onAccountChanged(sessionId, account);
    }

    private async forgetIfUnused(accountId: string, leavingSessionId: string): Promise<void> {
        const records = await this.platform.sessionRecords();
        const usedByOther = [...records.map(record => ({ sessionId: record.id, accountId: record.accountId })), ...this.claims]
            .some(use => use.sessionId !== leavingSessionId && use.accountId === accountId);
        if (!usedByOther) {
            await this.platform.forgetAccount(accountId);
        }
    }

    private async addRecentEnvironment(environment: EnvironmentModel): Promise<void> {
        // An earlier version may have saved the same address in another spelling
        await this.platform.saveRecentEnvironments(withRecentEnvironment(
            await this.platform.recentEnvironments(), environment, MAX_RECENT_ENVIRONMENTS,
            (saved, added) => dataverseOrigin(saved.url) === added.url));
    }

    private claim(sessionId: string, accountId?: string): Claim {
        const claim: Claim = { sessionId, accountId };
        this.claims.add(claim);
        return claim;
    }

    private nextAttempt(sessionId: string): number {
        const attempt = (this.attempts.get(sessionId) ?? 0) + 1;
        this.attempts.set(sessionId, attempt);
        return attempt;
    }

    private cancel(sessionId: string): void {
        this.nextAttempt(sessionId);
        this.signIns.get(sessionId)?.abort.abort(new Error('Sign-in was cancelled'));
    }
}

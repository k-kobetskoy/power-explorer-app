import { BrowserWindow, net } from 'electron';
import { PublicClientApplication, InteractionRequiredAuthError, ServerError, LogLevel, Configuration, AccountInfo } from '@azure/msal-node';
import Store from 'electron-store';
import IpcChannels from '../shared/ipc-channels';
import { openExternalLink } from './external-links';
import { EnvironmentModel, AuthResponse, TokenResponse, EnvironmentsResponse, EnvironmentResponse, GenericResponse } from '../shared/types';
import * as http from 'http';
import { EncryptedCachePlugin } from './token-cache';
import { handleTrusted } from './trusted-ipc';
import { ConnectResult, FetchFunction, connectFailure } from '../shared/connect-environment';
import { DiscoveryResult, discoverEnvironments } from '../shared/discovery';
import {
    SessionManager, SessionPlatform, SessionRecord, SignInOptions, SignedInAccount, migratedSessions, toSessionRecords
} from '../shared/sessions';
import { app } from 'electron';
import type { RendererEvent } from '../shared/bridge';
import { AUTH_SUCCESS_PAGE, AUTH_ERROR_PAGE } from './auth-pages';
import { e2eTokenRefusal, guardFetch } from './e2e-mode';
import { CLIENT_ID, REFUSAL_ERROR_CODES } from '../shared/auth-policy';
import { log, describeError } from './log';

// MSAL error codes for a request that got no usable answer from Microsoft
const NETWORK_ERROR_CODES = ['network_error', 'endpoints_resolution_error', 'openid_config_error'];

interface InteractiveRequest {
    scopes: string[];
    openBrowser: (url: string) => Promise<void>;
    successTemplate?: string;
    errorTemplate?: string;
    authority?: string;
    loginHint?: string;
    prompt?: string;
}

// Runs an IPC handler body; an error comes back as `{ success: false, error }`.
// `fallback` is the text for a thrown value that is not an Error
async function withErrorResponse<T>(fallback: string, run: () => Promise<T>): Promise<T | { success: false; error: string }> {
    try {
        return await run();
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : fallback };
    }
}

// The account as the window may see it: no tokens or claims from MSAL
function toRendererAccount(account: AccountInfo): SignedInAccount & AccountInfo {
    return {
        homeAccountId: account.homeAccountId,
        environment: account.environment,
        tenantId: account.tenantId,
        username: account.username,
        localAccountId: account.localAccountId,
        name: account.name
    };
}

// This module handles Microsoft authentication in Electron
class AuthHandler implements SessionPlatform {
    private mainWindow: BrowserWindow;
    private pca: PublicClientApplication | null;
    private store: Store;
    private authority: string = 'https://login.microsoftonline.com/common';
    private clientId: string = CLIENT_ID;
    private loginTimeoutMs = 5 * 60 * 1000;
    private sessions = new SessionManager(this);
    // Chromium's network stack, so the system proxy settings apply
    readonly fetch: FetchFunction = guardFetch((url, init) => net.fetch(url, init));

    constructor(mainWindow: BrowserWindow) {
        this.mainWindow = mainWindow;
        this.pca = null;
        this.store = new Store({ name: 'power-explorer-settings' });

        this.migrateSettings();
        this.initializeMsal();

        this.registerIpcHandlers();
    }

    // The handler outlives its window: IPC handlers can be registered only once
    setMainWindow(mainWindow: BrowserWindow): void {
        this.mainWindow = mainWindow;
    }

    private sendToRenderer(channel: RendererEvent, ...args: unknown[]): void {
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
            this.mainWindow.webContents.send(channel, ...args);
        }
    }

    initializeMsal() {
        try {
            const cachePlugin = new EncryptedCachePlugin();
            
            const msalConfig: Configuration = {
                auth: {
                    clientId: this.clientId,
                    authority: this.authority
                },
                system: {
                    loggerOptions: {
                        loggerCallback: (level, message, containsPii) => {
                            if (containsPii) return;
                            log.info(`MSAL-${level}`, message);
                        },
                        piiLoggingEnabled: false,
                        logLevel: app.isPackaged ? LogLevel.Error : LogLevel.Warning,
                    },
                },
                cache: {
                    cachePlugin
                }
            };

            this.pca = new PublicClientApplication(msalConfig);
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error initializing MSAL', describeError(error));
        }
    }

    // MSAL setup can fail in the constructor; callers then get a readable error instead of a null dereference
    private requirePca(): PublicClientApplication {
        if (!this.pca) {
            throw new Error('Microsoft sign-in could not be initialized. Restart the app.');
        }
        return this.pca;
    }

    // Versions before the sessions kept one active account and environment. The old keys stay until that account
    // is forgotten: an earlier version, such as a build of another branch on the same profile, still reads them
    private migrateSettings(): void {
        try {
            if (this.store.has('sessions')) return;

            const records = migratedSessions(this.store.get('activeAccountId'), this.store.get('activeEnvironment'));
            if (records.length) {
                this.store.set('sessions', records);
            }
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error migrating the settings', describeError(error));
        }
    }

    registerIpcHandlers() {
        // Handle authentication requests from the renderer process
        handleTrusted(IpcChannels.AUTH_LOGIN, (event, sessionId: string, environmentModel: unknown): Promise<AuthResponse> =>
            withErrorResponse('Unknown error during login', () => this.sessions.login(sessionId, environmentModel)));

        // Signing in an account without an environment, to list the environments it can open
        handleTrusted(IpcChannels.AUTH_SIGN_IN, (event, sessionId: string): Promise<AuthResponse> =>
            withErrorResponse('Unknown error during login', () => this.sessions.signIn(sessionId)));

        handleTrusted(IpcChannels.AUTH_SIGN_IN_ANOTHER, (event, sessionId: string): Promise<AuthResponse> =>
            withErrorResponse('Unknown error during login', () => this.sessions.signInWithAnotherAccount(sessionId)));

        handleTrusted(IpcChannels.AUTH_GET_ACCOUNTS, async (): Promise<SignedInAccount[]> => {
            try {
                return await this.signedInAccounts();
            } catch (error) {
                log.error('AUTH-HANDLER', 'Error getting the accounts', describeError(error));
                return [];
            }
        });

        handleTrusted(IpcChannels.AUTH_USE_ACCOUNT, (event, sessionId: string, accountId: string): Promise<AuthResponse> =>
            withErrorResponse('Unknown error selecting the account', () => this.sessions.useAccount(sessionId, accountId)));

        // The discovery token is requested and used here only: the window gets the list, never the token
        handleTrusted(IpcChannels.ENV_DISCOVER, (event, sessionId: string): Promise<DiscoveryResult> =>
            withErrorResponse('Unknown error loading environments', async () =>
                discoverEnvironments(await this.sessions.discoveryToken(sessionId), this.fetch)));

        // Handle token acquisition. Silent only: signing in is always the user's decision
        handleTrusted(IpcChannels.AUTH_GET_TOKEN, (event, sessionId: string, environmentModel: EnvironmentModel): Promise<TokenResponse> =>
            withErrorResponse('Unknown error getting token', () => this.sessions.getToken(sessionId, environmentModel)));

        // Handle log out requests
        handleTrusted(IpcChannels.AUTH_LOGOUT, (event, sessionId: string): Promise<GenericResponse> =>
            withErrorResponse('Unknown error during logout', async () => {
                await this.sessions.logout(sessionId);
                return { success: true };
            }));

        handleTrusted(IpcChannels.SESSION_CLOSE, (event, sessionId: string): Promise<GenericResponse> =>
            withErrorResponse('Unknown error closing the session', async () => {
                await this.sessions.close(sessionId);
                return { success: true };
            }));

        handleTrusted(IpcChannels.SESSION_REOPEN, (event, sessionId: string): Promise<GenericResponse> =>
            withErrorResponse('Unknown error reopening the session', async () => {
                await this.sessions.reopen(sessionId);
                return { success: true };
            }));

        handleTrusted(IpcChannels.SESSION_COPY, (event, sessionId: string, newSessionId: string): Promise<GenericResponse> =>
            withErrorResponse('Unknown error copying the session', async () => {
                await this.sessions.copy(sessionId, newSessionId);
                return { success: true };
            }));

        // The window asks on every load, a reload included, before it opens its first tab
        handleTrusted(IpcChannels.SESSION_START, (event, tabIds: unknown): Promise<string[]> => this.sessions.start(tabIds));

        // Handle get active account request
        handleTrusted(IpcChannels.AUTH_GET_ACTIVE_ACCOUNT, async (event, sessionId: string): Promise<AccountInfo | null> => {
            try {
                return await this.sessions.activeAccount(sessionId) as AccountInfo | null;
            } catch (error) {
                log.error('AUTH-HANDLER', 'Direct getActiveAccount error', describeError(error));
                return null;
            }
        });

        // Handle get cached environments request
        handleTrusted(IpcChannels.ENV_GET_MODELS, (): Promise<EnvironmentsResponse> =>
            withErrorResponse('Unknown error getting cached environments', async () =>
                ({ success: true, environments: this.getEnvironmentModels() })));

        // Handle delete cached environment request
        handleTrusted(IpcChannels.ENV_DELETE_MODEL, (event, environmentModel: EnvironmentModel): Promise<GenericResponse> =>
            withErrorResponse('Unknown error deleting cached environment', async () => {
                this.deleteEnvironmentModel(environmentModel);
                return { success: true };
            }));

        handleTrusted(IpcChannels.ENV_SET_ACTIVE, async (event, sessionId: string, environmentModel: unknown): Promise<ConnectResult> => {
            try {
                return await this.sessions.connect(sessionId, environmentModel);
            } catch (error) {
                log.error('AUTH-HANDLER', 'Error setting active environment', describeError(error));
                return connectFailure('unknown', 'Could not connect to the environment.', (error as Error)?.message);
            }
        });

        handleTrusted(IpcChannels.ENV_GET_ACTIVE, (event, sessionId: string): Promise<EnvironmentResponse> =>
            withErrorResponse('Unknown error getting active environment', async () =>
                ({ success: true, environment: await this.sessions.activeEnvironment(sessionId) })));
    }

    interactiveSignIn(resource: string, options: SignInOptions, signal: AbortSignal): Promise<SignedInAccount> {
        const refusal = e2eTokenRefusal(resource);
        if (refusal) {
            return Promise.reject(new Error(refusal));
        }

        let abort: (reason: Error) => void = () => { };
        let abortReason: Error | null = null;
        let signInUrl: string | null = null;
        const aborted = new Promise<never>((_, reject) => {
            abort = (reason: Error) => {
                if (abortReason) return;
                abortReason = reason;
                reject(reason);
                this.stopLoopbackListener(signInUrl);
            };
        });
        const onBrowserUrl = (url: string) => {
            // Aborted before MSAL got as far as the browser: make it fail and close its listener
            if (abortReason) throw abortReason;
            signInUrl = url;
        };
        const onAbort = () => abort(signal.reason);
        signal.addEventListener('abort', onAbort);

        const timeoutId = setTimeout(() => abort(new Error('Authentication timed out')), this.loginTimeoutMs);
        return Promise.race([this.runInteractiveLogin(resource, options, onBrowserUrl), aborted])
            .finally(() => {
                clearTimeout(timeoutId);
                signal.removeEventListener('abort', onAbort);
            });
    }

    // MSAL's loopback listener has no timeout and cannot be cancelled from outside.
    // Posting an error response to it makes acquireTokenInteractive fail and close it.
    private stopLoopbackListener(signInUrl: string | null): void {
        if (!signInUrl) return;

        try {
            const url = new URL(signInUrl);
            const redirectUri = new URL(url.searchParams.get('redirect_uri') ?? '');
            const body = new URLSearchParams({ error: 'access_denied', state: url.searchParams.get('state') ?? '' }).toString();
            const request = http.request({
                host: '127.0.0.1',
                port: redirectUri.port,
                path: '/',
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }
            }, response => response.resume());
            request.on('error', () => { /* the listener is already closed */ });
            request.end(body);
        } catch (error) {
            log.warn('AUTH-HANDLER', 'Could not close the sign-in listener', describeError(error));
        }
    }

    private async runInteractiveLogin(
        resource: string,
        { loginHint, selectAccount }: SignInOptions,
        onBrowserUrl: (url: string) => void
    ): Promise<SignedInAccount> {
        const scopes = [`${resource}/user_impersonation`];

        try {
            log.info('AUTH-HANDLER', 'Starting login process with interactive token acquisition');

            // Browser open function
            const openBrowser = async (url: string) => {
                onBrowserUrl(url);
                log.info('AUTH-HANDLER: LOGIN', 'Opening browser for sign-in');
                if (!await openExternalLink(url)) {
                    throw new Error('Could not open the sign-in page');
                }
            };

            // Start the login process
            const interactiveRequest: InteractiveRequest = {
                scopes: scopes,
                openBrowser: openBrowser,
                authority: this.authority,
                successTemplate: AUTH_SUCCESS_PAGE,
                errorTemplate: AUTH_ERROR_PAGE,
                ...(loginHint && { loginHint }),
                ...(selectAccount && { prompt: 'select_account' })
            };

            const response = await this.requirePca().acquireTokenInteractive(interactiveRequest);
            if (!response.account?.homeAccountId) {
                throw new Error('Microsoft did not say which account signed in');
            }
            return toRendererAccount(response.account);
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error during interactive login', describeError(error));
            throw error;
        }
    }

    // Never opens the browser. `refused` marks an answer where Microsoft declined this account,
    // which a sign-in may fix; network failures and outages are plain errors
    async silentToken(accountId: string, resource: string): Promise<TokenResponse> {
        const refusal = e2eTokenRefusal(resource);
        if (refusal) {
            return { success: false, error: refusal };
        }

        let pca: PublicClientApplication;
        try {
            pca = this.requirePca();
        } catch (error) {
            return { success: false, error: (error as Error).message };
        }

        const account = await this.cachedAccount(accountId);
        if (!account) {
            return { success: false, loginRequired: true };
        }

        try {
            const response = await pca.acquireTokenSilent({
                account,
                scopes: [`${resource}/user_impersonation`],
                authority: this.authority
            });
            log.info('AUTH-HANDLER: GET-TOKEN', 'Acquired token silently');
            return { success: true, accessToken: response.accessToken };
        } catch (error) {
            const errorCode: string = (error as { errorCode?: string })?.errorCode ?? '';
            if (error instanceof InteractionRequiredAuthError || errorCode === 'invalid_grant') {
                return { success: false, loginRequired: true };
            }
            log.warn('AUTH-HANDLER: GET-TOKEN', 'Silent token request failed', describeError(error));

            if (NETWORK_ERROR_CODES.includes(errorCode)) {
                return { success: false, error: 'Could not get an access token. Check your network connection.' };
            }
            if (error instanceof ServerError && REFUSAL_ERROR_CODES.includes(errorCode)) {
                return { success: false, refused: true, error: `Microsoft refused to issue a token for this environment (${errorCode}).` };
            }
            return { success: false, error: `Could not get an access token (${errorCode || 'unknown error'}).` };
        }
    }

    private async cachedAccount(accountId: string): Promise<AccountInfo | null> {
        const accounts = await this.requirePca().getTokenCache().getAllAccounts();
        return accounts.find(account => account.homeAccountId === accountId) ?? null;
    }

    async signedInAccounts(): Promise<SignedInAccount[]> {
        return (await this.requirePca().getTokenCache().getAllAccounts()).map(toRendererAccount);
    }

    async forgetAccount(accountId: string): Promise<void> {
        const account = await this.cachedAccount(accountId);
        if (account) {
            await this.requirePca().getTokenCache().removeAccount(account);
        }
        // The keys of the earlier versions, see migrateSettings
        if (this.store.get('activeAccountId') === accountId) {
            this.store.delete('activeAccountId');
            this.store.delete('activeEnvironment');
        }
    }

    async sessionRecords(): Promise<SessionRecord[]> {
        return toSessionRecords(this.store.get('sessions', []));
    }

    async saveSession(record: SessionRecord): Promise<void> {
        const records = toSessionRecords(this.store.get('sessions', []));
        const index = records.findIndex(saved => saved.id === record.id);
        records.splice(index < 0 ? records.length : index, 1, record);
        this.store.set('sessions', records);
    }

    async removeSession(sessionId: string): Promise<void> {
        const records = toSessionRecords(this.store.get('sessions', []));
        this.store.set('sessions', records.filter(record => record.id !== sessionId));
    }

    async recentEnvironments(): Promise<EnvironmentModel[]> {
        return this.getEnvironmentModels();
    }

    async saveRecentEnvironments(environments: EnvironmentModel[]): Promise<void> {
        try {
            this.store.set('environmentModels', environments);
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error saving environment model', describeError(error));
        }
    }

    onAccountChanged(sessionId: string, account: SignedInAccount | null): void {
        this.sendToRenderer('account-changed', sessionId, account);
    }

    onEnvironmentChanged(sessionId: string, environment: EnvironmentModel | null): void {
        this.sendToRenderer('environment-changed', sessionId, environment);
    }

    onSignInStarted(sessionId: string): void {
        this.sendToRenderer('sign-in-started', sessionId);
    }

    onSignInCompleted(sessionId: string): void {
        this.sendToRenderer('sign-in-completed', sessionId);
    }

    private getEnvironmentModels(): EnvironmentModel[] {
        try {
            return this.store.get('environmentModels', []) as EnvironmentModel[];
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error getting environment models', describeError(error));
            return [];
        }
    }

    // Recent is a shared list: a session that is connected to the environment stays connected
    private deleteEnvironmentModel(environmentModel: EnvironmentModel): void {
        if (!environmentModel) return;

        try {
            this.store.set('environmentModels',
                this.getEnvironmentModels().filter(env => env.url !== environmentModel.url));
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error deleting environment model', describeError(error));
        }
    }
}

export default AuthHandler;

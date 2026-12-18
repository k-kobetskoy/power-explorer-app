import { BrowserWindow, net } from 'electron';
import { PublicClientApplication, InteractionRequiredAuthError, ServerError, LogLevel, AuthenticationResult, Configuration, AccountInfo } from '@azure/msal-node';
import Store from 'electron-store';
import IpcChannels from '../shared/ipc-channels';
import { openExternalLink } from './external-links';
import { EnvironmentModel, AuthResponse, TokenResponse, EnvironmentsResponse, EnvironmentResponse, GenericResponse } from '../shared/types';
import * as http from 'http';
import { EncryptedCachePlugin } from './token-cache';
import { handleTrusted } from './trusted-ipc';
import { dataverseOrigin, toEnvironmentModel } from '../shared/dataverse-hosts';
import { ConnectResult, FetchFunction, connectFailure, establishConnection, invalidUrlFailure, supersededFailure } from '../shared/connect-environment';
import { DISCOVERY_ORIGIN, DiscoveryResult, discoverEnvironments } from '../shared/discovery';
import { app } from 'electron';
import type { RendererEvent } from '../shared/bridge';
import { AUTH_SUCCESS_PAGE, AUTH_ERROR_PAGE } from './auth-pages';
import { e2eTokenRefusal, guardFetch } from './e2e-mode';
import { CLIENT_ID, INVALID_ENVIRONMENT_ERROR, REFUSAL_ERROR_CODES, MAX_RECENT_ENVIRONMENTS, withRecentEnvironment } from '../shared/auth-policy';
import { log, describeError } from './log';

// MSAL error codes for a request that got no usable answer from Microsoft
const NETWORK_ERROR_CODES = ['network_error', 'endpoints_resolution_error', 'openid_config_error'];

interface InteractiveRequest {
    scopes: string[];
    openBrowser: (url: string) => Promise<void>;
    successTemplate?: string;
    errorTemplate?: string;
    authority?: string;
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
function toRendererAccount(account: AccountInfo): AccountInfo {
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
class AuthHandler {
    private mainWindow: BrowserWindow;
    private pca: PublicClientApplication | null;
    private store: Store;
    private authority: string = 'https://login.microsoftonline.com/common';
    private clientId: string = CLIENT_ID;
    private loginTimeoutMs = 5 * 60 * 1000;
    // The only interactive sign-in that may be running at a time
    private activeLogin: {
        resource: string;
        result: Promise<AuthenticationResult>;
        abort: (reason: Error) => void;
    } | null = null;
    // Counts connects and logouts: only the latest connect may change the active environment
    private connectAttempt = 0;
    // Chromium's network stack, so the system proxy settings apply
    private fetch: FetchFunction = guardFetch((url, init) => net.fetch(url, init));

    constructor(mainWindow: BrowserWindow) {
        this.mainWindow = mainWindow;
        this.pca = null;
        this.store = new Store({ name: 'power-explorer-settings' });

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

    registerIpcHandlers() {
        // Handle authentication requests from the renderer process
        handleTrusted(IpcChannels.AUTH_LOGIN, (event, requested: unknown): Promise<AuthResponse> =>
            withErrorResponse('Unknown error during login', async () => {
                const environmentModel = toEnvironmentModel(requested);
                if (!environmentModel) {
                    return { success: false, error: INVALID_ENVIRONMENT_ERROR };
                }

                const result = await this.login(environmentModel.apiUrl);

                // Save the environment model with auth config
                this.updateStoredEnvironments(environmentModel);

                // Make sure to save the account immediately
                this.storeActiveAccount(result.account);

                return { success: true, account: result.account ? toRendererAccount(result.account) : null };
            }));

        // Signing in an account without an environment, to list the environments it can open
        handleTrusted(IpcChannels.AUTH_SIGN_IN, (): Promise<AuthResponse> =>
            withErrorResponse('Unknown error during login', async () => {
                const result = await this.login(DISCOVERY_ORIGIN);
                return { success: true, account: result.account ? toRendererAccount(result.account) : null };
            }));

        // The discovery token is requested and used here only: the window gets the list, never the token
        handleTrusted(IpcChannels.ENV_DISCOVER, (): Promise<DiscoveryResult> =>
            withErrorResponse('Unknown error loading environments', async () =>
                discoverEnvironments(await this.acquireTokenSilently(DISCOVERY_ORIGIN), this.fetch)));

        // Handle token acquisition. Silent only: signing in is always the user's decision
        handleTrusted(IpcChannels.AUTH_GET_TOKEN, (event, environmentModel: EnvironmentModel): Promise<TokenResponse> =>
            withErrorResponse('Unknown error getting token', () => this.getToken(environmentModel)));

        // Handle log out requests
        handleTrusted(IpcChannels.AUTH_LOGOUT, (): Promise<GenericResponse> =>
            withErrorResponse('Unknown error during logout', async () => {
                await this.logout();
                return { success: true };
            }));

        // Handle get active account request
        handleTrusted(IpcChannels.AUTH_GET_ACTIVE_ACCOUNT, async (): Promise<AccountInfo | null> => {
            try {
                const account = await this.getActiveAccount();
                return account;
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

        handleTrusted(IpcChannels.ENV_SET_ACTIVE, async (event, requested: unknown): Promise<ConnectResult> => {
            try {
                const environmentModel = toEnvironmentModel(requested);
                if (!environmentModel) {
                    return invalidUrlFailure();
                }

                return await this.setActiveEnvironment(environmentModel);
            } catch (error) {
                log.error('AUTH-HANDLER', 'Error setting active environment', describeError(error));
                return connectFailure('unknown', 'Could not connect to the environment.', (error as Error)?.message);
            }
        });

        handleTrusted(IpcChannels.ENV_GET_ACTIVE, (): Promise<EnvironmentResponse> =>
            withErrorResponse('Unknown error getting active environment', async () =>
                ({ success: true, environment: this.getActiveEnvironment() })));
    }

    // A repeated request for the same resource (an environment, or discovery) joins the running sign-in;
    // a request for another one aborts it first
    login(resource: string): Promise<AuthenticationResult> {
        const refusal = e2eTokenRefusal(resource);
        if (refusal) {
            return Promise.reject(new Error(refusal));
        }

        if (this.activeLogin) {
            if (this.activeLogin.resource === resource) {
                return this.activeLogin.result;
            }
            this.activeLogin.abort(new Error('Sign-in was replaced by a sign-in to another environment'));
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

        const timeoutId = setTimeout(() => abort(new Error('Authentication timed out')), this.loginTimeoutMs);
        const result: Promise<AuthenticationResult> = Promise.race([this.runInteractiveLogin(resource, onBrowserUrl, () => abortReason), aborted])
            .finally(() => {
                clearTimeout(timeoutId);
                if (this.activeLogin === attempt) {
                    this.activeLogin = null;
                }
            });
        const attempt = { resource, abort, result };
        this.activeLogin = attempt;

        return result;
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
        onBrowserUrl: (url: string) => void,
        getAbortReason: () => Error | null
    ): Promise<AuthenticationResult> {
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
                errorTemplate: AUTH_ERROR_PAGE
            };

            const response = await this.requirePca().acquireTokenInteractive(interactiveRequest);

            // A response that arrives after the abort must not change the stored state
            if (!getAbortReason()) {
                this.storeActiveAccount(response.account);
            }

            return response;
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error during interactive login', describeError(error));
            throw error;
        }
    }

    // Tokens are handed out for saved environments only, and the scope comes from the saved model:
    // what the window sends just picks one of them
    async getToken(requested: EnvironmentModel): Promise<TokenResponse> {
        const environmentModel = this.findStoredEnvironment(requested);
        if (!environmentModel) {
            return { success: false, error: 'This environment is not saved. Connect to it again.' };
        }
        return this.acquireTokenSilently(environmentModel.apiUrl);
    }

    // The active environment counts too: it may be missing from the capped list of recent ones.
    // Stored models are checked and normalized again, earlier versions saved them as typed
    private findStoredEnvironment(requested: EnvironmentModel): EnvironmentModel | null {
        const origin = dataverseOrigin(requested?.apiUrl);
        if (!origin) return null;

        const stored = [...this.getEnvironmentModels(), this.getActiveEnvironment()]
            .find(model => dataverseOrigin(model?.apiUrl) === origin);
        return stored ? { ...stored, apiUrl: origin } : null;
    }

    // Never opens the browser. `refused` marks an answer where Microsoft declined this account,
    // which a sign-in may fix; network failures and outages are plain errors
    private async acquireTokenSilently(resource: string): Promise<TokenResponse> {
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

        const activeAccount = await this.getActiveAccount();
        if (!activeAccount) {
            return { success: false, loginRequired: true };
        }

        try {
            const response = await pca.acquireTokenSilent({
                account: activeAccount,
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

    async logout(): Promise<void> {
        this.connectAttempt++;
        const activeAccount = await this.getActiveAccount();
        if (activeAccount) {
            await this.requirePca().getTokenCache().removeAccount(activeAccount);
            this.removeActiveAccount();
            this.removeActiveEnvironment();
        }
    }

    // Environment model methods
    updateStoredEnvironments(environmentModel: EnvironmentModel): void {
        if (!environmentModel || !environmentModel.url) return;

        try {
            // An earlier version may have saved the same address in another spelling
            const models = withRecentEnvironment(
                this.getEnvironmentModels(), environmentModel, MAX_RECENT_ENVIRONMENTS,
                (saved, added) => dataverseOrigin(saved.url) === added.url);

            this.store.set('environmentModels', models);
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error saving environment model', describeError(error));
        }
    }

    getEnvironmentModels(): EnvironmentModel[] {
        try {
            return this.store.get('environmentModels', []) as EnvironmentModel[];
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error getting environment models', describeError(error));
            return [];
        }
    }

    deleteEnvironmentModel(environmentModel: EnvironmentModel): void {
        if (!environmentModel) return;

        try {
            // Get existing models with explicit type cast
            const models = this.getEnvironmentModels();

            // Remove model with matching URL
            const updatedModels = models.filter(env => env.url !== environmentModel.url);

            // Save updated models
            this.store.set('environmentModels', updatedModels);

            // If active environment was deleted, set active to null
            const activeEnv = this.getActiveEnvironment();
            if (activeEnv && activeEnv.url === environmentModel.url) {
                this.store.delete('activeEnvironment');
            }
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error deleting environment model', describeError(error));
        }
    }

    async getActiveAccount(): Promise<AccountInfo | null> {
        try {
            // First try to get the active account ID from store
            const activeAccountId = this.store.get('activeAccountId', null) as string;
            
            if (!activeAccountId || !this.pca) {
                return null;
            }
            
            // Use the MSAL token cache to get all accounts
            const accounts = await this.pca.getTokenCache().getAllAccounts();
            
            // Find the account that matches the stored ID
            const msalAccount = accounts.find(account => account.homeAccountId === activeAccountId) || null;
            
            return msalAccount ? toRendererAccount(msalAccount) : null;
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error getting active account from cache', describeError(error));
            return null;
        }
    }

    storeActiveAccount(account: AccountInfo | null): void {
        try {
            if (!account || !account.homeAccountId) {
                log.error('AUTH-HANDLER: SET-ACTIVE-ACCOUNT', 'Invalid account');
                return;
            }
            
            // Store just the account ID instead of the full object
            this.store.set('activeAccountId', account.homeAccountId);
            
            // Emit account changed event to renderer process
            this.sendToRenderer('account-changed', toRendererAccount(account));
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error setting active account', describeError(error));
        }
    }

    removeActiveAccount(): void {
        try {
            this.store.delete('activeAccountId');
            // Emit account changed event with null to renderer process
            this.sendToRenderer('account-changed', null);
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error removing active account', describeError(error));
        }
    }

    // The environment becomes active, and saved, only after it has let the account in
    async setActiveEnvironment(environmentModel: EnvironmentModel): Promise<ConnectResult> {
        const attempt = ++this.connectAttempt;
        const previousAccountId = this.store.get('activeAccountId', null) as string;

        // Not necessarily saved yet; the IPC handler has validated it
        const result = await establishConnection(environmentModel.apiUrl, {
            getToken: () => this.acquireTokenSilently(environmentModel.apiUrl),
            signIn: async () => {
                await this.login(environmentModel.apiUrl);
                return { success: true };
            },
            onSignIn: () => this.sendToRenderer('sign-in-started'),
            fetch: this.fetch
        });

        if (attempt !== this.connectAttempt) {
            return supersededFailure();
        }
        if (!result.success) {
            await this.restoreActiveAccount(previousAccountId);
            return result;
        }

        this.updateStoredEnvironments(environmentModel);
        this.store.set('activeEnvironment', environmentModel);
        this.sendToRenderer('environment-changed', environmentModel);
        return result;
    }

    // A failed connect may have signed in another account: the environment that stays active needs its own
    private async restoreActiveAccount(accountId: string | null): Promise<void> {
        if (!accountId || !this.pca || this.store.get('activeAccountId', null) === accountId) return;

        const account = (await this.pca.getTokenCache().getAllAccounts()).find(cached => cached.homeAccountId === accountId);
        if (account) {
            this.storeActiveAccount(account);
        }
    }

    removeActiveEnvironment(): void {
        try {
            this.store.delete('activeEnvironment');
            // Emit environment changed event with null to renderer process
            this.sendToRenderer('environment-changed', null);
        } catch (error) {
            log.error('AUTH-HANDLER', 'Error removing active environment', describeError(error));
        }
    }

    getActiveEnvironment(): EnvironmentModel | null {
        try {
            return this.store.get('activeEnvironment', null) as EnvironmentModel;
        } catch (error) {
            return null;
        }
    }
}

export default AuthHandler; 
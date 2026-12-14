"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const msal_node_1 = require("@azure/msal-node");
const electron_store_1 = __importDefault(require("electron-store"));
const ipc_channels_1 = __importDefault(require("./ipc-channels"));
const external_links_1 = require("./external-links");
const http = __importStar(require("http"));
const token_cache_1 = require("./token-cache");
const trusted_ipc_1 = require("./trusted-ipc");
const dataverse_hosts_1 = require("./dataverse-hosts");
const electron_1 = require("electron");
// Custom protocol for deep linking
const APP_PROTOCOL = 'powerexplorer';
const DEEP_LINK_URL = `${APP_PROTOCOL}://auth`;
// MSAL error codes for a request that got no usable answer from Microsoft
const NETWORK_ERROR_CODES = ['network_error', 'endpoints_resolution_error', 'openid_config_error'];
const INVALID_ENVIRONMENT_ERROR = 'This is not a supported Dataverse environment address';
// OAuth codes by which Microsoft declines this account or application. A list of what counts, not of
// what does not: after an outage or throttling MSAL replays the failure with an empty or numeric code
const REFUSAL_ERROR_CODES = ['invalid_resource', 'invalid_client', 'unauthorized_client', 'invalid_scope', 'invalid_request', 'access_denied'];
// This module handles Microsoft authentication in Electron
class AuthHandler {
    constructor(mainWindow) {
        this.authority = 'https://login.microsoftonline.com/common';
        this.clientId = '51f81489-12ee-4a9e-aaae-a2591f45987d';
        this.redirectUri = 'http://localhost';
        this.loginTimeoutMs = 5 * 60 * 1000;
        // The only interactive sign-in that may be running at a time
        this.activeLogin = null;
        this.mainWindow = mainWindow;
        this.pca = null;
        this.store = new electron_store_1.default({ name: 'power-explorer-settings' });
        this.initializeMsal();
        this.registerIpcHandlers();
    }
    // The handler outlives its window: IPC handlers can be registered only once
    setMainWindow(mainWindow) {
        this.mainWindow = mainWindow;
    }
    sendToRenderer(channel, ...args) {
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
            this.mainWindow.webContents.send(channel, ...args);
        }
    }
    initializeMsal() {
        try {
            const cachePlugin = new token_cache_1.EncryptedCachePlugin();
            const msalConfig = {
                auth: {
                    clientId: this.clientId,
                    authority: this.authority
                },
                system: {
                    loggerOptions: {
                        loggerCallback: (level, message, containsPii) => {
                            if (containsPii)
                                return;
                            console.log(`[MSAL-${level}] ${message}`);
                        },
                        piiLoggingEnabled: false,
                        logLevel: electron_1.app.isPackaged ? msal_node_1.LogLevel.Error : msal_node_1.LogLevel.Warning,
                    },
                },
                cache: {
                    cachePlugin
                }
            };
            this.pca = new msal_node_1.PublicClientApplication(msalConfig);
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error initializing MSAL:', error);
        }
    }
    registerIpcHandlers() {
        // Handle authentication requests from the renderer process
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.AUTH_LOGIN, async (event, requested) => {
            try {
                const environmentModel = (0, dataverse_hosts_1.toEnvironmentModel)(requested);
                if (!environmentModel) {
                    return { success: false, error: INVALID_ENVIRONMENT_ERROR };
                }
                const result = await this.login(environmentModel);
                // Save the environment model with auth config
                this.updateStoredEnvironments(environmentModel);
                // Make sure to save the account immediately
                this.storeActiveAccount(result.account);
                return { success: true, account: result.account };
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Unknown error during login';
                return { success: false, error: errorMessage };
            }
        });
        // Handle token acquisition. Silent only: signing in is always the user's decision
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.AUTH_GET_TOKEN, async (event, environmentModel) => {
            try {
                return await this.getToken(environmentModel);
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Unknown error getting token';
                return { success: false, error: errorMessage };
            }
        });
        // Handle log out requests
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.AUTH_LOGOUT, async () => {
            try {
                await this.logout();
                return { success: true };
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Unknown error during logout';
                return { success: false, error: errorMessage };
            }
        });
        // Handle get active account request
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.AUTH_GET_ACTIVE_ACCOUNT, async () => {
            try {
                const account = await this.getActiveAccount();
                return account;
            }
            catch (error) {
                console.error('[AUTH-HANDLER] Direct getActiveAccount error:', error);
                return null;
            }
        });
        // Handle get cached environments request
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.ENV_GET_MODELS, async () => {
            try {
                const environments = this.getEnvironmentModels();
                return { success: true, environments };
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Unknown error getting cached environments';
                return { success: false, error: errorMessage };
            }
        });
        // Handle delete cached environment request
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.ENV_DELETE_MODEL, async (event, environmentModel) => {
            try {
                this.deleteEnvironmentModel(environmentModel);
                return { success: true };
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Unknown error deleting cached environment';
                return { success: false, error: errorMessage };
            }
        });
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.ENV_SET_ACTIVE, async (event, requested) => {
            try {
                const environmentModel = (0, dataverse_hosts_1.toEnvironmentModel)(requested);
                if (!environmentModel) {
                    return { success: false, error: INVALID_ENVIRONMENT_ERROR };
                }
                const result = await this.setActiveEnvironment(environmentModel);
                return { success: result };
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Unknown error setting active environment';
                return { success: false, error: errorMessage };
            }
        });
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.ENV_GET_ACTIVE, async () => {
            try {
                const activeEnv = this.getActiveEnvironment();
                return { success: true, environment: activeEnv };
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Unknown error getting active environment';
                return { success: false, error: errorMessage };
            }
        });
        // Add new handler for auth redirect from renderer
        (0, trusted_ipc_1.handleTrusted)(ipc_channels_1.default.AUTH_HANDLE_REDIRECT, async (event, params) => {
            try {
                await this.handleAuthRedirect(params);
                return { success: true };
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Unknown error handling redirect';
                return { success: false, error: errorMessage };
            }
        });
    }
    // Handle auth redirect when returning from browser
    async handleAuthRedirect(params) {
        console.log('[AUTH-HANDLER] Handling auth deep link or redirect');
        // Focus the main window - ensure it's visible and brought to front
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
            if (this.mainWindow.isMinimized()) {
                this.mainWindow.restore();
            }
            this.mainWindow.focus();
            this.mainWindow.moveTop(); // Ensure window is on top of others
            // Send notification to the renderer
            this.sendToRenderer('app-returned-from-auth');
        }
    }
    // A repeated request for the same environment joins the running sign-in;
    // a request for another environment aborts it first
    login(environmentModel) {
        if (this.activeLogin) {
            if (this.activeLogin.environmentModel.apiUrl === environmentModel.apiUrl) {
                return this.activeLogin.result;
            }
            this.activeLogin.abort(new Error('Sign-in was replaced by a sign-in to another environment'));
        }
        let abort;
        let abortReason = null;
        let signInUrl = null;
        const aborted = new Promise((_, reject) => {
            abort = (reason) => {
                if (abortReason)
                    return;
                abortReason = reason;
                reject(reason);
                this.stopLoopbackListener(signInUrl);
            };
        });
        const onBrowserUrl = (url) => {
            // Aborted before MSAL got as far as the browser: make it fail and close its listener
            if (abortReason)
                throw abortReason;
            signInUrl = url;
        };
        const timeoutId = setTimeout(() => abort(new Error('Authentication timed out')), this.loginTimeoutMs);
        const attempt = { environmentModel: { ...environmentModel }, abort, result: null };
        this.activeLogin = attempt;
        attempt.result = Promise.race([this.runInteractiveLogin(environmentModel, onBrowserUrl, () => abortReason), aborted])
            .finally(() => {
            clearTimeout(timeoutId);
            if (this.activeLogin === attempt) {
                this.activeLogin = null;
            }
        });
        return attempt.result;
    }
    // MSAL's loopback listener has no timeout and cannot be cancelled from outside.
    // Answering it with an error redirect makes acquireTokenInteractive fail and close it.
    stopLoopbackListener(signInUrl) {
        if (!signInUrl)
            return;
        try {
            const redirectUri = new URL(new URL(signInUrl).searchParams.get('redirect_uri'));
            http.get({ host: '127.0.0.1', port: redirectUri.port, path: '/?error=access_denied' }, response => response.resume())
                .on('error', () => { });
        }
        catch (error) {
            console.warn('[AUTH-HANDLER] Could not close the sign-in listener:', error?.name);
        }
    }
    async runInteractiveLogin(environmentModel, onBrowserUrl, getAbortReason) {
        const scopes = [`${environmentModel.apiUrl}/user_impersonation`];
        try {
            console.log('[AUTH-HANDLER] Starting login process with interactive token acquisition');
            // Create HTML templates for success and error pages with a button to go back to the app
            const successTemplate = `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Authentication Complete</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              height: 100vh;
              margin: 0;
              background-color: #f0f0f0;
            }
            .container {
              text-align: center;
              padding: 2rem;
              max-width: 450px;
            }
            h2 {
              color: #414141;
              margin-bottom: 1rem;
            }            
          </style>
        </head>
        <body>
          <div class="container">
            <h2>Authentication Complete</h2>
          </div>
          
          <script>
            // Automatically redirect to the app after a short delay
            setTimeout(() => {
              window.location.href = "${DEEP_LINK_URL}";
            }, 500); 
          </script>
        </body>
        </html>
      `;
            const errorTemplate = `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Authentication Failed</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              height: 100vh;
              margin: 0;
              background-color: #f0f0f0;
            }
            .container {
              text-align: center;
              padding: 2rem;
              max-width: 450px;
            }
            h2 {
              color: #d83b01;
              margin-bottom: 1rem;
            }
            p {
              margin-bottom: 1.5rem;
              color: #333;
              line-height: 1.5;
            }
            .error-details {
              font-size: 0.9rem;
              color: #666;
              margin-bottom: 1.5rem;
              padding: 10px;
              background-color: #f8f8f8;
              border-radius: 4px;
              border-left: 3px solid #d83b01;
              text-align: left;
              word-break: break-word;
            }
          </style>
        </head>
        <body>
          <div class="container">
            <h2>Authentication Failed</h2>
            <p>There was a problem with the authentication process.</p>
            <div class="error-details" id="errorDetails"></div>
          </div>
          
          <script>
            // Get error from URL if available
            const urlParams = new URLSearchParams(window.location.search);
            const error = urlParams.get('error');
            const errorDesc = urlParams.get('error_description');
            if (error || errorDesc) {
              document.getElementById('errorDetails').textContent = errorDesc || error;
            } else {
              document.getElementById('errorDetails').style.display = 'none';
            }
            
            // Automatically redirect to the app after a short delay
            setTimeout(() => {
              window.location.href = "${DEEP_LINK_URL}";
            }, 500);
          </script>
        </body>
        </html>
      `;
            // Browser open function
            const openBrowser = async (url) => {
                onBrowserUrl(url);
                console.log('[AUTH-HANDLER: LOGIN] Opening browser for sign-in');
                if (!await (0, external_links_1.openExternalLink)(url)) {
                    throw new Error('Could not open the sign-in page');
                }
            };
            // Start the login process
            const interactiveRequest = {
                scopes: scopes,
                openBrowser: openBrowser,
                redirectUri: this.redirectUri,
                authority: this.authority,
                successTemplate: successTemplate,
                errorTemplate: errorTemplate
            };
            const response = await this.pca.acquireTokenInteractive(interactiveRequest);
            // A response that arrives after the abort must not change the stored state
            if (!getAbortReason()) {
                this.updateStoredEnvironments(environmentModel);
                this.storeActiveAccount(response.account);
            }
            return response;
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error during interactive login:', error);
            throw error;
        }
    }
    // Tokens are handed out for saved environments only, and the scope comes from the saved model:
    // what the window sends just picks one of them
    async getToken(requested) {
        const environmentModel = this.findStoredEnvironment(requested);
        if (!environmentModel) {
            return { success: false, error: 'This environment is not saved. Connect to it again.' };
        }
        return this.acquireTokenSilently(environmentModel);
    }
    // The active environment counts too: it may be missing from the capped list of recent ones.
    // Stored models are checked and normalized again, earlier versions saved them as typed
    findStoredEnvironment(requested) {
        const origin = (0, dataverse_hosts_1.dataverseOrigin)(requested?.apiUrl);
        if (!origin)
            return null;
        const stored = [...this.getEnvironmentModels(), this.getActiveEnvironment()]
            .find(model => (0, dataverse_hosts_1.dataverseOrigin)(model?.apiUrl) === origin);
        return stored ? { ...stored, apiUrl: origin } : null;
    }
    // Never opens the browser. `refused` marks an answer where Microsoft declined this account,
    // which a sign-in may fix; network failures and outages are plain errors
    async acquireTokenSilently(environmentModel) {
        const activeAccount = await this.getActiveAccount();
        if (!activeAccount) {
            return { success: false, loginRequired: true };
        }
        try {
            const response = await this.pca.acquireTokenSilent({
                account: activeAccount,
                scopes: [`${environmentModel.apiUrl}/user_impersonation`],
                authority: this.authority
            });
            console.log('[AUTH-HANDLER: GET-TOKEN] Acquired token silently');
            return { success: true, accessToken: response.accessToken };
        }
        catch (error) {
            const errorCode = error?.errorCode;
            if (error instanceof msal_node_1.InteractionRequiredAuthError || errorCode === 'invalid_grant') {
                return { success: false, loginRequired: true };
            }
            console.warn('[AUTH-HANDLER: GET-TOKEN] Silent token request failed:', errorCode || error?.name);
            if (NETWORK_ERROR_CODES.includes(errorCode)) {
                return { success: false, error: 'Could not get an access token. Check your network connection.' };
            }
            if (error instanceof msal_node_1.ServerError && REFUSAL_ERROR_CODES.includes(errorCode)) {
                return { success: false, refused: true, error: `Microsoft refused to issue a token for this environment (${errorCode}).` };
            }
            return { success: false, error: `Could not get an access token (${errorCode || 'unknown error'}).` };
        }
    }
    async logout() {
        const activeAccount = await this.getActiveAccount();
        if (activeAccount) {
            try {
                await this.pca.getTokenCache().removeAccount(activeAccount);
                this.removeActiveAccount();
                this.removeActiveEnvironment();
            }
            catch (error) {
                throw error;
            }
        }
    }
    // Environment model methods
    updateStoredEnvironments(environmentModel) {
        if (!environmentModel || !environmentModel.url)
            return;
        try {
            const models = this.getEnvironmentModels();
            // An earlier version may have saved the same address in another spelling
            const existingIndex = models.findIndex(env => (0, dataverse_hosts_1.dataverseOrigin)(env.url) === environmentModel.url);
            if (existingIndex >= 0) {
                models.splice(existingIndex, 1);
            }
            models.unshift(environmentModel);
            const MAX_ENVIRONMENTS = 6;
            if (models.length > MAX_ENVIRONMENTS) {
                models.splice(MAX_ENVIRONMENTS, models.length - MAX_ENVIRONMENTS);
            }
            this.store.set('environmentModels', models);
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error saving environment model:', error);
        }
    }
    getEnvironmentModels() {
        try {
            return this.store.get('environmentModels', []);
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error getting environment models:', error);
            return [];
        }
    }
    deleteEnvironmentModel(environmentModel) {
        if (!environmentModel)
            return;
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
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error deleting environment model:', error);
        }
    }
    async getActiveAccount() {
        try {
            // First try to get the active account ID from store
            const activeAccountId = this.store.get('activeAccountId', null);
            if (!activeAccountId || !this.pca) {
                return null;
            }
            // Use the MSAL token cache to get all accounts
            const accounts = await this.pca.getTokenCache().getAllAccounts();
            // Find the account that matches the stored ID
            const msalAccount = accounts.find(account => account.homeAccountId === activeAccountId) || null;
            // Create a clean version of the account for IPC transfer
            if (msalAccount) {
                const cleanAccount = {
                    homeAccountId: msalAccount.homeAccountId,
                    environment: msalAccount.environment,
                    tenantId: msalAccount.tenantId,
                    username: msalAccount.username,
                    localAccountId: msalAccount.localAccountId,
                    name: msalAccount.name
                };
                return cleanAccount;
            }
            return null;
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error getting active account from cache:', error);
            return null;
        }
    }
    storeActiveAccount(account) {
        try {
            if (!account || !account.homeAccountId) {
                console.error('[AUTH-HANDLER: SET-ACTIVE-ACCOUNT] Invalid account');
                return;
            }
            // Store just the account ID instead of the full object
            this.store.set('activeAccountId', account.homeAccountId);
            // Force immediate save to disk
            if (typeof this.store.store === 'function') {
                console.log('[AUTH-HANDLER: SET-ACTIVE-ACCOUNT] Flushing store to disk');
                this.store.store();
            }
            // Create a clean account object for IPC transfer
            const cleanAccount = {
                homeAccountId: account.homeAccountId,
                environment: account.environment,
                tenantId: account.tenantId,
                username: account.username,
                localAccountId: account.localAccountId,
                name: account.name
            };
            // Emit account changed event to renderer process
            this.sendToRenderer('account-changed', cleanAccount);
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error setting active account:', error);
        }
    }
    removeActiveAccount() {
        try {
            this.store.delete('activeAccountId');
            // Emit account changed event with null to renderer process
            this.sendToRenderer('account-changed', null);
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error removing active account:', error);
        }
    }
    async setActiveEnvironment(environmentModel) {
        if (!environmentModel)
            return false;
        try {
            // Not necessarily saved yet; the IPC handler has validated it
            const token = await this.acquireTokenSilently(environmentModel);
            if (token.loginRequired || token.refused) {
                // Connecting is the user's own action, so signing in here is expected.
                // A refusal can mean the active account belongs to another tenant
                await this.login(environmentModel);
            }
            else if (!token.success) {
                return false;
            }
            this.store.set('activeEnvironment', environmentModel);
            this.sendToRenderer('environment-changed', environmentModel);
            return true;
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error setting active environment:', error);
            return false;
        }
    }
    removeActiveEnvironment() {
        try {
            this.store.delete('activeEnvironment');
            // Emit environment changed event with null to renderer process
            this.sendToRenderer('environment-changed', null);
        }
        catch (error) {
            console.error('[AUTH-HANDLER] Error removing active environment:', error);
        }
    }
    getActiveEnvironment() {
        try {
            return this.store.get('activeEnvironment', null);
        }
        catch (error) {
            return null;
        }
    }
}
exports.default = AuthHandler;
//# sourceMappingURL=auth-handler.js.map
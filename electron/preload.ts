import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import type {
    ElectronAPI, EnvironmentModel, IpcChannel, ProgressInfo, RendererEvent, UpdateInfo
} from '../shared/bridge';

// The sandboxed preload cannot require the shared modules, so the channel names are repeated here and
// checked against the contract by the compiler (shared/ipc-channels.ts holds the main process's copy)
const IpcChannels = {
    AUTH_LOGIN: 'login',
    AUTH_GET_TOKEN: 'getToken',
    AUTH_LOGOUT: 'logout',
    AUTH_GET_ACTIVE_ACCOUNT: 'getActiveAccount',
    AUTH_SIGN_IN: 'signInAccount',
    AUTH_SIGN_IN_ANOTHER: 'signInAnotherAccount',
    AUTH_GET_ACCOUNTS: 'getAccounts',
    AUTH_USE_ACCOUNT: 'useAccount',
    SESSION_CLOSE: 'closeSession',
    SESSION_REOPEN: 'reopenSession',
    SESSION_COPY: 'copySession',
    SESSION_START: 'startSession',
    ENV_GET_MODELS: 'getEnvironmentModels',
    ENV_DELETE_MODEL: 'deleteEnvironmentModel',
    ENV_SET_ACTIVE: 'setActiveEnvironment',
    ENV_GET_ACTIVE: 'getActiveEnvironment',
    ENV_DISCOVER: 'discoverEnvironments',
    OPEN_EXTERNAL: 'open-external',
    SHARED_LINKS_TAKE: 'takeSharedLinks',
    UPDATE_CHECK: 'check-for-updates',
    UPDATE_DOWNLOAD: 'download-update',
    UPDATE_QUIT_INSTALL: 'quit-and-install'
} as const satisfies Record<string, IpcChannel>;

// Events the window may listen to
const validChannels = [
    'update-available', 'update-not-available', 'update-error', 'update-progress', 'update-downloaded',
    'account-changed', 'environment-changed', 'sign-in-started', 'sign-in-completed', 'shared-link'
] as const satisfies RendererEvent[];

// Create the main electron API object
const electronAPI: ElectronAPI = {
    receive: (channel: RendererEvent, func: (...args: any[]) => void) => {
        if ((validChannels as readonly string[]).includes(channel)) {
            // Deliberately strip event as it includes `sender` 
            ipcRenderer.on(channel, (_event: IpcRendererEvent, ...args: any[]) => func(...args));
        }
    },
    auth: {
        login: (sessionId: string, environmentModel: EnvironmentModel) => ipcRenderer.invoke(IpcChannels.AUTH_LOGIN, sessionId, environmentModel),
        signIn: (sessionId: string) => ipcRenderer.invoke(IpcChannels.AUTH_SIGN_IN, sessionId),
        signInWithAnotherAccount: (sessionId: string) => ipcRenderer.invoke(IpcChannels.AUTH_SIGN_IN_ANOTHER, sessionId),
        getAccounts: () => ipcRenderer.invoke(IpcChannels.AUTH_GET_ACCOUNTS),
        useAccount: (sessionId: string, accountId: string) => ipcRenderer.invoke(IpcChannels.AUTH_USE_ACCOUNT, sessionId, accountId),
        getToken: (sessionId: string, environmentModel: EnvironmentModel) => ipcRenderer.invoke(IpcChannels.AUTH_GET_TOKEN, sessionId, environmentModel),
        logout: (sessionId: string) => ipcRenderer.invoke(IpcChannels.AUTH_LOGOUT, sessionId),
        closeSession: (sessionId: string) => ipcRenderer.invoke(IpcChannels.SESSION_CLOSE, sessionId),
        reopenSession: (sessionId: string) => ipcRenderer.invoke(IpcChannels.SESSION_REOPEN, sessionId),
        copySession: (sessionId: string, newSessionId: string) =>
            ipcRenderer.invoke(IpcChannels.SESSION_COPY, sessionId, newSessionId),
        startSession: (tabIds: string[]) => ipcRenderer.invoke(IpcChannels.SESSION_START, tabIds),
        getActiveAccount: (sessionId: string) => ipcRenderer.invoke(IpcChannels.AUTH_GET_ACTIVE_ACCOUNT, sessionId)
    },
    environment: {
        getModels: () => ipcRenderer.invoke(IpcChannels.ENV_GET_MODELS),
        deleteModel: (environmentModel: EnvironmentModel) => ipcRenderer.invoke(IpcChannels.ENV_DELETE_MODEL, environmentModel),
        setActive: (sessionId: string, environmentModel: EnvironmentModel) => ipcRenderer.invoke(IpcChannels.ENV_SET_ACTIVE, sessionId, environmentModel),
        getActive: (sessionId: string) => ipcRenderer.invoke(IpcChannels.ENV_GET_ACTIVE, sessionId),
        discover: (sessionId: string) => ipcRenderer.invoke(IpcChannels.ENV_DISCOVER, sessionId)
    },
    updater: {
        checkForUpdates: () => ipcRenderer.invoke(IpcChannels.UPDATE_CHECK),
        downloadUpdate: () => ipcRenderer.invoke(IpcChannels.UPDATE_DOWNLOAD),
        quitAndInstall: () => ipcRenderer.invoke(IpcChannels.UPDATE_QUIT_INSTALL),
        onUpdateAvailable: (callback: (info: UpdateInfo) => void) => {
            const listener = (_event: IpcRendererEvent, info: UpdateInfo) => callback(info);
            ipcRenderer.on('update-available', listener);
            return () => { ipcRenderer.removeListener('update-available', listener); };
        },
        onUpdateNotAvailable: (callback: (info: UpdateInfo) => void) => {
            const listener = (_event: IpcRendererEvent, info: UpdateInfo) => callback(info);
            ipcRenderer.on('update-not-available', listener);
            return () => { ipcRenderer.removeListener('update-not-available', listener); };
        },
        onUpdateError: (callback: (error: string) => void) => {
            const listener = (_event: IpcRendererEvent, error: string) => callback(error);
            ipcRenderer.on('update-error', listener);
            return () => { ipcRenderer.removeListener('update-error', listener); };
        },
        onUpdateProgress: (callback: (progressObj: ProgressInfo) => void) => {
            const listener = (_event: IpcRendererEvent, progressObj: ProgressInfo) => callback(progressObj);
            ipcRenderer.on('update-progress', listener);
            return () => { ipcRenderer.removeListener('update-progress', listener); };
        },
        onUpdateDownloaded: (callback: (info: UpdateInfo) => void) => {
            const listener = (_event: IpcRendererEvent, info: UpdateInfo) => callback(info);
            ipcRenderer.on('update-downloaded', listener);
            return () => { ipcRenderer.removeListener('update-downloaded', listener); };
        }
    },
    sharedLinks: {
        take: () => ipcRenderer.invoke(IpcChannels.SHARED_LINKS_TAKE)
    },
    openExternal: (url: string) =>
        ipcRenderer.invoke(IpcChannels.OPEN_EXTERNAL, url),
    isElectron: true,
    platform: process.platform
};

contextBridge.exposeInMainWorld('electron', electronAPI);

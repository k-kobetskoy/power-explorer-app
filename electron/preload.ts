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
    ENV_GET_MODELS: 'getEnvironmentModels',
    ENV_DELETE_MODEL: 'deleteEnvironmentModel',
    ENV_SET_ACTIVE: 'setActiveEnvironment',
    ENV_GET_ACTIVE: 'getActiveEnvironment',
    ENV_DISCOVER: 'discoverEnvironments',
    OPEN_EXTERNAL: 'open-external',
    UPDATE_CHECK: 'check-for-updates',
    UPDATE_DOWNLOAD: 'download-update',
    UPDATE_QUIT_INSTALL: 'quit-and-install'
} as const satisfies Record<string, IpcChannel>;

// Events the window may listen to
const validChannels = [
    'update-available', 'update-not-available', 'update-error', 'update-progress', 'update-downloaded',
    'account-changed', 'environment-changed', 'sign-in-started'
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
        login: (environmentModel: EnvironmentModel) => ipcRenderer.invoke(IpcChannels.AUTH_LOGIN, environmentModel),
        signIn: () => ipcRenderer.invoke(IpcChannels.AUTH_SIGN_IN),
        getToken: (environmentModel: EnvironmentModel) => ipcRenderer.invoke(IpcChannels.AUTH_GET_TOKEN, environmentModel),
        logout: () => ipcRenderer.invoke(IpcChannels.AUTH_LOGOUT),
        getActiveAccount: () => ipcRenderer.invoke(IpcChannels.AUTH_GET_ACTIVE_ACCOUNT)
    },
    environment: {
        getModels: () => ipcRenderer.invoke(IpcChannels.ENV_GET_MODELS),
        deleteModel: (environmentModel: EnvironmentModel) => ipcRenderer.invoke(IpcChannels.ENV_DELETE_MODEL, environmentModel),
        setActive: (environmentModel: EnvironmentModel) => ipcRenderer.invoke(IpcChannels.ENV_SET_ACTIVE, environmentModel),
        getActive: () => ipcRenderer.invoke(IpcChannels.ENV_GET_ACTIVE),
        discover: () => ipcRenderer.invoke(IpcChannels.ENV_DISCOVER)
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
    openExternal: (url: string) =>
        ipcRenderer.invoke(IpcChannels.OPEN_EXTERNAL, url),
    isElectron: true,
    platform: process.platform
};

contextBridge.exposeInMainWorld('electron', electronAPI);

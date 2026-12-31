/**
 * The bridge between the Electron main process and the renderer, declared once. Types only: the preload,
 * the main process, the renderer and the specs all compile against this file, so a channel or a method that
 * is changed in one place and not in another fails the build.
 * The runtime channel names live in ipc-channels.ts.
 */

import type {
    AccountInfo,
    AuthResponse,
    EnvironmentModel,
    EnvironmentResponse,
    EnvironmentsResponse,
    GenericResponse,
    TokenResponse
} from './types';
import type { ConnectResult } from './connect-environment';
import type { DiscoveryResult } from './discovery';
import type { SharedLink } from './share-link';

export type { AccountInfo, AuthResponse, EnvironmentModel, EnvironmentResponse, EnvironmentsResponse, GenericResponse, TokenResponse };
export type { ConnectResult, DiscoveryResult };

/** Every channel the renderer invokes and the main process handles */
export type IpcChannel =
    | 'login'
    | 'getToken'
    | 'logout'
    | 'getActiveAccount'
    | 'signInAccount'
    | 'signInAnotherAccount'
    | 'getAccounts'
    | 'useAccount'
    | 'closeSession'
    | 'reopenSession'
    | 'copySession'
    | 'startSession'
    | 'getEnvironmentModels'
    | 'deleteEnvironmentModel'
    | 'setActiveEnvironment'
    | 'getActiveEnvironment'
    | 'discoverEnvironments'
    | 'open-external'
    | 'takeSharedLinks'
    | 'check-for-updates'
    | 'download-update'
    | 'quit-and-install';

/** Every event the main process sends to the window. The session events carry the session id first */
export type RendererEvent =
    | 'account-changed'
    | 'environment-changed'
    | 'sign-in-started'
    | 'sign-in-completed'
    | 'shared-link'
    | 'update-available'
    | 'update-not-available'
    | 'update-error'
    | 'update-progress'
    | 'update-downloaded';

export interface UpdateInfo {
    version: string;
    releaseDate?: string;
    releaseName?: string;
    releaseNotes?: string;
}

export interface ProgressInfo {
    bytesPerSecond: number;
    percent: number;
    transferred: number;
    total: number;
}

export interface ElectronAuthAPI {
    login: (sessionId: string, environmentModel: EnvironmentModel) => Promise<AuthResponse>;
    signIn: (sessionId: string) => Promise<AuthResponse>;
    signInWithAnotherAccount: (sessionId: string) => Promise<AuthResponse>;
    getAccounts: () => Promise<AccountInfo[]>;
    useAccount: (sessionId: string, accountId: string) => Promise<AuthResponse>;
    getToken: (sessionId: string, environmentModel: EnvironmentModel) => Promise<TokenResponse>;
    logout: (sessionId: string) => Promise<GenericResponse>;
    closeSession: (sessionId: string) => Promise<GenericResponse>;
    reopenSession: (sessionId: string) => Promise<GenericResponse>;
    copySession: (sessionId: string, newSessionId: string) => Promise<GenericResponse>;
    startSession: (tabIds: string[]) => Promise<string[]>;
    getActiveAccount: (sessionId: string) => Promise<AccountInfo | null>;
}

export interface ElectronEnvironmentAPI {
    getModels: () => Promise<EnvironmentsResponse>;
    deleteModel: (environmentModel: EnvironmentModel) => Promise<GenericResponse>;
    setActive: (sessionId: string, environmentModel: EnvironmentModel) => Promise<ConnectResult>;
    discover: (sessionId: string) => Promise<DiscoveryResult>;
    getActive: (sessionId: string) => Promise<EnvironmentResponse>;
}

export interface ElectronUpdaterAPI {
    checkForUpdates: () => Promise<any>;
    downloadUpdate: () => Promise<any>;
    quitAndInstall: () => Promise<void>;
    onUpdateAvailable: (callback: (info: UpdateInfo) => void) => () => void;
    onUpdateNotAvailable: (callback: (info: UpdateInfo) => void) => () => void;
    onUpdateError: (callback: (error: string) => void) => () => void;
    onUpdateProgress: (callback: (progressObj: ProgressInfo) => void) => () => void;
    onUpdateDownloaded: (callback: (info: UpdateInfo) => void) => () => void;
}

export interface ElectronSharedLinksAPI {
    /** The share links that wait for the window. Each one is handed over once */
    take: () => Promise<SharedLink[]>;
}

export interface ElectronAPI {
    receive: (channel: RendererEvent, func: (...args: any[]) => void) => void;
    auth: ElectronAuthAPI;
    environment: ElectronEnvironmentAPI;
    updater: ElectronUpdaterAPI;
    sharedLinks: ElectronSharedLinksAPI;
    openExternal: (url: string) => Promise<boolean>;
    isElectron: boolean;
    /** `process.platform` of the main process, for example `win32` or `darwin` */
    platform: string;
}

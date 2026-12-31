/**
 * The names of the IPC channels the main process handles, as values. The main process requires this
 * module; the preload keeps its own copy (it is sandboxed and imports types only) and checks it
 * against the same IpcChannel type.
 */

import type { IpcChannel } from './bridge';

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

// A channel in IpcChannel without a constant here is a compile error
type MissingChannel = Exclude<IpcChannel, (typeof IpcChannels)[keyof typeof IpcChannels]>;
const allChannelsHaveConstants: [MissingChannel] extends [never] ? true : never = true;
void allChannelsHaveConstants;

export default IpcChannels;

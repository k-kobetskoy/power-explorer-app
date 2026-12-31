/**
 * IPC registration that serves only the app's own page. Every handler and listener goes through here.
 */

import { ipcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import type { IpcChannel } from '../shared/bridge';
import { isTrustedAppUrl, isTrustedFrame } from '../shared/trusted-sender';
import { log } from './log';

// What main.ts loads: the dev server, or the build served by the app scheme
let devServer: string | undefined;

export function trustAppPage(devServerUrl: string | undefined): void {
    devServer = devServerUrl;
}

export function isAppPage(address: string): boolean {
    return isTrustedAppUrl(address, devServer);
}

function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    try {
        return isTrustedFrame(event.senderFrame, devServer);
    } catch {
        return false;
    }
}

export function handleTrusted(channel: IpcChannel, listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
    ipcMain.handle(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
            log.warn('IPC', `Rejected "${channel}" from an untrusted sender`);
            throw new Error('Untrusted IPC sender');
        }
        return listener(event, ...args);
    });
}

export function onTrusted(channel: IpcChannel, listener: (event: IpcMainEvent, ...args: any[]) => void): void {
    ipcMain.on(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
            log.warn('IPC', `Rejected "${channel}" from an untrusted sender`);
            return;
        }
        listener(event, ...args);
    });
}

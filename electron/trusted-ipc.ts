/**
 * IPC registration that serves only the app's own page. Every handler and listener goes through here.
 */

import { ipcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { APP_HOST, APP_SCHEME } from './app-protocol';

// Mirrors what main.ts loads: the dev server, or the build served by the app scheme.
// The router changes the path afterwards, so only the origin is compared
let isTrustedUrl: (url: URL) => boolean = () => false;

export function trustAppPage(devServerUrl: string | undefined): void {
    if (devServerUrl) {
        const devOrigin = new URL(devServerUrl).origin;
        isTrustedUrl = url => url.origin === devOrigin;
    } else {
        // URL.origin is "null" for a custom scheme, so scheme and host are compared
        isTrustedUrl = url => url.protocol === `${APP_SCHEME}:` && url.host === APP_HOST;
    }
}

export function isAppPage(address: string): boolean {
    try {
        return isTrustedUrl(new URL(address));
    } catch {
        return false;
    }
}

function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    const frame = event.senderFrame;
    try {
        // Top frame only: an embedded frame is not the app, whatever it shows
        return !!frame && !frame.parent && isAppPage(frame.url);
    } catch {
        return false;
    }
}

export function handleTrusted(channel: string, listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
    ipcMain.handle(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
            console.warn(`[IPC] Rejected "${channel}" from an untrusted sender`);
            throw new Error('Untrusted IPC sender');
        }
        return listener(event, ...args);
    });
}

export function onTrusted(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): void {
    ipcMain.on(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
            console.warn(`[IPC] Rejected "${channel}" from an untrusted sender`);
            return;
        }
        listener(event, ...args);
    });
}

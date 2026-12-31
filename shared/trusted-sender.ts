/**
 * Which pages and frames may call the main process. Pure, so the specs can run it in the browser;
 * trusted-ipc.ts in electron/ holds the state and the ipcMain wiring. No Node or Electron imports.
 */

// Distinct from the `powerexplorer` deep link scheme
export const APP_SCHEME = 'pe-app';
export const APP_HOST = 'bundle';

/** The part of Electron's WebFrameMain that the check reads */
export interface SenderFrame {
    url: string;
    parent: unknown;
}

/**
 * Whether an address belongs to the app: the dev server's origin when there is one, otherwise the app
 * scheme and host. The router changes the path afterwards, so only the origin is compared.
 */
export function isTrustedAppUrl(address: string, devServerUrl: string | undefined): boolean {
    try {
        const url = new URL(address);
        if (devServerUrl) {
            return url.origin === new URL(devServerUrl).origin;
        }
        // URL.origin is "null" for a custom scheme, so scheme and host are compared
        return url.protocol === `${APP_SCHEME}:` && url.host === APP_HOST;
    } catch {
        return false;
    }
}

/** Top frame only: an embedded frame is not the app, whatever it shows */
export function isTrustedFrame(frame: SenderFrame | null | undefined, devServerUrl: string | undefined): boolean {
    try {
        return !!frame && !frame.parent && isTrustedAppUrl(frame.url, devServerUrl);
    } catch {
        return false;
    }
}

/**
 * The app's own scheme: the packaged Angular build is served from it instead of file://.
 */

import { net, protocol } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';

// Distinct from the `powerexplorer` deep link scheme
export const APP_SCHEME = 'pe-app';
export const APP_HOST = 'bundle';
export const APP_ENTRY_URL = `${APP_SCHEME}://${APP_HOST}/`;

// Electron accepts this only before the app is ready
export function registerAppScheme(): void {
    protocol.registerSchemesAsPrivileged([
        { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
    ]);
}

export function serveAppScheme(buildDir: string): void {
    protocol.handle(APP_SCHEME, request => {
        const file = resolveAppFile(buildDir, request.url);
        if (!file) {
            return new Response('Not found', { status: 404 });
        }
        // Read the file directly, past any handler registered for file:
        return net.fetch(pathToFileURL(file).toString(), { bypassCustomProtocolHandlers: true });
    });
}

// The file to answer with, or null for a request that does not belong to the build folder
function resolveAppFile(buildDir: string, requestUrl: string): string | null {
    let file: string;
    try {
        const url = new URL(requestUrl);
        if (url.host !== APP_HOST) return null;
        // Decoding can bring back separators and "..", so the check below comes after it
        file = path.join(buildDir, decodeURIComponent(url.pathname));
    } catch {
        return null;
    }

    const relative = path.relative(buildDir, file);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;

    // Routes have no files of their own: the Angular router takes over from index.html
    return isFile(file) ? file : path.join(buildDir, 'index.html');
}

function isFile(file: string): boolean {
    try {
        return fs.statSync(file).isFile();
    } catch {
        return false;
    }
}

/**
 * The app's own scheme: the packaged Angular build is served from it instead of file://.
 */

import { net, protocol } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { DATAVERSE_HOST_SUFFIXES } from '../shared/dataverse-hosts';
import { parseAppRequestPath } from '../shared/app-request-path';
import { APP_HOST, APP_SCHEME } from '../shared/trusted-sender';
import { SHARE_SITE } from '../shared/share-link';

export { APP_HOST, APP_SCHEME };

// The deep link scheme the OS routes back to the app after a sign-in
export const APP_PROTOCOL = 'powerexplorer';

export const APP_ENTRY_URL = `${APP_SCHEME}://${APP_HOST}/`;

// Applies to the built app only: the dev server sends its own responses
const CONTENT_SECURITY_POLICY = [
    `default-src 'self'`,
    `script-src 'self'`,
    // Angular adds component styles as <style> elements
    `style-src 'self' 'unsafe-inline'`,
    // The web fonts ship with the build
    `font-src 'self'`,
    // The editor and the theme draw some marks as data: images
    `img-src 'self' data:`,
    // Discovery, the environments, and the site that keeps the share links
    `connect-src 'self' ${DATAVERSE_HOST_SUFFIXES.map(suffix => `https://*${suffix}`).join(' ')} ${SHARE_SITE}`,
    `object-src 'none'`,
    `base-uri 'self'`
].join('; ');

// Electron accepts this only before the app is ready
export function registerAppScheme(): void {
    protocol.registerSchemesAsPrivileged([
        { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
    ]);
}

export function serveAppScheme(buildDir: string): void {
    protocol.handle(APP_SCHEME, async request => {
        const file = resolveAppFile(buildDir, request.url);
        if (!file) {
            return new Response('Not found', { status: 404 });
        }
        // Read the file directly, past any handler registered for file:
        const response = await net.fetch(pathToFileURL(file).toString(), { bypassCustomProtocolHandlers: true });
        const headers = new Headers(response.headers);
        headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    });
}

// The file to answer with, or null for a request that does not belong to the build folder
function resolveAppFile(buildDir: string, requestUrl: string): string | null {
    let file: string;
    try {
        const requestPath = parseAppRequestPath(requestUrl);
        if (requestPath === null) return null;
        // Joining is checked once more below, as a second barrier
        file = path.join(buildDir, requestPath);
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

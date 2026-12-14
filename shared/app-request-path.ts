/**
 * The path of a request to the app scheme, checked before it is joined to the build folder.
 * Stricter than the folder check in electron/app-protocol.ts, which stays as the second barrier.
 * No Node or Electron imports.
 */

import { APP_HOST, APP_SCHEME } from './trusted-sender';

/**
 * The decoded path (starting with "/") the request asks for, or null when the request is not for the
 * app's host or the path could escape the build folder: a ".." segment, a backslash, a colon (drive
 * letters), a NUL, or percent-encoding that does not decode.
 * The path is read from the text of the address: the URL parser would silently resolve ".." and "%2e%2e".
 */
export function parseAppRequestPath(requestUrl: string): string | null {
    let host: string;
    try {
        const url = new URL(requestUrl);
        if (url.protocol !== `${APP_SCHEME}:`) return null;
        host = url.host;
    } catch {
        return null;
    }
    if (host !== APP_HOST) return null;

    const rawPath = /^[^:]+:\/\/[^/?#]*([^?#]*)/.exec(requestUrl)?.[1] || '/';

    let decoded: string;
    try {
        decoded = decodeURIComponent(rawPath);
    } catch {
        return null;
    }

    if (/[\\:\0]/.test(decoded) || decoded.split('/').includes('..')) return null;
    return decoded;
}

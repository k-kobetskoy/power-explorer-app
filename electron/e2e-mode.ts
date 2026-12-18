/**
 * The end-to-end test mode: the app uses its own profile and may talk only to the sandbox environment
 * from the local e2e config. Without the flag nothing here does anything.
 * See e2e/README.md.
 */

import { app, Session } from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { FetchFunction } from '../shared/connect-environment';
import {
    E2E_ENV_FLAG, E2E_HOME_DIR_NAME, E2ePolicy, checkRequestUrl, checkTokenResource, createE2ePolicy, parseE2eConfig
} from '../shared/e2e-guard';

/** What the Playwright fixtures read from the main process after a test */
interface E2eNetworkLog {
    blocked: { method: string; origin: string; pathname: string; source: 'session' | 'fetch' }[];
}

let policy: E2ePolicy | null = null;

const networkLog: E2eNetworkLog = { blocked: [] };

export function isE2eMode(): boolean {
    return process.env[E2E_ENV_FLAG] === '1';
}

/**
 * Switches the app to the test profile and reads the sandbox from the config. Call it before anything
 * reads a path of the app and before the app is ready. Exits the process when the config is missing or wrong.
 */
export function prepareE2eMode(): void {
    if (!isE2eMode()) return;

    const home = path.join(os.homedir(), E2E_HOME_DIR_NAME);
    const configPath = path.join(home, 'config.json');

    let raw: unknown;
    try {
        raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch (error) {
        failToStart(`Cannot read the e2e config ${configPath}: ${(error as NodeJS.ErrnoException)?.code ?? 'invalid JSON'}. ` +
            'Create it as described in e2e/README.md.');
    }

    const result = parseE2eConfig(raw);
    if (result.ok === false) {
        failToStart(`${result.error} The config is ${configPath}.`);
    }

    const profile = path.join(home, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    // sessionData follows userData by default; set both so nothing of the test run lands elsewhere
    app.setPath('userData', profile);
    app.setPath('sessionData', profile);

    policy = createE2ePolicy((result as { config: { environmentUrl: string } }).config);
    (globalThis as { __powerExplorerE2e?: E2eNetworkLog }).__powerExplorerE2e = networkLog;
}

function failToStart(message: string): never {
    process.stderr.write(`[E2E] ${message}\n`);
    process.exit(1);
}

/** Cancels every request to a Dataverse host outside the allow-list. Call it once the app is ready. */
export function installE2eRequestGuard(session: Session): void {
    if (!policy) return;

    const activePolicy = policy;
    session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
        const decision = checkRequestUrl(details.url, activePolicy);
        if (!decision.allowed) {
            recordBlocked(details.method, details.url, 'session', decision.reason ?? 'Not allowed');
        }
        callback({ cancel: !decision.allowed });
    });
}

/** The same check for requests the main process sends itself; they may not pass through the session. */
export function guardFetch(fetch: FetchFunction): FetchFunction {
    if (!policy) return fetch;

    const activePolicy = policy;
    return async (url, init) => {
        const decision = checkRequestUrl(url, activePolicy);
        if (!decision.allowed) {
            recordBlocked(init?.method ?? 'GET', url, 'fetch', decision.reason ?? 'Not allowed');
            throw new Error(`Blocked by the e2e guard: ${decision.reason}`);
        }
        return fetch(url, init);
    };
}

/** The reason a token must not be issued for the resource, or null when it may be. */
export function e2eTokenRefusal(resource: string): string | null {
    if (!policy) return null;

    const decision = checkTokenResource(resource, policy);
    if (decision.allowed) return null;

    console.error('[E2E-GUARD] Refused a token request for a resource outside the allow-list');
    return `Blocked by the e2e guard: ${decision.reason}.`;
}

function recordBlocked(method: string, address: string, source: 'session' | 'fetch', reason: string): void {
    let origin = address;
    let pathname = '';
    try {
        const url = new URL(address);
        origin = url.origin;
        pathname = url.pathname;
    } catch {
        // an address that cannot be parsed is recorded as it is
    }

    networkLog.blocked.push({ method, origin, pathname, source });
    // The origin only: a path or a query can carry data
    console.error(`[E2E-GUARD] Blocked ${method} ${origin}: ${reason}`);
}

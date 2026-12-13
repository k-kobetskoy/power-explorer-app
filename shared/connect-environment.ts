/**
 * The steps of connecting to an environment and the reasons it can fail. Run by the main process on the
 * desktop and by the extension page in the browser, so no Node or Electron imports here.
 */

export type ConnectFailureReason =
    | 'invalid-url'
    | 'sign-in'       // the interactive sign-in was cancelled, timed out or failed
    | 'token'         // no access token, for another cause than a sign-in
    | 'access-denied' // the environment answered 401 or 403
    | 'unreachable'   // no answer, 404 or 503
    | 'superseded'    // a later connect or a logout made this one obsolete
    | 'unknown';

export interface ConnectResult {
    success: boolean;
    reason?: ConnectFailureReason;
    /** A message for the user, when the attempt failed */
    error?: string;
}

export type FetchFunction = (url: string, init?: RequestInit) => Promise<Response>;

export interface ConnectSteps {
    /** Silent only */
    getToken(): Promise<{ success: boolean; accessToken?: string; loginRequired?: boolean; refused?: boolean; error?: string }>;
    /** Interactive */
    signIn(): Promise<{ success: boolean; error?: string }>;
    /** Called right before the interactive sign-in starts */
    onSignIn(): void;
    fetch: FetchFunction;
}

const REQUEST_TIMEOUT_MS = 30 * 1000;
const MAX_DETAIL_LENGTH = 300;

export function connectFailure(reason: ConnectFailureReason, message: string, detail?: string): ConnectResult {
    // Identity provider and Dataverse messages go on with trace ids on further lines
    const firstLine = (detail ?? '').split(/\r?\n/)[0].trim().slice(0, MAX_DETAIL_LENGTH);
    return { success: false, reason, error: firstLine ? `${message} ${firstLine}` : message };
}

export const invalidUrlFailure = (): ConnectResult =>
    connectFailure('invalid-url', 'This is not a supported Dataverse environment address.');

export const supersededFailure = (): ConnectResult =>
    connectFailure('superseded', 'Another connection or a logout replaced this attempt.');

const unreachableFailure = (detail?: string): ConnectResult =>
    connectFailure('unreachable', 'The environment is unavailable. Check the address and your network connection.', detail);

/** The failure behind an HTTP status of the environment; status 0 means no answer at all */
export function statusFailure(status: number, detail?: string): ConnectResult {
    if (status === 401 || status === 403) {
        return connectFailure('access-denied', `You do not have access to this environment (HTTP ${status}).`, detail);
    }
    if (status === 0) {
        return unreachableFailure(detail);
    }
    if (status === 404 || status === 503) {
        return unreachableFailure(`(HTTP ${status}) ${detail ?? ''}`);
    }
    return connectFailure('unknown', `The environment answered with an error (HTTP ${status}).`, detail);
}

const whoAmIUrl = (apiUrl: string) => `${apiUrl}/api/data/v9.2/WhoAmI`;

const request = (fetch: FetchFunction, url: string, headers: Record<string, string>) =>
    fetch(url, { headers, cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

/**
 * Gets a token, signing the user in when there is no other way, and asks the environment who the user is.
 * Success means the environment is reachable and lets this account in. Nothing is saved here.
 */
export async function establishConnection(apiUrl: string, steps: ConnectSteps): Promise<ConnectResult> {
    let token = await steps.getToken();

    if (token.loginRequired || token.refused) {
        // A mistyped address would end on an error page of the sign-in, which never returns to the app.
        // Any answer, the expected 401 included, shows that there is an environment to sign in to
        try {
            await request(steps.fetch, whoAmIUrl(apiUrl), {});
        } catch {
            return unreachableFailure();
        }

        // Connecting is the user's own action, so signing in here is expected.
        // A refusal can mean the account belongs to another tenant
        steps.onSignIn();
        try {
            const signIn = await steps.signIn();
            if (!signIn.success) {
                return connectFailure('sign-in', 'Sign-in was not completed.', signIn.error);
            }
        } catch (error) {
            return connectFailure('sign-in', 'Sign-in was not completed.', (error as Error)?.message);
        }
        token = await steps.getToken();
    }

    if (!token.success || !token.accessToken) {
        return connectFailure('token', token.error || 'Could not get an access token.');
    }

    let response: Response;
    try {
        response = await request(steps.fetch, whoAmIUrl(apiUrl), {
            Authorization: `Bearer ${token.accessToken}`,
            Accept: 'application/json'
        });
    } catch {
        return statusFailure(0);
    }

    if (response.ok) {
        return { success: true };
    }
    const body = await response.json().catch((): null => null);
    return statusFailure(response.status, body?.error?.message);
}

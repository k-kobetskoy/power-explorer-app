/**
 * What the desktop app and the extension agree on when they sign in and remember environments.
 * The sign-in flows themselves differ (MSAL in the main process, a browser window in the extension),
 * so only the constants and the pure list rule live here. No Node or Electron imports.
 */

/** The public client of the app; both builds sign in with it */
export const CLIENT_ID = '51f81489-12ee-4a9e-aaae-a2591f45987d';

export const INVALID_ENVIRONMENT_ERROR = 'This is not a supported Dataverse environment address';

/**
 * OAuth codes by which Microsoft declines this account or application. A list of what counts, not of
 * what does not: after an outage or throttling MSAL replays the failure with an empty or numeric code
 */
export const REFUSAL_ERROR_CODES = ['invalid_resource', 'invalid_client', 'unauthorized_client', 'invalid_scope', 'invalid_request', 'access_denied'];

/** How many recently used environments are kept */
export const MAX_RECENT_ENVIRONMENTS = 6;

/**
 * The list with `model` first and no other entry for the same environment, cut to `max` entries.
 * What counts as the same environment is the caller's call: the desktop app also recognises addresses
 * saved by an earlier version in another spelling, the extension compares the stored `url`.
 */
export function withRecentEnvironment<T extends { url: string }>(
    list: readonly T[],
    model: T,
    max: number = MAX_RECENT_ENVIRONMENTS,
    isSame: (saved: T, added: T) => boolean = (saved, added) => saved.url === added.url
): T[] {
    return [model, ...list.filter(saved => !isSame(saved, model))].slice(0, max);
}

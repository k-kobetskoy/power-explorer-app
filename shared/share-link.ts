/**
 * A share link, for both builds and the main process, so no Node or Electron imports here. The site is released on its
 * own, so the format is fixed: see the PER-359 research note.
 */

export const SHARE_SITE = 'https://www.powerexplorer.net';

/** The number of the record on the site, and the key that opens it. The key never goes to a server */
export interface SharedLink {
    id: string;
    key: string;
}

const ID = '[A-Za-z0-9]{8}';
const KEY = '[A-Za-z0-9_-]{22}';

export const SHARE_ID = new RegExp(`^${ID}$`);
export const SHARE_KEY = new RegExp(`^${KEY}$`);

export function isSharedLink(value: unknown): value is SharedLink {
    const { id, key } = (value ?? {}) as { id?: unknown; key?: unknown };
    return typeof id === 'string' && typeof key === 'string' && SHARE_ID.test(id) && SHARE_KEY.test(key);
}

/**
 * Reads `<scheme>://q/<id>#<key>`, or `<scheme>://q/<id>/<key>` for a system that drops the part after `#`.
 * Null for anything else.
 */
export function parseSharedDeepLink(address: string, scheme: string): SharedLink | null {
    const prefix = `${scheme}://q/`;
    if (!address.startsWith(prefix)) return null;

    const match = new RegExp(`^(${ID})(?:/?#|/)(${KEY})/?$`).exec(address.slice(prefix.length));
    return match ? { id: match[1], key: match[2] } : null;
}

export function sharedLinkAddress({ id, key }: SharedLink): string {
    return `${SHARE_SITE}/q/${id}#${key}`;
}

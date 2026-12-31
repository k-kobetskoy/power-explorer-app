/**
 * The pure part of the main-process log: how a line looks, what is allowed to say about an error,
 * when the file is rotated. No Node or Electron imports, so the renderer specs can import it.
 */

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export const MAX_LOG_BYTES = 1024 * 1024;

export function shouldRotate(currentSize: number, maxBytes: number = MAX_LOG_BYTES): boolean {
    return currentSize > maxBytes;
}

// One line per entry, so a message with line breaks cannot forge or split an entry
function singleLine(text: string): string {
    return text.replace(/[\r\n]+/g, ' ');
}

export function formatLogLine(date: Date, level: LogLevel, tag: string, message: string, detail?: string): string {
    const parts = [date.toISOString(), level, `[${singleLine(tag)}]`, singleLine(message)];
    if (detail) parts.push(singleLine(detail));
    return parts.join(' ') + '\n';
}

// Identifier-like values only (ENOENT, invalid_grant, ServerError); anything else is left out
const SAFE_IDENTIFIER = /^[A-Za-z0-9_.:-]{1,64}$/;

/**
 * What a log may say about a caught error: its name and its codes. Never the message, the stack or
 * the object itself: MSAL and network messages can carry account names, tenant ids and URLs.
 */
export function describeError(error: unknown): string {
    if (error === null || typeof error !== 'object') return 'name=unknown';
    const source = error as { name?: unknown; code?: unknown; errorCode?: unknown; subError?: unknown };
    const fields: [string, unknown][] = [
        ['name', source.name],
        ['code', source.code],
        ['errorCode', source.errorCode],
        ['subError', source.subError],
    ];
    const parts = fields
        .filter(([, value]) => typeof value === 'string' && SAFE_IDENTIFIER.test(value))
        .map(([key, value]) => `${key}=${value}`);
    return parts.length ? parts.join(' ') : 'name=unknown';
}

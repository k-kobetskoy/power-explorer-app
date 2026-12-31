import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { LogLevel, formatLogLine, shouldRotate } from '../shared/log-format';

export { describeError } from '../shared/log-format';

/**
 * Main-process log: app.getPath('logs')/main.log, rotated to main.old.log above ~1 MB, so the
 * disk holds at most about two files. Written synchronously so the last lines survive a crash.
 * A failing write never throws. An unpackaged app also prints to the console.
 */
function write(level: LogLevel, tag: string, message: string, detail?: string): void {
    const line = formatLogLine(new Date(), level, tag, message, detail);
    try {
        const dir = app.getPath('logs');
        const file = path.join(dir, 'main.log');
        fs.mkdirSync(dir, { recursive: true });
        try {
            if (shouldRotate(fs.statSync(file).size)) {
                fs.renameSync(file, path.join(dir, 'main.old.log'));
            }
        } catch {
            // No log file yet, or it could not be rotated: keep appending
        }
        fs.appendFileSync(file, line);
    } catch {
        // Logging must never break the app; the console is the only place left to say so
        if (!app.isPackaged) console.error('[LOG] Could not write the log file');
    }
    if (!app.isPackaged) {
        const out = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
        out(line.trimEnd());
    }
}

export const log = {
    info: (tag: string, message: string, detail?: string) => write('INFO', tag, message, detail),
    warn: (tag: string, message: string, detail?: string) => write('WARN', tag, message, detail),
    error: (tag: string, message: string, detail?: string) => write('ERROR', tag, message, detail),
};

import { app, safeStorage } from 'electron';
import { ICachePlugin, TokenCacheContext } from '@azure/msal-node';
import * as fs from 'fs';
import * as path from 'path';
import { log, describeError } from './log';

/**
 * MSAL cache plugin. The cache holds refresh tokens, so it reaches the disk only encrypted with
 * safeStorage. Where encryption is not available nothing is written and the sign-in lasts until
 * the app is closed. Create it after the app is ready.
 *
 * One operation at a time has the cache, from `beforeCacheAccess` to `afterCacheAccess`: without that,
 * one that reads the file before another has written it brings the old content back and saves it,
 * and the account the other one added is gone. MSAL calls both with the same context object.
 */
export class EncryptedCachePlugin implements ICachePlugin {
    private readonly cachePath: string;
    // The unencrypted file written by earlier versions
    private readonly plaintextPath: string;
    private readonly encrypted: Promise<boolean>;
    // Content of the unencrypted file when it cannot be re-written encrypted
    private carriedOver: string | null = null;
    private migration: Promise<void> | null = null;
    private lastTurn: Promise<void> = Promise.resolve();
    private readonly turns = new WeakMap<TokenCacheContext, () => void>();

    constructor() {
        const userData = app.getPath('userData');
        this.cachePath = path.join(userData, 'msal-cache.bin');
        this.plaintextPath = path.join(userData, 'msal-cache.json');
        this.encrypted = canEncrypt().then(available => {
            if (!available) {
                log.warn('TOKEN-CACHE', 'The operating system offers no encryption for the token cache. ' +
                    'Nothing is saved to disk: you will have to sign in again after restarting the app.');
            }
            return available;
        }).catch(() => false);

        // Do not leave the old file around until the first token request
        this.migrate();
    }

    async beforeCacheAccess(cacheContext: TokenCacheContext): Promise<void> {
        await this.takeTurn(cacheContext);
        try {
            await this.load(cacheContext);
        } catch (error) {
            this.endTurn(cacheContext);
            throw error;
        }
    }

    async afterCacheAccess(cacheContext: TokenCacheContext): Promise<void> {
        try {
            await this.save(cacheContext);
        } finally {
            this.endTurn(cacheContext);
        }
    }

    private takeTurn(cacheContext: TokenCacheContext): Promise<void> {
        const previous = this.lastTurn;
        const ended = new Promise<void>(end => this.turns.set(cacheContext, end));
        this.lastTurn = previous.then(() => ended);
        return previous;
    }

    private endTurn(cacheContext: TokenCacheContext): void {
        this.turns.get(cacheContext)?.();
    }

    private async load(cacheContext: TokenCacheContext): Promise<void> {
        await this.migrate();

        if (!await this.encrypted) {
            // MSAL keeps it in memory from here on
            if (this.carriedOver) {
                cacheContext.tokenCache.deserialize(this.carriedOver);
                this.carriedOver = null;
            }
            return;
        }

        let data: Buffer;
        try {
            data = await fs.promises.readFile(this.cachePath);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                log.error('TOKEN-CACHE', 'Could not read the cache', describeError(error));
            }
            return;
        }

        try {
            cacheContext.tokenCache.deserialize((await safeStorage.decryptStringAsync(data)).result);
        } catch (error) {
            // Only the name: a parse error message quotes the content
            log.error('TOKEN-CACHE', 'The cache is damaged and was removed, sign in again', describeError(error));
            await this.remove(this.cachePath);
        }
    }

    private async save(cacheContext: TokenCacheContext): Promise<void> {
        if (!cacheContext.cacheHasChanged || !await this.encrypted) return;

        try {
            await this.write(cacheContext.tokenCache.serialize());
        } catch (error) {
            log.error('TOKEN-CACHE', 'Could not write the cache', describeError(error));
        }
    }

    private migrate(): Promise<void> {
        this.migration ??= this.migratePlaintextCache().catch(error => {
            // The old file stays, so the next start tries again
            log.error('TOKEN-CACHE', 'Could not migrate the unencrypted cache', describeError(error));
        });
        return this.migration;
    }

    private async migratePlaintextCache(): Promise<void> {
        let data: string;
        try {
            data = await fs.promises.readFile(this.plaintextPath, 'utf-8');
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
            throw error;
        }

        if (!isJson(data)) {
            log.error('TOKEN-CACHE', 'The old cache is damaged and was removed, sign in again');
        } else if (!await this.encrypted) {
            this.carriedOver = data;
        } else if (!fs.existsSync(this.cachePath)) {
            // An encrypted cache that is already there is kept, normally one whose migration could not
            // delete the old file. After a downgrade and another upgrade the old file is the newer one
            // and is dropped all the same: at worst the user signs in again
            await this.write(data);
        }

        await this.remove(this.plaintextPath);
    }

    private async write(data: string): Promise<void> {
        const temporaryPath = `${this.cachePath}.tmp`;
        await fs.promises.writeFile(temporaryPath, await safeStorage.encryptStringAsync(data), { mode: 0o600 });
        await fs.promises.rename(temporaryPath, this.cachePath);
    }

    private async remove(filePath: string): Promise<void> {
        try {
            await fs.promises.rm(filePath, { force: true });
        } catch (error) {
            log.error('TOKEN-CACHE', 'Could not remove a cache file', describeError(error));
        }
    }
}

async function canEncrypt(): Promise<boolean> {
    // On Linux without a keyring Electron "encrypts" with a built-in password, which protects nothing
    return await safeStorage.isAsyncEncryptionAvailable()
        && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');
}

function isJson(data: string): boolean {
    try {
        JSON.parse(data);
        return true;
    } catch {
        return false;
    }
}

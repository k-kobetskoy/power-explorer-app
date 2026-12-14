"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EncryptedCachePlugin = void 0;
const electron_1 = require("electron");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
/**
 * MSAL cache plugin. The cache holds refresh tokens, so it reaches the disk only encrypted with
 * safeStorage. Where encryption is not available nothing is written and the sign-in lasts until
 * the app is closed. Create it after the app is ready.
 */
class EncryptedCachePlugin {
    constructor() {
        // Content of the unencrypted file when it cannot be re-written encrypted
        this.carriedOver = null;
        this.migration = null;
        this.writes = Promise.resolve();
        const userData = electron_1.app.getPath('userData');
        this.cachePath = path.join(userData, 'msal-cache.bin');
        this.plaintextPath = path.join(userData, 'msal-cache.json');
        this.encrypted = canEncrypt();
        if (!this.encrypted) {
            console.warn('[TOKEN-CACHE] The operating system offers no encryption for the token cache. ' +
                'Nothing is saved to disk: you will have to sign in again after restarting the app.');
        }
        // Do not leave the old file around until the first token request
        this.migrate();
    }
    async beforeCacheAccess(cacheContext) {
        await this.migrate();
        await this.writes;
        if (!this.encrypted) {
            // MSAL keeps it in memory from here on
            if (this.carriedOver) {
                cacheContext.tokenCache.deserialize(this.carriedOver);
                this.carriedOver = null;
            }
            return;
        }
        let data;
        try {
            data = await fs.promises.readFile(this.cachePath);
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                console.error('[TOKEN-CACHE] Could not read the cache:', error.code);
            }
            return;
        }
        try {
            cacheContext.tokenCache.deserialize(electron_1.safeStorage.decryptString(data));
        }
        catch (error) {
            // Only the name: a parse error message quotes the content
            console.error('[TOKEN-CACHE] The cache is damaged and was removed, sign in again:', error?.name);
            await this.remove(this.cachePath);
        }
    }
    async afterCacheAccess(cacheContext) {
        if (!cacheContext.cacheHasChanged || !this.encrypted)
            return;
        const data = cacheContext.tokenCache.serialize();
        // One write at a time: they share the temporary file
        this.writes = this.writes.then(() => this.write(data)).catch(error => {
            console.error('[TOKEN-CACHE] Could not write the cache:', error?.code);
        });
        await this.writes;
    }
    migrate() {
        this.migration ?? (this.migration = this.migratePlaintextCache().catch(error => {
            // The old file stays, so the next start tries again
            console.error('[TOKEN-CACHE] Could not migrate the unencrypted cache:', error?.code);
        }));
        return this.migration;
    }
    async migratePlaintextCache() {
        let data;
        try {
            data = await fs.promises.readFile(this.plaintextPath, 'utf-8');
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return;
            throw error;
        }
        if (!isJson(data)) {
            console.error('[TOKEN-CACHE] The old cache is damaged and was removed, sign in again');
        }
        else if (!this.encrypted) {
            this.carriedOver = data;
        }
        else if (!fs.existsSync(this.cachePath)) {
            // An encrypted cache that is already there is kept, normally one whose migration could not
            // delete the old file. After a downgrade and another upgrade the old file is the newer one
            // and is dropped all the same: at worst the user signs in again
            await this.write(data);
        }
        await this.remove(this.plaintextPath);
    }
    async write(data) {
        const temporaryPath = `${this.cachePath}.tmp`;
        await fs.promises.writeFile(temporaryPath, electron_1.safeStorage.encryptString(data), { mode: 0o600 });
        await fs.promises.rename(temporaryPath, this.cachePath);
    }
    async remove(filePath) {
        try {
            await fs.promises.rm(filePath, { force: true });
        }
        catch (error) {
            console.error('[TOKEN-CACHE] Could not remove a cache file:', error?.code);
        }
    }
}
exports.EncryptedCachePlugin = EncryptedCachePlugin;
function canEncrypt() {
    // On Linux without a keyring Electron "encrypts" with a built-in password, which protects nothing
    return electron_1.safeStorage.isEncryptionAvailable()
        && !(process.platform === 'linux' && electron_1.safeStorage.getSelectedStorageBackend() === 'basic_text');
}
function isJson(data) {
    try {
        JSON.parse(data);
        return true;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=token-cache.js.map
"use strict";
/**
 * IPC registration that serves only the app's own page. Every handler and listener goes through here.
 */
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
exports.onTrusted = exports.handleTrusted = exports.trustAppPage = void 0;
const electron_1 = require("electron");
const path = __importStar(require("path"));
const url_1 = require("url");
// Mirrors what main.ts loads: the dev server, or index.html from the application folder.
// The router changes the path afterwards, so the exact file is not compared
let isAppUrl = () => false;
function trustAppPage(appRoot, devServerUrl) {
    if (devServerUrl) {
        const devOrigin = new URL(devServerUrl).origin;
        isAppUrl = url => url.origin === devOrigin;
    }
    else {
        isAppUrl = url => {
            if (url.protocol !== 'file:')
                return false;
            const relative = path.relative(appRoot, (0, url_1.fileURLToPath)(url));
            return !relative.startsWith('..') && !path.isAbsolute(relative);
        };
    }
}
exports.trustAppPage = trustAppPage;
function isTrustedSender(event) {
    const frame = event.senderFrame;
    try {
        // Top frame only: an embedded frame is not the app, whatever it shows
        return !!frame && !frame.parent && isAppUrl(new URL(frame.url));
    }
    catch {
        return false;
    }
}
function handleTrusted(channel, listener) {
    electron_1.ipcMain.handle(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
            console.warn(`[IPC] Rejected "${channel}" from an untrusted sender`);
            throw new Error('Untrusted IPC sender');
        }
        return listener(event, ...args);
    });
}
exports.handleTrusted = handleTrusted;
function onTrusted(channel, listener) {
    electron_1.ipcMain.on(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
            console.warn(`[IPC] Rejected "${channel}" from an untrusted sender`);
            return;
        }
        listener(event, ...args);
    });
}
exports.onTrusted = onTrusted;
//# sourceMappingURL=trusted-ipc.js.map
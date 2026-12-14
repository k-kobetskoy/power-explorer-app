"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.openExternalLink = void 0;
const electron_1 = require("electron");
const ALLOWED_PROTOCOLS = ['https:', 'mailto:'];
// The only place that hands a URL to the operating system. Other schemes could
// start a local program or a protocol handler, so they are rejected.
async function openExternalLink(link) {
    let protocol;
    try {
        protocol = new URL(link).protocol;
    }
    catch {
        console.warn('[EXTERNAL-LINK] Rejected: not a valid URL');
        return false;
    }
    if (!ALLOWED_PROTOCOLS.includes(protocol)) {
        // Only the scheme is logged: the rest of the link may carry data
        console.warn(`[EXTERNAL-LINK] Rejected: scheme "${protocol}" is not allowed`);
        return false;
    }
    await electron_1.shell.openExternal(link);
    return true;
}
exports.openExternalLink = openExternalLink;
//# sourceMappingURL=external-links.js.map
"use strict";
/**
 * Which addresses count as a Dataverse environment. Used by the main process, which enforces it,
 * and by the connection dialog, so no Node or Electron imports here.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.toEnvironmentModel = exports.dataverseOrigin = exports.isDataverseHost = exports.DATAVERSE_HOST_SUFFIXES = void 0;
// Host name endings of the commercial and GCC clouds. Other sovereign clouds need their own
// sign-in authority besides an entry here
exports.DATAVERSE_HOST_SUFFIXES = ['.dynamics.com'];
function isDataverseHost(hostname) {
    return exports.DATAVERSE_HOST_SUFFIXES.some(suffix => hostname.endsWith(suffix));
}
exports.isDataverseHost = isDataverseHost;
/**
 * The origin of an https address of a Dataverse host without port, path or credentials; null otherwise.
 * Use the returned value, not the input: the URL parser accepts more spellings than the origin has.
 */
function dataverseOrigin(address) {
    if (typeof address !== 'string')
        return null;
    // The parser would silently drop or rewrite these. Spaces around the address are harmless
    if (/[\p{Cc}\\]/u.test(address) || /\s/.test(address.trim()))
        return null;
    let parsed;
    try {
        parsed = new URL(address);
    }
    catch {
        return null;
    }
    const bare = parsed.protocol === 'https:' && !parsed.port && !parsed.username && !parsed.password
        && parsed.pathname === '/' && !parsed.search && !parsed.hash;
    return bare && isDataverseHost(parsed.hostname) ? parsed.origin : null;
}
exports.dataverseOrigin = dataverseOrigin;
/** The known fields of a model received from outside, addresses reduced to origins; null when invalid. */
function toEnvironmentModel(value) {
    const model = value;
    const url = dataverseOrigin(model?.url);
    const apiUrl = dataverseOrigin(model?.apiUrl);
    if (!url || !apiUrl || typeof model.friendlyName !== 'string' || typeof model.urlName !== 'string') {
        return null;
    }
    return { url, apiUrl, friendlyName: model.friendlyName, urlName: model.urlName };
}
exports.toEnvironmentModel = toEnvironmentModel;
//# sourceMappingURL=dataverse-hosts.js.map
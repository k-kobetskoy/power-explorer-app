/**
 * The allow-list of the end-to-end test mode: which Dataverse hosts the app may talk to when it runs
 * against the sandbox. The main process enforces it, and the Playwright fixtures check recorded
 * requests with it, so no Node or Electron imports here.
 */

import { DISCOVERY_ORIGIN } from './discovery';
import { dataverseOrigin, isDataverseHost } from './dataverse-hosts';
import { SHARE_SITE } from './share-link';

/** The app runs in the e2e mode when this environment variable is "1" */
export const E2E_ENV_FLAG = 'POWER_EXPLORER_E2E';

/** The folder in the user's home directory that holds the e2e config and the test profile */
export const E2E_HOME_DIR_NAME = '.power-explorer-e2e';

/** Names a throwaway copy of the test profile for the app to use instead of the test profile itself */
export const E2E_PROFILE_ENV = 'POWER_EXPLORER_E2E_PROFILE';

/** The folder inside the e2e home that holds the throwaway copies. The app accepts a profile only from here. */
export const E2E_PROFILE_COPIES_DIR_NAME = 'profile-copies';

/** Discovery may be used to list the environments, nothing else */
const DISCOVERY_PATH_PREFIX = '/api/discovery/';

export interface E2eConfig {
    /** The origin of the sandbox environment */
    environmentUrl: string;
    /** The origin of a second, clean environment. Only the tests of environment switching use it. */
    secondEnvironmentUrl?: string;
}

export type E2eConfigResult = { ok: true; config: E2eConfig } | { ok: false; error: string };

export interface E2ePolicy {
    /** The web and API origins of the sandbox and, when the config has one, of the second environment */
    environmentOrigins: readonly string[];
    discoveryOrigin: string;
}

export interface GuardDecision {
    allowed: boolean;
    reason?: string;
}

const SECOND_HINT = 'Remove it, or set it to the https address of another environment, for example "https://<other-org>.crm.dynamics.com".';

const CONFIG_HINT ='Set "environmentUrl" to the https address of the sandbox, for example "https://<org>.crm.dynamics.com".';

export function parseE2eConfig(raw: unknown): E2eConfigResult {
    const fields = raw as { environmentUrl?: unknown; secondEnvironmentUrl?: unknown } | null;
    const value = fields?.environmentUrl;
    if (value === undefined || value === null) {
        return { ok: false, error: `The e2e config has no "environmentUrl". ${CONFIG_HINT}` };
    }

    const origin = dataverseOrigin(value);
    if (!origin) {
        return { ok: false, error: `"environmentUrl" in the e2e config is not a Dataverse environment address. ${CONFIG_HINT}` };
    }
    if (origin === DISCOVERY_ORIGIN) {
        return { ok: false, error: `"environmentUrl" in the e2e config must be an environment, not the discovery service. ${CONFIG_HINT}` };
    }

    const second = fields?.secondEnvironmentUrl;
    if (second === undefined || second === null) {
        return { ok: true, config: { environmentUrl: origin } };
    }

    const secondOrigin = dataverseOrigin(second);
    if (!secondOrigin) {
        return { ok: false, error: `"secondEnvironmentUrl" in the e2e config is not a Dataverse environment address. ${SECOND_HINT}` };
    }
    if (secondOrigin === DISCOVERY_ORIGIN) {
        return { ok: false, error: `"secondEnvironmentUrl" in the e2e config must be an environment, not the discovery service. ${SECOND_HINT}` };
    }
    if (environmentOriginsOf(origin).includes(secondOrigin)) {
        return { ok: false, error: `"secondEnvironmentUrl" in the e2e config is the same environment as "environmentUrl". ${SECOND_HINT}` };
    }

    return { ok: true, config: { environmentUrl: origin, secondEnvironmentUrl: secondOrigin } };
}

export function createE2ePolicy(config: E2eConfig): E2ePolicy {
    const environments = [config.environmentUrl, config.secondEnvironmentUrl].filter((url): url is string => !!url);
    return { environmentOrigins: environments.flatMap(environmentOriginsOf), discoveryOrigin: DISCOVERY_ORIGIN };
}

/**
 * An environment has a web address (`org.crm.dynamics.com`) and an API address (`org.api.crm.dynamics.com`),
 * and the app uses both. Either one may be configured.
 */
export function environmentOriginsOf(origin: string): string[] {
    const labels = new URL(origin).hostname.split('.');
    const counterpart = labels[1] === 'api'
        ? [labels[0], ...labels.slice(2)]
        : [labels[0], 'api', ...labels.slice(1)];
    return [origin, `https://${counterpart.join('.')}`];
}

const SITE_DOMAIN = new URL(SHARE_SITE).hostname.replace(/^www\./, '');

/**
 * A request to a Dataverse host is allowed for the sandbox, and for discovery when it lists environments.
 * The live site of the share links is never allowed, or a test would leave a real link there.
 */
export function checkRequestUrl(address: string, policy: E2ePolicy): GuardDecision {
    let url: URL;
    try {
        url = new URL(address);
    } catch {
        return { allowed: false, reason: 'The address cannot be parsed' };
    }

    // "host.dynamics.com." (a trailing dot) names the same host
    const host = url.hostname.toLowerCase().replace(/\.+$/, '');
    if (host === SITE_DOMAIN || host.endsWith(`.${SITE_DOMAIN}`)) {
        return { allowed: false, reason: 'A test must not reach the live site' };
    }
    if (!isDataverseHost(host)) {
        return { allowed: true };
    }
    if (policy.environmentOrigins.includes(url.origin)) {
        return { allowed: true };
    }
    if (url.origin === policy.discoveryOrigin) {
        return url.pathname.startsWith(DISCOVERY_PATH_PREFIX)
            ? { allowed: true }
            : { allowed: false, reason: 'The discovery service may be used only to list environments' };
    }
    return { allowed: false, reason: `${url.origin} is not the sandbox environment` };
}

/** A token may be issued for the sandbox and for discovery, never for another resource. */
export function checkTokenResource(resource: string, policy: E2ePolicy): GuardDecision {
    const origin = dataverseOrigin(resource);
    if (origin && (origin === policy.discoveryOrigin || policy.environmentOrigins.includes(origin))) {
        return { allowed: true };
    }
    return { allowed: false, reason: 'A token may be issued only for the sandbox environment and for discovery' };
}

/** The origins among the addresses that the policy does not allow, without duplicates. */
export function forbiddenOrigins(addresses: readonly string[], policy: E2ePolicy): string[] {
    const origins = addresses
        .filter(address => !checkRequestUrl(address, policy).allowed)
        .map(address => {
            try {
                return new URL(address).origin;
            } catch {
                return address;
            }
        });
    return [...new Set(origins)];
}

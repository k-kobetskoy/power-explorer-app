/**
 * The Global Discovery Service of the commercial cloud: which environments an account can open.
 * Run by the main process on the desktop and by the extension page in the browser, so no Node or Electron imports here.
 */

import type { FetchFunction } from './connect-environment';
import { dataverseOrigin } from './dataverse-hosts';
import type { EnvironmentModel } from './types';

/** Tokens for discovery are requested for this resource, and an account can sign in to it without an environment */
export const DISCOVERY_ORIGIN = 'https://globaldisco.crm.dynamics.com';
const INSTANCES_URL = `${DISCOVERY_ORIGIN}/api/discovery/v2.0/Instances`;
const REQUEST_TIMEOUT_MS = 30 * 1000;

/** The fields of a discovery `Instance` the app reads */
export interface DiscoveryInstance {
    Id: string;
    FriendlyName: string;
    UniqueName: string;
    UrlName: string;
    Url: string;
    ApiUrl: string;
    Region: string;
    /** 0: enabled, 1: disabled */
    State: number;
}

export interface DiscoveredEnvironment extends EnvironmentModel {
    id: string;
    uniqueName: string;
    region: string;
    enabled: boolean;
}

export interface DiscoveryResult {
    success: boolean;
    environments?: DiscoveredEnvironment[];
    /** There is no account to ask with: the user has to sign in */
    loginRequired?: boolean;
    /** Signing in, possibly with another account, may help with the error */
    signInMayHelp?: boolean;
    error?: string;
}

/** Instances with an address the app cannot connect to are left out */
export function toDiscoveredEnvironments(instances: DiscoveryInstance[]): DiscoveredEnvironment[] {
    return (instances ?? [])
        .map(instance => {
            const url = dataverseOrigin(instance.Url);
            if (!url) return null;
            const apiUrl = dataverseOrigin(instance.ApiUrl) ?? url;
            const urlName = instance.UrlName || (url ? new URL(url).hostname.split('.')[0] : '');
            return {
                url,
                apiUrl,
                urlName,
                friendlyName: instance.FriendlyName || urlName,
                id: instance.Id ?? '',
                uniqueName: instance.UniqueName ?? '',
                region: instance.Region ?? '',
                enabled: instance.State === 0
            };
        })
        .filter((environment): environment is DiscoveredEnvironment => environment !== null)
        .sort((first, second) => first.friendlyName.localeCompare(second.friendlyName));
}

export async function discoverEnvironments(
    token: { success: boolean; accessToken?: string; loginRequired?: boolean; refused?: boolean; error?: string },
    fetch: FetchFunction
): Promise<DiscoveryResult> {
    if (token.loginRequired) {
        return { success: false, loginRequired: true };
    }
    if (!token.success || !token.accessToken) {
        return { success: false, signInMayHelp: token.refused, error: token.error || 'Could not get an access token.' };
    }

    try {
        const response = await fetch(INSTANCES_URL, {
            headers: { Authorization: `Bearer ${token.accessToken}`, Accept: 'application/json' },
            cache: 'no-store',
            credentials: 'omit',
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
        if (!response.ok) {
            return {
                success: false,
                signInMayHelp: response.status === 401 || response.status === 403,
                error: `The list of environments could not be loaded (HTTP ${response.status}).`
            };
        }
        const body = await response.json();
        return { success: true, environments: toDiscoveredEnvironments(body.value) };
    } catch {
        return { success: false, error: 'The list of environments could not be loaded. Check your network connection.' };
    }
}

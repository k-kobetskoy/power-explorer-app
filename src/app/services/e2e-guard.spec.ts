import { DISCOVERY_ORIGIN } from '../../../shared/discovery';
import { checkRequestUrl, checkTokenResource, createE2ePolicy, forbiddenOrigins, parseE2eConfig } from '../../../shared/e2e-guard';

describe('e2e guard', () => {
  const sandbox = 'https://sandbox.crm.dynamics.com';
  const sandboxApi = 'https://sandbox.api.crm.dynamics.com';
  const second = 'https://second.crm.dynamics.com';
  const secondApi = 'https://second.api.crm.dynamics.com';
  const policy = createE2ePolicy({ environmentUrl: sandbox });
  const bothPolicy = createE2ePolicy({ environmentUrl: sandbox, secondEnvironmentUrl: second });
  const allowed = (address: string) => checkRequestUrl(address, policy).allowed;

  describe('parseE2eConfig', () => {
    it('accepts a Dataverse environment address and keeps its origin', () => {
      expect(parseE2eConfig({ environmentUrl: `${sandbox}/` })).toEqual({ ok: true, config: { environmentUrl: sandbox } });
    });

    it('rejects a missing config or a missing address', () => {
      expect(parseE2eConfig(null).ok).toBe(false);
      expect(parseE2eConfig({}).ok).toBe(false);
    });

    it('rejects an address that is not a bare https Dataverse origin', () => {
      for (const environmentUrl of [
        42, '', 'sandbox.crm.dynamics.com', 'http://sandbox.crm.dynamics.com', 'https://example.com',
        'https://sandbox.crm.dynamics.com/main.aspx', 'https://sandbox.crm.dynamics.com:8443', 'https://user@sandbox.crm.dynamics.com'
      ]) {
        expect(parseE2eConfig({ environmentUrl }).ok, String(environmentUrl)).toBe(false);
      }
    });

    it('rejects the discovery service as the sandbox', () => {
      expect(parseE2eConfig({ environmentUrl: DISCOVERY_ORIGIN }).ok).toBe(false);
    });

    it('keeps the origin of a second environment', () => {
      expect(parseE2eConfig({ environmentUrl: sandbox, secondEnvironmentUrl: `${second}/` }))
        .toEqual({ ok: true, config: { environmentUrl: sandbox, secondEnvironmentUrl: second } });
    });

    it('treats a missing or null second environment as none', () => {
      expect(parseE2eConfig({ environmentUrl: sandbox, secondEnvironmentUrl: null })).toEqual({ ok: true, config: { environmentUrl: sandbox } });
    });

    it('rejects a second address that is not a bare https Dataverse origin', () => {
      for (const secondEnvironmentUrl of [
        42, '', 'second.crm.dynamics.com', 'http://second.crm.dynamics.com', 'https://example.com', 'https://second.crm.dynamics.com/main.aspx'
      ]) {
        expect(parseE2eConfig({ environmentUrl: sandbox, secondEnvironmentUrl }).ok, String(secondEnvironmentUrl)).toBe(false);
      }
    });

    it('rejects the discovery service as the second environment', () => {
      expect(parseE2eConfig({ environmentUrl: sandbox, secondEnvironmentUrl: DISCOVERY_ORIGIN }).ok).toBe(false);
    });

    it('rejects a second address that is the first environment, by its web or its API address', () => {
      for (const secondEnvironmentUrl of [sandbox, sandboxApi]) {
        const result = parseE2eConfig({ environmentUrl: sandbox, secondEnvironmentUrl });
        expect(result.ok, secondEnvironmentUrl).toBe(false);
        expect(result.ok === false && result.error).toContain('secondEnvironmentUrl');
      }
      expect(parseE2eConfig({ environmentUrl: sandboxApi, secondEnvironmentUrl: sandbox }).ok).toBe(false);
    });

    it('does not report a bad first address as a problem of the second', () => {
      const result = parseE2eConfig({ environmentUrl: 'https://example.com', secondEnvironmentUrl: second });
      expect(result.ok === false && result.error).toContain('"environmentUrl"');
    });

    it('explains how to fix the config', () => {
      const result = parseE2eConfig({ environmentUrl: 'https://example.com' });
      expect(result.ok).toBe(false);
      expect(result.ok === false && result.error).toContain('environmentUrl');
    });
  });

  describe('checkRequestUrl', () => {
    it('allows the web and the API address of the sandbox', () => {
      expect(allowed(`${sandbox}/main.aspx`)).toBe(true);
      expect(allowed(`${sandboxApi}/api/data/v9.2/WhoAmI`)).toBe(true);
    });

    it('allows the API address when the config names the web address, and the other way round', () => {
      const fromApi = createE2ePolicy({ environmentUrl: sandboxApi });
      expect(checkRequestUrl(`${sandbox}/x`, fromApi).allowed).toBe(true);
      expect(checkRequestUrl(`${sandboxApi}/x`, fromApi).allowed).toBe(true);
    });

    it('blocks another environment, in any region', () => {
      expect(allowed('https://other.crm.dynamics.com/api/data/v9.2/WhoAmI')).toBe(false);
      expect(allowed('https://other.api.crm4.dynamics.com/api/data/v9.2/accounts')).toBe(false);
      expect(allowed('https://sandbox.crm4.dynamics.com/')).toBe(false);
    });

    it('blocks a lookalike of the sandbox host', () => {
      expect(allowed('https://xsandbox.crm.dynamics.com/')).toBe(false);
      expect(allowed('https://sandbox.crm.dynamics.com@other.crm.dynamics.com/')).toBe(false);
    });

    it('blocks the sandbox host on another port or scheme', () => {
      expect(allowed(`${sandbox}:8443/`)).toBe(false);
      expect(allowed('http://sandbox.crm.dynamics.com/')).toBe(false);
      expect(allowed('wss://sandbox.crm.dynamics.com/')).toBe(false);
    });

    it('blocks spellings of a host that the URL parser normalizes', () => {
      expect(allowed('https://OTHER.crm.dynamics.com/')).toBe(false);
      expect(allowed('https://other.crm.dynamics.com./')).toBe(false);
      expect(allowed('https://other.crm.dynamics.com.:443/')).toBe(false);
      expect(allowed('https://other%2Ecrm.dynamics.com/')).toBe(false);
    });

    it('allows discovery for the list of environments only', () => {
      expect(allowed(`${DISCOVERY_ORIGIN}/api/discovery/v2.0/Instances`)).toBe(true);
      expect(allowed(`${DISCOVERY_ORIGIN}/api/data/v9.2/accounts`)).toBe(false);
      expect(allowed(`${DISCOVERY_ORIGIN}/`)).toBe(false);
    });

    it('does not touch requests to other hosts', () => {
      expect(allowed('https://login.microsoftonline.com/common/oauth2/v2.0/token')).toBe(true);
      expect(allowed('https://sandbox.crm.dynamics.com.example.com/')).toBe(true);
      expect(allowed('pe-app://bundle/index.html')).toBe(true);
      expect(allowed('devtools://devtools/bundled/inspector.html')).toBe(true);
    });

    it('blocks the live site of the share links, by any of its names (PER-359)', () => {
      expect(allowed('https://www.powerexplorer.net/api/share')).toBe(false);
      expect(allowed('https://powerexplorer.net/')).toBe(false);
      expect(allowed('http://WWW.powerexplorer.net./q/Fx7kQ2pA')).toBe(false);
      expect(allowed('https://notpowerexplorer.net/')).toBe(true);
      expect(allowed('https://www.powerexplorer.net.example.com/')).toBe(true);
    });

    it('blocks an address it cannot parse, with a reason', () => {
      const decision = checkRequestUrl('not a url', policy);
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBeTruthy();
    });
  });

  describe('with a second environment', () => {
    const allowedByBoth = (address: string) => checkRequestUrl(address, bothPolicy).allowed;

    it('allows the web and the API address of both environments', () => {
      for (const address of [`${sandbox}/x`, `${sandboxApi}/x`, `${second}/x`, `${secondApi}/api/data/v9.2/WhoAmI`]) {
        expect(allowedByBoth(address), address).toBe(true);
      }
    });

    it('does not allow the second environment without a config for it', () => {
      expect(allowed(`${second}/x`)).toBe(false);
      expect(allowed(`${secondApi}/x`)).toBe(false);
    });

    it('still blocks any third environment and lookalikes of both', () => {
      for (const address of [
        'https://third.crm.dynamics.com/x', 'https://third.api.crm.dynamics.com/x', 'https://xsecond.crm.dynamics.com/x',
        'https://second.crm4.dynamics.com/x', 'https://second.crm.dynamics.com.evil.dynamics.com/x', `${second}:8443/x`, 'http://second.crm.dynamics.com/x'
      ]) {
        expect(allowedByBoth(address), address).toBe(false);
      }
    });

    it('keeps discovery limited to the list of environments', () => {
      expect(allowedByBoth(`${DISCOVERY_ORIGIN}/api/discovery/v2.0/Instances`)).toBe(true);
      expect(allowedByBoth(`${DISCOVERY_ORIGIN}/api/data/v9.2/accounts`)).toBe(false);
    });

    it('allows tokens for both environments and discovery only', () => {
      for (const resource of [sandbox, sandboxApi, second, secondApi, DISCOVERY_ORIGIN]) {
        expect(checkTokenResource(resource, bothPolicy).allowed, resource).toBe(true);
      }
      expect(checkTokenResource('https://third.crm.dynamics.com', bothPolicy).allowed).toBe(false);
      expect(checkTokenResource(second, policy).allowed).toBe(false);
    });

    it('lists the second environment as forbidden for a policy without it', () => {
      expect(forbiddenOrigins([`${sandbox}/a`, `${second}/a`], policy)).toEqual([second]);
      expect(forbiddenOrigins([`${sandbox}/a`, `${second}/a`], bothPolicy)).toEqual([]);
    });
  });

  describe('checkTokenResource', () => {
    it('allows the sandbox and discovery', () => {
      expect(checkTokenResource(sandbox, policy).allowed).toBe(true);
      expect(checkTokenResource(sandboxApi, policy).allowed).toBe(true);
      expect(checkTokenResource(DISCOVERY_ORIGIN, policy).allowed).toBe(true);
    });

    it('refuses any other resource', () => {
      for (const resource of ['https://other.crm.dynamics.com', 'https://sandbox.crm.dynamics.com/other', 'https://graph.microsoft.com', '', undefined]) {
        expect(checkTokenResource(resource as string, policy).allowed, String(resource)).toBe(false);
      }
    });
  });

  describe('forbiddenOrigins', () => {
    it('lists each forbidden origin once', () => {
      expect(forbiddenOrigins([
        `${sandbox}/a`,
        'https://other.crm.dynamics.com/a',
        'https://other.crm.dynamics.com/b',
        'https://example.com/'
      ], policy)).toEqual(['https://other.crm.dynamics.com']);
    });
  });
});

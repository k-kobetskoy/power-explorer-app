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
      expect(parseE2eConfig(null).ok).toBeFalse();
      expect(parseE2eConfig({}).ok).toBeFalse();
    });

    it('rejects an address that is not a bare https Dataverse origin', () => {
      for (const environmentUrl of [
        42, '', 'sandbox.crm.dynamics.com', 'http://sandbox.crm.dynamics.com', 'https://example.com',
        'https://sandbox.crm.dynamics.com/main.aspx', 'https://sandbox.crm.dynamics.com:8443', 'https://user@sandbox.crm.dynamics.com'
      ]) {
        expect(parseE2eConfig({ environmentUrl }).ok).withContext(String(environmentUrl)).toBeFalse();
      }
    });

    it('rejects the discovery service as the sandbox', () => {
      expect(parseE2eConfig({ environmentUrl: DISCOVERY_ORIGIN }).ok).toBeFalse();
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
        expect(parseE2eConfig({ environmentUrl: sandbox, secondEnvironmentUrl }).ok).withContext(String(secondEnvironmentUrl)).toBeFalse();
      }
    });

    it('rejects the discovery service as the second environment', () => {
      expect(parseE2eConfig({ environmentUrl: sandbox, secondEnvironmentUrl: DISCOVERY_ORIGIN }).ok).toBeFalse();
    });

    it('rejects a second address that is the first environment, by its web or its API address', () => {
      for (const secondEnvironmentUrl of [sandbox, sandboxApi]) {
        const result = parseE2eConfig({ environmentUrl: sandbox, secondEnvironmentUrl });
        expect(result.ok).withContext(secondEnvironmentUrl).toBeFalse();
        expect(result.ok === false && result.error).toContain('secondEnvironmentUrl');
      }
      expect(parseE2eConfig({ environmentUrl: sandboxApi, secondEnvironmentUrl: sandbox }).ok).toBeFalse();
    });

    it('does not report a bad first address as a problem of the second', () => {
      const result = parseE2eConfig({ environmentUrl: 'https://example.com', secondEnvironmentUrl: second });
      expect(result.ok === false && result.error).toContain('"environmentUrl"');
    });

    it('explains how to fix the config', () => {
      const result = parseE2eConfig({ environmentUrl: 'https://example.com' });
      expect(result.ok).toBeFalse();
      expect(result.ok === false && result.error).toContain('environmentUrl');
    });
  });

  describe('checkRequestUrl', () => {
    it('allows the web and the API address of the sandbox', () => {
      expect(allowed(`${sandbox}/main.aspx`)).toBeTrue();
      expect(allowed(`${sandboxApi}/api/data/v9.2/WhoAmI`)).toBeTrue();
    });

    it('allows the API address when the config names the web address, and the other way round', () => {
      const fromApi = createE2ePolicy({ environmentUrl: sandboxApi });
      expect(checkRequestUrl(`${sandbox}/x`, fromApi).allowed).toBeTrue();
      expect(checkRequestUrl(`${sandboxApi}/x`, fromApi).allowed).toBeTrue();
    });

    it('blocks another environment, in any region', () => {
      expect(allowed('https://other.crm.dynamics.com/api/data/v9.2/WhoAmI')).toBeFalse();
      expect(allowed('https://other.api.crm4.dynamics.com/api/data/v9.2/accounts')).toBeFalse();
      expect(allowed('https://sandbox.crm4.dynamics.com/')).toBeFalse();
    });

    it('blocks a lookalike of the sandbox host', () => {
      expect(allowed('https://xsandbox.crm.dynamics.com/')).toBeFalse();
      expect(allowed('https://sandbox.crm.dynamics.com@other.crm.dynamics.com/')).toBeFalse();
    });

    it('blocks the sandbox host on another port or scheme', () => {
      expect(allowed(`${sandbox}:8443/`)).toBeFalse();
      expect(allowed('http://sandbox.crm.dynamics.com/')).toBeFalse();
      expect(allowed('wss://sandbox.crm.dynamics.com/')).toBeFalse();
    });

    it('blocks spellings of a host that the URL parser normalizes', () => {
      expect(allowed('https://OTHER.crm.dynamics.com/')).toBeFalse();
      expect(allowed('https://other.crm.dynamics.com./')).toBeFalse();
      expect(allowed('https://other.crm.dynamics.com.:443/')).toBeFalse();
      expect(allowed('https://other%2Ecrm.dynamics.com/')).toBeFalse();
    });

    it('allows discovery for the list of environments only', () => {
      expect(allowed(`${DISCOVERY_ORIGIN}/api/discovery/v2.0/Instances`)).toBeTrue();
      expect(allowed(`${DISCOVERY_ORIGIN}/api/data/v9.2/accounts`)).toBeFalse();
      expect(allowed(`${DISCOVERY_ORIGIN}/`)).toBeFalse();
    });

    it('does not touch requests to other hosts', () => {
      expect(allowed('https://login.microsoftonline.com/common/oauth2/v2.0/token')).toBeTrue();
      expect(allowed('https://sandbox.crm.dynamics.com.example.com/')).toBeTrue();
      expect(allowed('pe-app://bundle/index.html')).toBeTrue();
      expect(allowed('devtools://devtools/bundled/inspector.html')).toBeTrue();
    });

    it('blocks an address it cannot parse, with a reason', () => {
      const decision = checkRequestUrl('not a url', policy);
      expect(decision.allowed).toBeFalse();
      expect(decision.reason).toBeTruthy();
    });
  });

  describe('with a second environment', () => {
    const allowedByBoth = (address: string) => checkRequestUrl(address, bothPolicy).allowed;

    it('allows the web and the API address of both environments', () => {
      for (const address of [`${sandbox}/x`, `${sandboxApi}/x`, `${second}/x`, `${secondApi}/api/data/v9.2/WhoAmI`]) {
        expect(allowedByBoth(address)).withContext(address).toBeTrue();
      }
    });

    it('does not allow the second environment without a config for it', () => {
      expect(allowed(`${second}/x`)).toBeFalse();
      expect(allowed(`${secondApi}/x`)).toBeFalse();
    });

    it('still blocks any third environment and lookalikes of both', () => {
      for (const address of [
        'https://third.crm.dynamics.com/x', 'https://third.api.crm.dynamics.com/x', 'https://xsecond.crm.dynamics.com/x',
        'https://second.crm4.dynamics.com/x', 'https://second.crm.dynamics.com.evil.dynamics.com/x', `${second}:8443/x`, 'http://second.crm.dynamics.com/x'
      ]) {
        expect(allowedByBoth(address)).withContext(address).toBeFalse();
      }
    });

    it('keeps discovery limited to the list of environments', () => {
      expect(allowedByBoth(`${DISCOVERY_ORIGIN}/api/discovery/v2.0/Instances`)).toBeTrue();
      expect(allowedByBoth(`${DISCOVERY_ORIGIN}/api/data/v9.2/accounts`)).toBeFalse();
    });

    it('allows tokens for both environments and discovery only', () => {
      for (const resource of [sandbox, sandboxApi, second, secondApi, DISCOVERY_ORIGIN]) {
        expect(checkTokenResource(resource, bothPolicy).allowed).withContext(resource).toBeTrue();
      }
      expect(checkTokenResource('https://third.crm.dynamics.com', bothPolicy).allowed).toBeFalse();
      expect(checkTokenResource(second, policy).allowed).toBeFalse();
    });

    it('lists the second environment as forbidden for a policy without it', () => {
      expect(forbiddenOrigins([`${sandbox}/a`, `${second}/a`], policy)).toEqual([second]);
      expect(forbiddenOrigins([`${sandbox}/a`, `${second}/a`], bothPolicy)).toEqual([]);
    });
  });

  describe('checkTokenResource', () => {
    it('allows the sandbox and discovery', () => {
      expect(checkTokenResource(sandbox, policy).allowed).toBeTrue();
      expect(checkTokenResource(sandboxApi, policy).allowed).toBeTrue();
      expect(checkTokenResource(DISCOVERY_ORIGIN, policy).allowed).toBeTrue();
    });

    it('refuses any other resource', () => {
      for (const resource of ['https://other.crm.dynamics.com', 'https://sandbox.crm.dynamics.com/other', 'https://graph.microsoft.com', '', undefined]) {
        expect(checkTokenResource(resource as string, policy).allowed).withContext(String(resource)).toBeFalse();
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

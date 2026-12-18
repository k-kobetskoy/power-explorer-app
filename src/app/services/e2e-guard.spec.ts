import { DISCOVERY_ORIGIN } from '../../../shared/discovery';
import { checkRequestUrl, checkTokenResource, createE2ePolicy, forbiddenOrigins, parseE2eConfig } from '../../../shared/e2e-guard';

describe('e2e guard', () => {
  const sandbox = 'https://sandbox.crm.dynamics.com';
  const sandboxApi = 'https://sandbox.api.crm.dynamics.com';
  const policy = createE2ePolicy({ environmentUrl: sandbox });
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

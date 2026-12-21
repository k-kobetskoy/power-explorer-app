import { DiscoveryInstance, discoverEnvironments, toDiscoveredEnvironments } from '../../../shared/discovery';

describe('environment discovery', () => {
  const instance: DiscoveryInstance = {
    Id: '00000000-0000-0000-0000-000000000001',
    FriendlyName: 'Sales',
    UniqueName: 'unq123',
    UrlName: 'org1',
    Url: 'https://org1.crm4.dynamics.com/',
    ApiUrl: 'https://org1.api.crm4.dynamics.com',
    Region: 'EUR',
    State: 0
  };
  const token = { success: true, accessToken: 'token' };

  it('maps an instance to an environment', () => {
    expect(toDiscoveredEnvironments([instance])).toEqual([{
      url: 'https://org1.crm4.dynamics.com',
      apiUrl: 'https://org1.api.crm4.dynamics.com',
      urlName: 'org1',
      friendlyName: 'Sales',
      id: '00000000-0000-0000-0000-000000000001',
      uniqueName: 'unq123',
      region: 'EUR',
      enabled: true
    }]);
  });

  it('marks a disabled instance, sorts by name and leaves out addresses the app cannot use', () => {
    const environments = toDiscoveredEnvironments([
      instance,
      { ...instance, FriendlyName: 'Archive', Url: 'https://org2.crm.dynamics.com', State: 1 },
      { ...instance, FriendlyName: 'Elsewhere', Url: 'https://org3.crm.microsoftdynamics.de' }
    ]);

    expect(environments.map(found => [found.friendlyName, found.enabled])).toEqual([['Archive', false], ['Sales', true]]);
  });

  it('asks the commercial discovery service with the token', async () => {
    const fetch = vi.fn().mockName('fetch').mockResolvedValue(new Response(JSON.stringify({ value: [instance] })));

    const result = await discoverEnvironments(token, fetch);

    expect(result.environments!.length).toBe(1);
    expect(vi.mocked(fetch).mock.lastCall![0]).toBe('https://globaldisco.crm.dynamics.com/api/discovery/v2.0/Instances');
    expect(vi.mocked(fetch).mock.lastCall![1].headers.Authorization).toBe('Bearer token');
  });

  it('asks for a sign-in without an account and sends nothing', async () => {
    const fetch = vi.fn().mockName('fetch');

    expect(await discoverEnvironments({ success: false, loginRequired: true }, fetch)).toEqual({ success: false, loginRequired: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports a refused request and a missing network', async () => {
    const refused = await discoverEnvironments(token, async () => new Response('', { status: 401 }));
    expect(refused).toEqual(expect.objectContaining({ success: false, signInMayHelp: true }));
    expect(refused.error).toContain('HTTP 401');

    const offline = await discoverEnvironments(token, () => Promise.reject(new TypeError('Failed to fetch')));
    expect(offline.error).toContain('network');
  });
});

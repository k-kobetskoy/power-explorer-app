import type { MockedObject } from 'vitest';
import { ConnectFailureReason, ConnectSteps, establishConnection, statusFailure } from '../../../shared/connect-environment';

describe('connecting to an environment', () => {
  const API_URL = 'https://org.api.crm.dynamics.com';

  let steps: MockedObject<ConnectSteps>;

  beforeEach(() => {
    steps = {
      getToken: vi.fn().mockName('ConnectSteps.getToken'),
      signIn: vi.fn().mockName('ConnectSteps.signIn'),
      onSignIn: vi.fn().mockName('ConnectSteps.onSignIn'),
      fetch: vi.fn().mockName('ConnectSteps.fetch')
    };
    steps.getToken.mockResolvedValue({ success: true, accessToken: 'token' });
    steps.signIn.mockResolvedValue({ success: true });
    steps.fetch.mockImplementation(async () => new Response('{}'));
  });

  const needsSignIn = () => steps.getToken
    .mockReturnValueOnce(Promise.resolve({ success: false, loginRequired: true }))
    .mockReturnValueOnce(Promise.resolve({ success: true, accessToken: 'new-token' }));

  const statuses: [number, ConnectFailureReason][] = [
    [0, 'unreachable'], [401, 'access-denied'], [403, 'access-denied'],
    [404, 'unreachable'], [503, 'unreachable'], [500, 'unknown']
  ];
  for (const [status, reason] of statuses) {
    it(`classifies status ${status} as ${reason}`, () => {
      expect(statusFailure(status).reason).toBe(reason);
    });
  }

  it('asks the environment who the user is, with the token', async () => {
    expect(await establishConnection(API_URL, steps)).toEqual({ success: true });

    const [url, init] = vi.mocked(steps.fetch).mock.lastCall!;
    expect(url).toBe(`${API_URL}/api/data/v9.2/WhoAmI`);
    expect(init!.headers).toEqual(expect.objectContaining({ Authorization: 'Bearer token' }));
    expect(steps.signIn).not.toHaveBeenCalled();
  });

  it('keeps the first line of what the environment says', async () => {
    steps.fetch.mockImplementation(async () => new Response(
      JSON.stringify({ error: { message: 'The user is not a member of the organization.\r\nTrace: 1' } }), { status: 403 }));

    expect(await establishConnection(API_URL, steps)).toEqual({
      success: false,
      reason: 'access-denied',
      error: 'You do not have access to this environment (HTTP 403). The user is not a member of the organization.'
    });
  });

  it('reports an environment that does not answer', async () => {
    steps.fetch.mockRejectedValue(new TypeError('Failed to fetch'));

    expect((await establishConnection(API_URL, steps)).reason).toBe('unreachable');
  });

  it('does not open a sign-in for an address nothing answers at', async () => {
    needsSignIn();
    steps.fetch.mockRejectedValue(new TypeError('Failed to fetch'));

    expect((await establishConnection(API_URL, steps)).reason).toBe('unreachable');
    expect(steps.onSignIn).not.toHaveBeenCalled();
    expect(steps.signIn).not.toHaveBeenCalled();
  });

  it('signs in when needed and uses the new token', async () => {
    needsSignIn();

    expect(await establishConnection(API_URL, steps)).toEqual({ success: true });
    expect(Math.min(...vi.mocked(steps.onSignIn).mock.invocationCallOrder)).toBeLessThan(Math.min(...vi.mocked(steps.signIn).mock.invocationCallOrder));
    expect(vi.mocked(steps.fetch).mock.lastCall![1]!.headers).toEqual(expect.objectContaining({ Authorization: 'Bearer new-token' }));
  });

  it('reports a sign-in that was cancelled, as an answer or as an exception', async () => {
    steps.getToken.mockResolvedValue({ success: false, loginRequired: true });

    steps.signIn.mockResolvedValue({ success: false, error: 'The sign-in window was closed' });
    expect(await establishConnection(API_URL, steps)).toEqual({
      success: false, reason: 'sign-in', error: 'Sign-in was not completed. The sign-in window was closed'
    });

    steps.signIn.mockRejectedValue(new Error('Authentication timed out'));
    expect((await establishConnection(API_URL, steps)).reason).toBe('sign-in');
  });

  it('keeps the message of a token error', async () => {
    steps.getToken.mockResolvedValue({ success: false, error: 'Could not get an access token. Check your network connection.' });

    expect(await establishConnection(API_URL, steps)).toEqual({
      success: false, reason: 'token', error: 'Could not get an access token. Check your network connection.'
    });
    expect(steps.fetch).not.toHaveBeenCalled();
  });
});

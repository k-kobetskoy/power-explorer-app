import { ConnectFailureReason, ConnectSteps, establishConnection, statusFailure } from '../../../electron/connect-environment';

describe('connecting to an environment', () => {
  const API_URL = 'https://org.api.crm.dynamics.com';

  let steps: jasmine.SpyObj<ConnectSteps>;

  beforeEach(() => {
    steps = jasmine.createSpyObj<ConnectSteps>('ConnectSteps', ['getToken', 'signIn', 'onSignIn', 'fetch']);
    steps.getToken.and.resolveTo({ success: true, accessToken: 'token' });
    steps.signIn.and.resolveTo({ success: true });
    steps.fetch.and.callFake(async () => new Response('{}'));
  });

  const needsSignIn = () => steps.getToken.and.returnValues(
    Promise.resolve({ success: false, loginRequired: true }),
    Promise.resolve({ success: true, accessToken: 'new-token' }));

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

    const [url, init] = steps.fetch.calls.mostRecent().args;
    expect(url).toBe(`${API_URL}/api/data/v9.2/WhoAmI`);
    expect(init.headers).toEqual(jasmine.objectContaining({ Authorization: 'Bearer token' }));
    expect(steps.signIn).not.toHaveBeenCalled();
  });

  it('keeps the first line of what the environment says', async () => {
    steps.fetch.and.callFake(async () => new Response(
      JSON.stringify({ error: { message: 'The user is not a member of the organization.\r\nTrace: 1' } }), { status: 403 }));

    expect(await establishConnection(API_URL, steps)).toEqual({
      success: false,
      reason: 'access-denied',
      error: 'You do not have access to this environment (HTTP 403). The user is not a member of the organization.'
    });
  });

  it('reports an environment that does not answer', async () => {
    steps.fetch.and.rejectWith(new TypeError('Failed to fetch'));

    expect((await establishConnection(API_URL, steps)).reason).toBe('unreachable');
  });

  it('does not open a sign-in for an address nothing answers at', async () => {
    needsSignIn();
    steps.fetch.and.rejectWith(new TypeError('Failed to fetch'));

    expect((await establishConnection(API_URL, steps)).reason).toBe('unreachable');
    expect(steps.onSignIn).not.toHaveBeenCalled();
    expect(steps.signIn).not.toHaveBeenCalled();
  });

  it('signs in when needed and uses the new token', async () => {
    needsSignIn();

    expect(await establishConnection(API_URL, steps)).toEqual({ success: true });
    expect(steps.onSignIn).toHaveBeenCalledBefore(steps.signIn);
    expect(steps.fetch.calls.mostRecent().args[1].headers).toEqual(jasmine.objectContaining({ Authorization: 'Bearer new-token' }));
  });

  it('reports a sign-in that was cancelled, as an answer or as an exception', async () => {
    steps.getToken.and.resolveTo({ success: false, loginRequired: true });

    steps.signIn.and.resolveTo({ success: false, error: 'The sign-in window was closed' });
    expect(await establishConnection(API_URL, steps)).toEqual({
      success: false, reason: 'sign-in', error: 'Sign-in was not completed. The sign-in window was closed'
    });

    steps.signIn.and.rejectWith(new Error('Authentication timed out'));
    expect((await establishConnection(API_URL, steps)).reason).toBe('sign-in');
  });

  it('keeps the message of a token error', async () => {
    steps.getToken.and.resolveTo({ success: false, error: 'Could not get an access token. Check your network connection.' });

    expect(await establishConnection(API_URL, steps)).toEqual({
      success: false, reason: 'token', error: 'Could not get an access token. Check your network connection.'
    });
    expect(steps.fetch).not.toHaveBeenCalled();
  });
});
